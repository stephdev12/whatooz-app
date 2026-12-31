import { addressOf, formatPhone, isUserId } from '@/lib/format'
import { tell } from '@/lib/push/send'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { customerOf } from './customer'
import { contentOf } from './parse'

const CHUNK = 400
const slices = <T,>(all: T[]) => Array.from({ length: Math.ceil(all.length / CHUNK) }, (_, i) => all.slice(i * CHUNK, (i + 1) * CHUNK))
const STATUS: Record<string, string> = { PENDING: 'sent', SENT: 'sent', DELIVERED: 'delivered', READ: 'read', PLAYED: 'read', ERROR: 'failed' }
/** Work done in one go: the server is cut after a minute, and what is left waits for the next go */
const BUDGET_MS = 20_000
const AT_ONCE = 8
/** Several at a time until time runs out: what is left comes back. */
async function forEach<T>(all: T[], until: number, work: (item: T) => Promise<unknown>) {
  let i = 0
  for (; i < all.length && Date.now() < until; i += AT_ONCE) await Promise.all(all.slice(i, i + AT_ONCE).map(work))
  return all.slice(i)
}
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

/** Past messages of a number that also lives in the WhatsApp Business app. Returns what is left to import. */
async function importHistory(organizationId: string, phoneNumberId: string, value: any, until: number, isRetry: boolean) {
  const progress = (state: string, percent?: number) =>
    supabaseAdmin.from('whatsapp_config').update({ history_state: state, ...(percent !== undefined && { history_progress: percent }) }).eq('phone_number_id', phoneNumberId)

  const parts = value.history ?? []
  for (const [i, part] of parts.entries()) {
    // The merchant kept their past messages to themselves
    if (part.errors?.length) {
      await progress('declined')
      continue
    }
    const threads = await forEach(part.threads ?? [], until, (thread) => importThread(organizationId, phoneNumberId, thread))
    if (threads.length) return { ...value, history: [{ ...part, threads }, ...parts.slice(i + 1)] }
    const percent = Number(part.metadata?.progress ?? 0)
    await progress(percent >= 100 ? 'done' : 'syncing', percent)
  }
  // Files of the last two weeks come afterwards, one by one
  for (const m of [...(value.messages ?? []), ...(value.message_echoes ?? [])]) {
    const { text, mediaId } = contentOf(m)
    const { data, error } = await supabaseAdmin
      .from('messages')
      .update({ message_type: m.type, content_text: text, media_url: mediaId, media_caption: m.document?.filename ?? null })
      .eq('organization_id', organizationId)
      .eq('wamid', m.id)
      .select('id')
    if (error) throw error
    if (!data.length && !isRetry) throw new Error('This file came before its message')
  }
}

/** Address book of the WhatsApp Business app, then each change made in it. Returns what is left to import. */
async function importContacts(organizationId: string, value: any, until: number) {
  // The last word on each person
  const people = new Map<string, any>()
  for (const change of value.state_sync ?? []) {
    const { contact, action } = change
    // Removed from the phone: kept here, with its orders and conversations
    if (action !== 'add' || !contact) continue
    const phone = addressOf(contact.phone_number) || contact.user_id
    if (phone && (isUserId(phone) || phone.length >= 8)) people.set(phone, change)
  }
  const state_sync = await forEach([...people.values()], until, async ({ contact }) => {
    const phone = addressOf(contact.phone_number) || contact.user_id
    const name = String(contact.full_name || contact.first_name || '').trim().slice(0, 120)
    const customer = await customerOf(organizationId, { phone, userId: contact.user_id, name: name || (contact.username ? `@${contact.username}` : null) })
    if (name) {
      if (customer.name !== name) await supabaseAdmin.from('contacts').update({ name }).eq('id', customer.id)
      if (!customer.isNew) await supabaseAdmin.from('conversations').update({ contact_name: name }).eq('organization_id', organizationId).eq('contact_phone', customer.phone)
    }
  })
  if (state_sync.length) return { ...value, state_sync }
}

/** Keeps a large event first: one can hold thousands of messages, and Meta wants its answer in seconds. */
export async function keepEvent(organizationId: string, field: string, value: any) {
  const { error } = await supabaseAdmin.from('meta_webhook_events').insert({ organization_id: organizationId, event_type: field, payload: value, status: 'received' })
  if (error) throw error
}

/** Reads what was kept, oldest first and one at a time for each workspace: files follow the messages they belong to. */
export async function readEvents(organizationId?: string) {
  const until = Date.now() + BUDGET_MS
  let read = 0
  while (Date.now() < until) {
    const { data, error } = await supabaseAdmin.rpc('claim_sync_event', { p_org: organizationId ?? null })
    if (error) throw error
    const event = data?.[0]
    if (!event) break
    const save = (change: Record<string, unknown>) => supabaseAdmin.from('meta_webhook_events').update(change).eq('id', event.id)
    try {
      const left = event.event_type === 'history'
        ? await importHistory(event.organization_id, event.payload.metadata?.phone_number_id, event.payload, until, Boolean(event.error_message))
        : await importContacts(event.organization_id, event.payload, until)
      if (left) await save({ status: 'received', payload: left })
      // The messages are in their conversations: no second copy
      else await supabaseAdmin.from('meta_webhook_events').delete().eq('id', event.id)
      read++
    } catch (e: any) {
      console.error('[Webhook] history not imported', e)
      // A second chance after the others, then it stays aside
      await save({ status: event.error_message ? 'failed' : 'received', received_at: new Date().toISOString(), error_message: String(e?.message ?? e).slice(0, 300) })
    }
  }
  return read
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
