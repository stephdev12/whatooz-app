import { tell } from '@/lib/push/send'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { sendTextMessage } from '@/lib/whatsapp/meta-api'

export type SentBy = 'assistant' | 'automation' | 'campaign' | 'mcp' | null

/** Meta only accepts free text within 24 h of the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000
export const isWindowOpen = (lastCustomerMessageAt: string | null | undefined, at = Date.now()) =>
  Boolean(lastCustomerMessageAt) && at - Date.parse(lastCustomerMessageAt!) < SERVICE_WINDOW_MS

export interface OutboundRecord {
  organizationId: string
  phoneNumberId: string
  to: string
  type: string
  text: string
  wamid: string | null
  conversationId?: string | null
  sentBy?: SentBy
  extra?: Record<string, unknown>
}

/** Finds (or creates) the conversation of a customer on a given number. */
export async function ensureConversation(organizationId: string, phoneNumberId: string, phone: string) {
  const { data: rows } = await supabaseAdmin
    .from('conversations')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('contact_phone', phone)
    .or(`phone_number_id.eq.${phoneNumberId},phone_number_id.is.null`)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (rows?.[0]) return rows[0].id as string

  const { data: contact } = await supabaseAdmin
    .from('contacts')
    .select('id, name')
    .eq('organization_id', organizationId)
    .eq('phone', phone)
    .limit(1)
    .maybeSingle()
  const { data: created, error } = await supabaseAdmin
    .from('conversations')
    .insert({
      organization_id: organizationId,
      phone_number_id: phoneNumberId,
      contact_id: contact?.id ?? null,
      contact_phone: phone,
      contact_name: contact?.name || phone,
      status: 'open',
    })
    .select('id')
    .single()
  if (error) throw error
  return created.id as string
}

/** Saves a message sent through Meta and moves its conversation to the top. */
export async function recordOutbound(r: OutboundRecord) {
  const conversationId = r.conversationId || (await ensureConversation(r.organizationId, r.phoneNumberId, r.to))
  const now = new Date().toISOString()
  const { data: message, error } = await supabaseAdmin
    .from('messages')
    .insert({
      conversation_id: conversationId,
      organization_id: r.organizationId,
      phone_number_id: r.phoneNumberId,
      direction: 'outbound',
      message_type: r.type,
      content_text: r.text,
      wamid: r.wamid,
      status: 'sent',
      sent_by: r.sentBy ?? null,
      ...r.extra,
    })
    .select()
    .single()
  if (error) throw error
  await supabaseAdmin
    .from('conversations')
    .update({
      last_message_text: r.text.slice(0, 200),
      last_message_at: now,
      updated_at: now,
      has_replied: true,
      phone_number_id: r.phoneNumberId,
    })
    .eq('id', conversationId)
    .eq('organization_id', r.organizationId)
  return { message, conversationId }
}

/** Sends a free text in an existing conversation of the organization, and saves it. */
export async function sendConversationText(input: {
  organizationId: string
  conversationId: string
  text: string
  sentBy?: SentBy
  senderUserId?: string | null
}) {
  const { data: conv } = await supabaseAdmin
    .from('conversations')
    .select('id, contact_phone, phone_number_id, last_customer_message_at')
    .eq('id', input.conversationId)
    .eq('organization_id', input.organizationId)
    .maybeSingle()
  if (!conv) throw new Error('Conversation introuvable')
  if (!isWindowOpen(conv.last_customer_message_at)) {
    throw new Error('Le client n’a pas écrit depuis 24 h : WhatsApp n’accepte plus que les modèles approuvés.')
  }
  const config: any = await getWhatsAppConfig({ organizationId: input.organizationId, phoneNumberId: conv.phone_number_id })
  if (!config?.access_token_encrypted) throw new Error('Aucun numéro WhatsApp connecté')
  const sent = await sendTextMessage({
    phoneNumberId: config.phone_number_id,
    accessToken: decrypt(config.access_token_encrypted),
    to: conv.contact_phone,
    text: input.text,
  })
  return recordOutbound({
    organizationId: input.organizationId,
    conversationId: conv.id,
    phoneNumberId: config.phone_number_id,
    to: conv.contact_phone,
    type: 'text',
    text: input.text,
    wamid: sent.messageId,
    sentBy: input.sentBy,
    extra: input.senderUserId ? { sender_user_id: input.senderUserId } : undefined,
  })
}

/** Sends the messages planned from a conversation or by an AI connection. */
export async function sendDueScheduledMessages(limit = 50) {
  const { data: due } = await supabaseAdmin
    .from('scheduled_messages')
    .select('id')
    .eq('status', 'scheduled')
    .lte('send_at', new Date().toISOString())
    .order('send_at')
    .limit(limit)
  let sent = 0
  for (const { id } of due ?? []) {
    const { data: row } = await supabaseAdmin
      .from('scheduled_messages')
      .update({ status: 'sending' })
      .eq('id', id)
      .eq('status', 'scheduled')
      .select('organization_id, conversation_id, content_text, created_by')
      .maybeSingle()
    if (!row) continue
    let error: string | null = null
    try {
      await sendConversationText({
        organizationId: row.organization_id,
        conversationId: row.conversation_id,
        text: row.content_text,
        senderUserId: row.created_by,
      })
      sent++
    } catch (e: any) {
      error = e?.message || 'Envoi refusé'
    }
    await supabaseAdmin
      .from('scheduled_messages')
      .update({ status: error ? 'failed' : 'sent', error_message: error })
      .eq('id', id)
    if (error) {
      await tell(
        row.organization_id,
        'alert',
        { title: 'Message programmé non envoyé', body: error, url: `/dashboard/inbox?c=${row.conversation_id}`, tag: `scheduled-${id}` },
        { only: row.created_by }
      )
    }
  }
  return { due: due?.length ?? 0, sent }
}
