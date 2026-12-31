import { addressOf, formatPhone, isUserId } from '@/lib/format'
import { tell } from '@/lib/push/send'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { customerOf } from './customer'
import { contentOf } from './parse'

const CHUNK = 400
const slices = <T,>(all: T[]) => Array.from({ length: Math.ceil(all.length / CHUNK) }, (_, i) => all.slice(i * CHUNK, (i + 1) * CHUNK))
const STATUS: Record<string, string> = { PENDING: 'sent', SENT: 'sent', DELIVERED: 'delivered', READ: 'read', PLAYED: 'read', ERROR: 'failed' }
/** Nothing to show for these in a conversation */
const SKIPPED = ['reaction', 'edit', 'revoke', 'system']

async function importThread(organizationId: string, phoneNumberId: string, thread: any) {
  const userId: string | null = thread.context?.user_id ?? null
  const phone = addressOf(thread.context?.wa_id || thread.id) || userId
  const messages = (thread.messages ?? []).filter((m: any) => m.id && !SKIPPED.includes(m.type))
  if (!phone || !messages.length) return
  const customer = await customerOf(organizationId, { phone, userId, name: thread.context?.username ? `@${thread.context.username}` : null })

  // Each message once, whatever Meta sends again
  const fresh = new Set<string>()
  for (const some of slices<any>(messages)) {
    const { data, error } = await supabaseAdmin
      .from('processed_messages')
      .upsert(some.map((m) => ({ organization_id: organizationId, wamid: m.id })), { onConflict: 'organization_id,wamid', ignoreDuplicates: true })
      .select('wamid')
    if (error) throw error
    for (const d of data ?? []) fresh.add(d.wamid)
  }
  const rows = messages
    .filter((m: any) => fresh.has(m.id))
    .map((m: any) => {
      const inbound = m.from_user_id ? true : addressOf(m.from) === addressOf(thread.context?.wa_id || thread.id)
      const { text, mediaId } = contentOf(m)
      return {
        organization_id: organizationId,
        phone_number_id: phoneNumberId,
        direction: inbound ? 'inbound' : 'outbound',
        message_type: m.type,
        content_text: text,
        media_url: mediaId,
        wamid: m.id,
        status: STATUS[m.history_context?.status] ?? 'delivered',
        created_at: new Date(Number(m.timestamp) * 1000).toISOString(),
      }
    })
    .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))
  if (!rows.length) return

  try {
    const { data: found, error } = await supabaseAdmin
      .from('conversations')
      .select('id, last_message_at')
      .eq('organization_id', organizationId)
      .eq('contact_phone', customer.phone)
      .eq('phone_number_id', phoneNumberId)
      .limit(1)
    if (error) throw error
    const last = rows.at(-1)
    const summary = { last_message_text: last.content_text.slice(0, 200), last_message_at: last.created_at }
    let id = found[0]?.id as string | undefined
    if (!id) {
      // Already dealt with on the phone: nothing to answer here. WhatsApp also refuses free text until they write again.
      const { data, error: failed } = await supabaseAdmin
        .from('conversations')
        .insert({ ...summary, organization_id: organizationId, phone_number_id: phoneNumberId, contact_id: customer.id, contact_phone: customer.phone, contact_name: customer.name, status: 'open', unread_count: 0, has_replied: true })
        .select('id')
        .single()
      if (failed) throw failed
      id = data.id as string
    } else if (!found[0].last_message_at || found[0].last_message_at < last.created_at) {
      await supabaseAdmin.from('conversations').update(summary).eq('id', id)
    }
    for (const some of slices<any>(rows)) {
      const { error: failed } = await supabaseAdmin.from('messages').insert(some.map((r) => ({ ...r, conversation_id: id })))
      if (failed) throw failed
    }
  } catch (e) {
    for (const some of slices([...fresh])) await supabaseAdmin.from('processed_messages').delete().eq('organization_id', organizationId).in('wamid', some)
    throw e
  }
}

/** Past messages of a number that also lives in the WhatsApp Business app. */
async function importHistory(organizationId: string, phoneNumberId: string, value: any) {
  const progress = (state: string, percent?: number) =>
    supabaseAdmin.from('whatsapp_config').update({ history_state: state, ...(percent !== undefined && { history_progress: percent }) }).eq('phone_number_id', phoneNumberId)

  for (const part of value.history ?? []) {
    // The merchant kept their past messages to themselves
    if (part.errors?.length) {
      await progress('declined')
      continue
    }
    for (const thread of part.threads ?? []) await importThread(organizationId, phoneNumberId, thread)
    const percent = Number(part.metadata?.progress ?? 0)
    await progress(percent >= 100 ? 'done' : 'syncing', percent)
  }
  // Files of the last two weeks come afterwards, one by one
  for (const m of [...(value.messages ?? []), ...(value.message_echoes ?? [])]) {
    const { text, mediaId } = contentOf(m)
    const { error } = await supabaseAdmin
      .from('messages')
      .update({ message_type: m.type, content_text: text, media_url: mediaId, media_caption: m.document?.filename ?? null })
      .eq('organization_id', organizationId)
      .eq('wamid', m.id)
    if (error) throw error
  }
}

/** Address book of the WhatsApp Business app, then each change made in it. */
async function importContacts(organizationId: string, value: any) {
  for (const { contact, action } of value.state_sync ?? []) {
    // Removed from the phone: kept here, with its orders and conversations
    if (action !== 'add' || !contact) continue
    const phone = addressOf(contact.phone_number) || contact.user_id
    const name = String(contact.full_name || contact.first_name || '').trim().slice(0, 120)
    if (!phone || (!isUserId(phone) && phone.length < 8)) continue
    const customer = await customerOf(organizationId, { phone, userId: contact.user_id, name: name || (contact.username ? `@${contact.username}` : null) })
    if (name) {
      if (customer.name !== name) await supabaseAdmin.from('contacts').update({ name }).eq('id', customer.id)
      await supabaseAdmin.from('conversations').update({ contact_name: name }).eq('organization_id', organizationId).eq('contact_phone', customer.phone)
    }
  }
}

/** Keeps a large event first: one can hold thousands of messages, and Meta wants its answer in seconds. */
export async function keepEvent(organizationId: string, field: string, value: any) {
  const { data, error } = await supabaseAdmin.from('meta_webhook_events').insert({ organization_id: organizationId, event_type: field, payload: value, status: 'received' }).select('id').single()
  if (error) throw error
  return data.id as string
}

const claimEvent = async (id: string) =>
  (await supabaseAdmin.from('meta_webhook_events').update({ status: 'processing' }).eq('id', id).eq('status', 'received').select('organization_id, event_type, payload').maybeSingle()).data

export async function readEvent(id: string) {
  const event = await claimEvent(id)
  if (!event) return
  try {
    const phoneNumberId = event.payload.metadata?.phone_number_id
    if (event.event_type === 'history') await importHistory(event.organization_id, phoneNumberId, event.payload)
    else await importContacts(event.organization_id, event.payload)
    // The messages are in their conversations: no second copy
    await supabaseAdmin.from('meta_webhook_events').delete().eq('id', id)
  } catch (e: any) {
    console.error('[Webhook] history not imported', e)
    await supabaseAdmin.from('meta_webhook_events').update({ status: 'failed', error_message: String(e?.message ?? e).slice(0, 300) }).eq('id', id)
  }
}

/** Events left behind by a restart, oldest first. */
export async function readWaitingEvents() {
  const { data } = await supabaseAdmin
    .from('meta_webhook_events')
    .select('id')
    .eq('status', 'received')
    .in('event_type', ['history', 'smb_app_state_sync'])
    .lt('received_at', new Date(Date.now() - 2 * 60_000).toISOString())
    .order('received_at')
    .limit(10)
  for (const { id } of data ?? []) await readEvent(id)
  return data?.length ?? 0
}

/** They stopped or resumed promotional messages from WhatsApp's own menu. */
export async function applyPreferences(organizationId: string, value: any) {
  for (const p of value.user_preferences ?? []) {
    if (p.category !== 'marketing_messages') continue
    const phone = addressOf(p.wa_id) || p.user_id
    if (phone) await customerOf(organizationId, { phone, userId: p.user_id }, { marketing_opt_out: p.value === 'stop' })
  }
}

const CUT = ['PARTNER_REMOVED', 'PARTNER_APP_UNINSTALLED', 'ACCOUNT_DELETED', 'ACCOUNT_OFFBOARDED', 'DISABLED_UPDATE']

/** Meta cut or restored the link with an account. */
export async function applyAccountUpdate(entryId: string, value: any) {
  const wabaId = value.waba_info?.waba_id ?? entryId
  const cut = CUT.includes(value.event) && value.ban_info?.waba_ban_state !== 'REINSTATE'
  if (!cut && value.event !== 'ACCOUNT_RECONNECTED' && value.event !== 'DISABLED_UPDATE') return
  // Several events tell the same cut: only the numbers still linked are news
  const { data: linked } = cut ? await supabaseAdmin.from('whatsapp_config').select('organization_id, display_phone_number').eq('waba_id', wabaId).eq('connected', true) : { data: null }
  const { error } = await supabaseAdmin
    .from('whatsapp_config')
    .update({ connected: !cut, disconnect_reason: cut ? value.disconnection_info?.reason ?? value.event : null, updated_at: new Date().toISOString() })
    .eq('waba_id', wabaId)
  if (error) throw error
  for (const n of linked ?? []) {
    await tell(n.organization_id, 'alert', {
      title: 'WhatsApp est déconnecté',
      body: `${formatPhone(n.display_phone_number) || 'Votre numéro'} ne reçoit plus de messages. Reliez-le de nouveau.`,
      url: '/dashboard/settings/numbers',
      tag: `number-${wabaId}`,
    })
  }
}
