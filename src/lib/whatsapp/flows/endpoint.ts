import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { FlowCrypto } from './crypto'
import { openPrivateKey } from './keys'

/** Meta Flow data exchange: decrypts the request, applies the action, answers encrypted. */
export async function handleFlowEndpoint(request: Request, flowId: string | null) {
  if (!flowId || !/^[0-9a-f-]{36}$/i.test(flowId)) return NextResponse.json({ error: 'Flow invalide' }, { status: 400 })
  const body = await request.json().catch(() => null)
  const { encrypted_aes_key, encrypted_flow_data, initial_vector } = body ?? {}
  if (!encrypted_aes_key || !encrypted_flow_data || !initial_vector) {
    return NextResponse.json({ error: 'Paramètres de chiffrement manquants' }, { status: 400 })
  }

  const { data: config } = await supabaseAdmin
    .from('flow_endpoint_configs')
    .select('private_key_pem, organization_id')
    .eq('flow_id', flowId)
    .eq('is_active', true)
    .maybeSingle()
  if (!config?.private_key_pem) return NextResponse.json({ error: 'Point d\'échange inactif' }, { status: 404 })

  let exchange: ReturnType<typeof FlowCrypto.decryptRequest>
  try {
    exchange = FlowCrypto.decryptRequest(
      encrypted_aes_key,
      initial_vector,
      encrypted_flow_data,
      openPrivateKey(config.private_key_pem)
    )
  } catch {
    // 421 asks the WhatsApp client to refresh the public key and try again
    return new NextResponse(null, { status: 421 })
  }

  const { action, data, screen } = exchange.decryptedBody
  let payload: Record<string, unknown>
  switch (action) {
    case 'ping':
      payload = { data: { status: 'active' } }
      break
    case 'INIT':
      payload = { screen: screen || 'MAIN_SCREEN', data: { ...data } }
      break
    case 'complete':
      await supabaseAdmin
        .from('flow_submissions')
        .insert({ organization_id: config.organization_id, flow_id: flowId, submission_data: data, screen_id: screen })
      payload = { screen: 'SUCCESS_SCREEN', data: { status: 'submitted' } }
      break
    default:
      payload = { screen: screen || 'MAIN_SCREEN', data: { ...data, status: 'success' } }
  }

  return new NextResponse(FlowCrypto.encryptResponse(payload, exchange.aesKeyBuffer, exchange.ivBuffer), {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  })
}
