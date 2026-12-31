import { createHmac } from 'crypto'
import { NextResponse } from 'next/server'
import { safeFetch } from '@/lib/net/safe-fetch'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { verifyWebhookSignature } from '@/lib/whatsapp/webhook-signature'
import { FlowCrypto } from './crypto'
import { privateKeyOf } from './live'

const LATER = 'Un instant… Réessayez.'

/** What went wrong on the way, in plain words */
const unreachable = (e: any) => {
  if (e?.code === 'ENOTFOUND' || e?.code === 'EAI_AGAIN') return new Error('Cette adresse n’existe pas.')
  if (e?.code === 'ECONNREFUSED' || e?.code === 'ECONNRESET') return new Error('Votre serveur refuse la connexion.')
  if (/CERT|SSL|TLS/i.test(`${e?.code} ${e?.message}`)) return new Error('Le certificat https de votre serveur n’est pas valide.')
  return e
}

/** Asks the workspace's server, in clear JSON signed with its secret. WhatsApp waits ten seconds at most. */
export async function askServer(target: { url: string; secret: string | null }, question: Record<string, unknown>) {
  const body = JSON.stringify(question)
  const res = await safeFetch(target.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(target.secret && { 'X-Whatooz-Signature': `sha256=${createHmac('sha256', target.secret).update(body).digest('hex')}` }),
    },
    body,
    timeoutMs: 8000,
    maxBytes: 1024 * 1024,
  }).catch((e) => {
    throw unreachable(e)
  })
  if (!res.ok) throw new Error(`Votre serveur a répondu ${res.status}.`)
  const answer = await res.json().catch(() => null)
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new Error('Votre serveur doit répondre en JSON.')
  return answer as Record<string, any>
}

/**
 * Where WhatsApp asks for a form's live data. The request is checked, opened, handed to the
 * workspace's server, and its answer goes back sealed.
 */
export async function handleFlowEndpoint(request: Request, flowId: string | null) {
  if (!flowId || !/^[0-9a-f-]{36}$/i.test(flowId)) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
  const raw = await request.text()
  // 432: what WhatsApp expects when the signature is wrong
  if (!verifyWebhookSignature({ signature: request.headers.get('x-hub-signature-256'), body: raw })) return new NextResponse(null, { status: 432 })
  let sealed: { encrypted_aes_key?: string; encrypted_flow_data?: string; initial_vector?: string } = {}
  try {
    sealed = JSON.parse(raw)
  } catch {}
  if (!sealed?.encrypted_aes_key || !sealed.encrypted_flow_data || !sealed.initial_vector) return NextResponse.json({ error: 'Demande incomplète' }, { status: 400 })

  const { data: config } = await supabaseAdmin
    .from('flow_endpoint_configs')
    .select('organization_id, target_url, signing_secret_encrypted')
    .eq('flow_id', flowId)
    .eq('is_active', true)
    .maybeSingle()
  const key = config && (await privateKeyOf(config.organization_id))
  if (!config || !key) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })

  let exchange: ReturnType<typeof FlowCrypto.decryptRequest>
  try {
    exchange = FlowCrypto.decryptRequest(sealed.encrypted_aes_key, sealed.initial_vector, sealed.encrypted_flow_data, key)
  } catch {
    // 421: WhatsApp reads the public key again, then retries
    return new NextResponse(null, { status: 421 })
  }
  const answer = (payload: Record<string, unknown>) =>
    new NextResponse(FlowCrypto.encryptResponse(payload, exchange.aesKeyBuffer, exchange.ivBuffer), { headers: { 'Content-Type': 'text/plain' } })

  const { action, data, screen, flow_token } = exchange.decryptedBody ?? {}
  if (action === 'ping') return answer({ data: { status: 'active' } })
  if (data?.error) {
    console.warn('[Forms] WhatsApp refused the last answer', flowId, data.error, data.error_message)
    return answer({ data: { acknowledged: true } })
  }
  try {
    if (!config.target_url) throw new Error('Aucun serveur')
    const next = await askServer(
      { url: config.target_url, secret: config.signing_secret_encrypted ? decrypt(config.signing_secret_encrypted) : null },
      exchange.decryptedBody
    )
    if (typeof next.screen !== 'string') throw new Error('Réponse sans page')
    // Closing the form: WhatsApp wants the token back with the answers
    if (next.screen === 'SUCCESS') {
      const params = next.data?.extension_message_response?.params ?? next.data ?? {}
      return answer({ screen: 'SUCCESS', data: { extension_message_response: { params: { ...params, flow_token } } } })
    }
    return answer({ screen: next.screen, data: next.data ?? {} })
  } catch (e: any) {
    console.warn('[Forms] live data unavailable', flowId, e?.message)
    // On a page already open the customer can try again; an opening has no page to show
    return screen && action !== 'INIT' ? answer({ screen, data: { error_message: LATER } }) : NextResponse.json({ error: 'Indisponible' }, { status: 503 })
  }
}
