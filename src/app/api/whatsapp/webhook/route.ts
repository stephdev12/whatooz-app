import { applyTemplateStatus } from '@/lib/templates/service'
import { timingSafeEqual, createHash } from 'crypto'
import { after, NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { verifyWebhookSignature } from '@/lib/whatsapp/webhook-signature'
import { explain } from '@/lib/whatsapp/errors'
import { addressOf } from '@/lib/format'
import { moveCustomer } from '@/lib/whatsapp/inbound/customer'
import { parseInboundMessage } from '@/lib/whatsapp/inbound/parse'
import { amendMessage, storeInboundMessage } from '@/lib/whatsapp/inbound/store'
import { applyAccountUpdate, applyPreferences, keepEvent, readEvents } from '@/lib/whatsapp/inbound/sync'
import { reactToMessage } from '@/lib/whatsapp/inbound/react'
import { tellMessage } from '@/lib/whatsapp/inbound/tell'
import { tick } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Events about the customers of one number */
const NUMBER_EVENTS = ['messages', 'smb_message_echoes', 'history', 'smb_app_state_sync', 'user_preferences']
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
 * POST — inbound messages, delivery statuses, past messages, and what changes on the account.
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
  const news: (() => Promise<unknown>)[] = []
  const past = new Set<string>()

  for (const { entry, change } of (body.entry ?? []).flatMap((entry: any) => (entry.changes ?? []).map((change: any) => ({ entry, change })))) {
    const value = change.value ?? {}
    try {
      if (change.field === 'message_template_status_update') await applyTemplateStatus(value)
      if (change.field === 'account_update') await applyAccountUpdate(entry.id, value)
    } catch (e) {
      console.error(`[Webhook] ${change.field} not applied`, e)
      failed = true
    }
    if (!NUMBER_EVENTS.includes(change.field)) continue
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
    const organizationId = config?.organization_id
    if (!organizationId) {
      console.warn(`[Webhook] event ignored: number ${phoneNumberId} is not connected`)
      continue
    }

    if (change.field === 'user_preferences' || change.field === 'history' || change.field === 'smb_app_state_sync') {
      try {
        if (change.field === 'user_preferences') await applyPreferences(organizationId, value)
        else {
          await keepEvent(organizationId, change.field, value)
          past.add(organizationId)
        }
      } catch (e) {
        console.error(`[Webhook] ${change.field} not kept`, e)
        failed = true
      }
      continue
    }

    for (const raw of value.messages ?? value.message_echoes ?? []) {
      try {
        if (raw.type === 'system') {
          const { wa_id, user_id, previous_user_id } = raw.system ?? {}
          await moveCustomer(organizationId, { oldPhone: addressOf(raw.from), oldUserId: previous_user_id, phone: addressOf(wa_id), userId: user_id })
          continue
        }
        if (raw.type === 'edit' || raw.type === 'revoke' || raw.type === 'reaction') {
          await amendMessage(organizationId, raw)
          continue
        }
        const message = parseInboundMessage(raw, value, change.field)
        const stored = message && (await storeInboundMessage(organizationId, phoneNumberId, message))
        if (stored) {
          news.push(() => tellMessage(stored, message))
          reactions.push(() => reactToMessage(stored, message))
        }
      } catch (e) {
        console.error(`[Webhook] message ${raw.id} not stored`, e)
        failed = true
      }
    }

    for (const status of value.statuses ?? []) {
      if (!status.id || !status.status) continue
      const reason = status.errors?.[0]
      if (reason) console.warn(`[Webhook] message refused: ${reason.code} ${reason.error_data?.details || reason.title || ''}`)
      const { error: statusError } = await supabaseAdmin.rpc('apply_message_status', {
        p_phone_number_id: phoneNumberId,
        p_wamid: status.id,
        p_status: status.status === 'played' ? 'read' : status.status,
        p_error: reason ? explain(reason.code, reason.error_data?.details || reason.title) : null,
      })
      if (statusError) console.error(`[Webhook] status of ${status.id} not saved`, statusError.message)
    }
  }

  // Phones ring at once, automatic answers may take a few seconds
  after(() => Promise.all(news.map((send) => send())))
  after(async () => {
    for (const react of reactions) await react().catch((e) => console.error('[Webhook] reaction failed', e))
    // Long: the scheduler has its own minute for the rest
    if (past.size) for (const id of past) await readEvents(id).catch((e) => console.error('[Webhook] history not read', e))
    else await tick().catch((e) => console.error('[Webhook] scheduler failed', e))
  })

  // Not stored: Meta delivers again later, already stored messages are skipped by then
  return failed
    ? NextResponse.json({ error: 'Traitement incomplet' }, { status: 500 })
    : NextResponse.json({ success: true })
}
