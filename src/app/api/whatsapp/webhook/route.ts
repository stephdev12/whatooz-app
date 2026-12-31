import { applyTemplateStatus } from '@/lib/templates/service'
import { timingSafeEqual, createHash } from 'crypto'
import { after, NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { verifyWebhookSignature } from '@/lib/whatsapp/webhook-signature'
import { parseInboundMessage } from '@/lib/whatsapp/inbound/parse'
import { storeInboundMessage } from '@/lib/whatsapp/inbound/store'
import { reactToMessage } from '@/lib/whatsapp/inbound/react'
import { tick } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const digest = (s: string) => createHash('sha256').update(s).digest()

/** GET — Meta webhook verification (challenge). */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const mode = q.get('hub.mode')
  const token = q.get('hub.verify_token')
  const challenge = q.get('hub.challenge')
  if (!mode && !token && !challenge) return NextResponse.json({ status: 'active' })
  if (mode !== 'subscribe' || !challenge || !token) {
    return NextResponse.json({ error: 'Paramètres de vérification manquants' }, { status: 400 })
  }

  const accepted = [
    process.env.META_WEBHOOK_VERIFY_TOKEN,
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
    process.env.WEBHOOK_VERIFY_TOKEN,
  ].filter((t): t is string => Boolean(t))
  if (accepted.some((t) => timingSafeEqual(digest(t), digest(token)))) {
    return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return NextResponse.json({ error: 'Jeton de vérification incorrect' }, { status: 403 })
}

/**
 * POST — inbound messages and delivery statuses.
 * Messages are stored before answering; automations and the assistant run after the response,
 * so Meta gets its 200 quickly and does not deliver the same event again.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  if (!verifyWebhookSignature({ signature: request.headers.get('x-hub-signature-256'), body: rawBody })) {
    return NextResponse.json({ error: 'Signature invalide' }, { status: 401 })
  }

  let body: any
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'JSON invalide' }, { status: 400 })
  }

  let failed = false
  const reactions: (() => Promise<void>)[] = []

  for (const change of (body.entry ?? []).flatMap((e: any) => e.changes ?? [])) {
    if (change.field === 'message_template_status_update') {
      await applyTemplateStatus(change.value)
      continue
    }
    if (change.field !== 'messages' && change.field !== 'smb_message_echoes') continue
    const value = change.value ?? {}
    const phoneNumberId = value.metadata?.phone_number_id
    if (!phoneNumberId) continue

    // A number belongs to exactly one organization; unknown numbers are ignored
    const { data: config, error } = await supabaseAdmin
      .from('whatsapp_config')
      .select('organization_id')
      .eq('phone_number_id', phoneNumberId)
      .maybeSingle()
    if (error) {
      console.error('[Webhook] config lookup failed', error.message)
      failed = true
      continue
    }
    if (!config?.organization_id) {
      console.warn(`[Webhook] event ignored: number ${phoneNumberId} is not connected`)
      continue
    }

    for (const raw of value.messages ?? value.smb_message_echoes ?? value.message_echoes ?? []) {
      const message = parseInboundMessage(raw, value, change.field)
      if (!message) continue
      try {
        const stored = await storeInboundMessage(config.organization_id, phoneNumberId, message)
        if (stored) reactions.push(() => reactToMessage(stored, message))
      } catch (e) {
        console.error(`[Webhook] message ${message.wamid} not stored`, e)
        failed = true
      }
    }

    for (const status of value.statuses ?? []) {
      if (!status.id || !status.status) continue
      const { error: statusError } = await supabaseAdmin.rpc('apply_message_status', {
        p_phone_number_id: phoneNumberId,
        p_wamid: status.id,
        p_status: status.status,
        p_error: status.errors?.[0] ? `${status.errors[0].code}: ${status.errors[0].title}` : null,
      })
      if (statusError) console.error(`[Webhook] status of ${status.id} not saved`, statusError.message)
    }
  }

  after(async () => {
    for (const react of reactions) await react().catch((e) => console.error('[Webhook] reaction failed', e))
    await tick().catch((e) => console.error('[Webhook] scheduler failed', e))
  })

  // Not stored: Meta delivers again later, already stored messages are skipped by then
  return failed
    ? NextResponse.json({ error: 'Traitement incomplet' }, { status: 500 })
    : NextResponse.json({ success: true })
}
