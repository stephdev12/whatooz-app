import { supabaseAdmin } from '@/lib/supabase/admin'
import { HUMAN_TAKEOVER_MS } from '@/lib/ai/settings'
import { customerOf, type Customer } from './customer'
import { contentOf, optOutIntent, type InboundMessage } from './parse'

export interface StoredMessage {
  organizationId: string
  phoneNumberId: string
  conversationId: string
  contactId: string
  customer: { phone: string; name: string }
  orderId?: string
  isFirstMessage: boolean
  /** Who answers there: a member's user_id, the assistant, or nobody in particular */
  holder: string | null
}

async function upsertConversation(organizationId: string, phoneNumberId: string, customer: Customer, m: InboundMessage) {
  const { data: rows, error } = await supabaseAdmin
    .from('conversations')
    .select('id, unread_count, contact_name, status, last_customer_message_at, assigned_user_id, assistant_assigned')
    .eq('organization_id', organizationId)
    .eq('contact_phone', customer.phone)
    .eq('phone_number_id', phoneNumberId)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (error) throw error
  const known = rows?.[0]

  // Greeting sent by the WhatsApp Business app itself: nobody has answered yet
  const automatic = m.isEcho && known?.last_customer_message_at && Date.parse(m.timestamp) - Date.parse(known.last_customer_message_at) < 5000
  const shared = {
    last_message_text: m.text,
    last_message_at: m.timestamp,
    ...(!m.isEcho && { last_customer_message_at: m.timestamp, has_replied: false }),
    // Answered from the phone: a person has the conversation in hand
    ...(m.isEcho && !automatic && { has_replied: true, assistant_paused_until: new Date(Date.now() + HUMAN_TAKEOVER_MS).toISOString() }),
  }
  const named = known?.contact_name && known.contact_name !== m.phone && known.contact_name !== customer.phone

  if (known) {
    const { error: updateError } = await supabaseAdmin
      .from('conversations')
      .update({
        ...shared,
        updated_at: new Date().toISOString(),
        status: m.isEcho ? known.status : 'open',
        ...(!m.isEcho && { unread_count: (known.unread_count || 0) + 1 }),
        ...(!named && customer.name && { contact_name: customer.name }),
      })
      .eq('id', known.id)
    if (updateError) throw updateError
    return { id: known.id as string, created: false, holder: known.assistant_assigned ? 'assistant' : (known.assigned_user_id as string | null) }
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from('conversations')
    .insert({
      ...shared,
      organization_id: organizationId,
      contact_id: customer.id,
      contact_phone: customer.phone,
      contact_name: customer.name,
      status: 'open',
      unread_count: m.isEcho ? 0 : 1,
      phone_number_id: phoneNumberId,
    })
    .select('id')
    .single()
  if (insertError) throw insertError
  return { id: created.id as string, created: true, holder: null }
}

async function storeOrder(organizationId: string, customer: Customer, conversationId: string, m: InboundMessage) {
  const source = m.raw.order
  const currency = source.product_items?.[0]?.currency || 'XOF'
  const items = (source.product_items || []).map((item: any) => ({
    retailer_id: item.product_retailer_id,
    quantity: parseInt(item.quantity) || 1,
    unit_price: parseFloat(item.item_price) || 0,
    currency: item.currency || currency,
  }))
  const total = items.reduce((sum: number, i: any) => sum + i.quantity * i.unit_price, 0)

  await supabaseAdmin
    .from('meta_webhook_events')
    .insert({ organization_id: organizationId, event_type: 'order', payload: m.raw, status: 'processed' })

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .insert({
      organization_id: organizationId,
      contact_id: customer.id,
      conversation_id: conversationId,
      customer_phone: customer.phone,
      catalog_id: source.catalog_id,
      whatsapp_order_id: m.wamid,
      total_amount: total,
      subtotal: total,
      currency,
      metadata: { note: source.text },
    })
    .select('id')
    .single()
  if (error) throw error

  if (items.length) await supabaseAdmin.from('order_items').insert(items.map((i: any) => ({ order_id: order.id, ...i })))
  await supabaseAdmin.from('commerce_events').insert({
    organization_id: organizationId,
    event_type: 'ORDER_CREATED',
    customer_phone: customer.phone,
    order_id: order.id,
    payload: m.raw,
  })
  return order.id as string
}

/**
 * Stores a message once. Returns null when Meta delivers it again.
 * On failure the claim is released, so the next delivery can retry.
 */
export async function storeInboundMessage(
  organizationId: string,
  phoneNumberId: string,
  m: InboundMessage
): Promise<StoredMessage | null> {
  const claim = { organization_id: organizationId, wamid: m.wamid }
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from('processed_messages')
    .upsert(claim, { onConflict: 'organization_id,wamid', ignoreDuplicates: true })
    .select('wamid')
  if (claimError) throw claimError
  if (!claimed?.length) return null

  try {
    const optOut = m.isEcho ? null : optOutIntent(m.text)
    const customer = await customerOf(organizationId, { phone: m.phone, userId: m.userId, name: m.profileName }, optOut ? { marketing_opt_out: optOut === 'out' } : undefined)
    const conversation = await upsertConversation(organizationId, phoneNumberId, customer, m)
    const { error } = await supabaseAdmin.from('messages').insert({
      conversation_id: conversation.id,
      organization_id: organizationId,
      direction: m.isEcho ? 'outbound' : 'inbound',
      message_type: m.type,
      content_text: m.text,
      media_url: m.mediaId,
      media_caption: m.type === 'document' ? m.raw.document?.filename ?? null : null,
      wamid: m.wamid,
      status: m.isEcho ? 'sent' : 'delivered',
      created_at: m.timestamp,
      phone_number_id: phoneNumberId,
      context_wamid: m.contextWamid,
    })
    if (error) throw error

    // The message is safe from here: side records never make Meta send it again
    let orderId: string | undefined
    try {
      if (m.flowResponse && !m.isEcho) {
        // Every form is sent with a token that starts with its Meta id
        const metaFlowId = m.flowToken?.match(/^(\d+)_/)?.[1] ?? null
        const { data: form } = metaFlowId
          ? await supabaseAdmin.from('whatsapp_flows').select('id').eq('organization_id', organizationId).eq('meta_flow_id', metaFlowId).maybeSingle()
          : { data: null }
        const { flow_token: _token, ...answers } = m.flowResponse as Record<string, unknown>
        await supabaseAdmin.from('flow_responses').insert({
          organization_id: organizationId,
          flow_id: form?.id ?? null,
          meta_flow_id: metaFlowId,
          contact_phone: customer.phone,
          contact_name: customer.name,
          response_data: answers,
        })
      }
      if (m.productInquiry) {
        await supabaseAdmin.from('commerce_events').insert({
          organization_id: organizationId,
          event_type: 'PRODUCT_SELECTED',
          customer_phone: customer.phone,
          product_retailer_id: m.productInquiry,
          payload: m.raw,
        })
      }
      if (m.type === 'order' && m.raw.order && !m.isEcho) {
        orderId = await storeOrder(organizationId, customer, conversation.id, m)
      }
    } catch (e) {
      console.error('[Webhook] side record failed', e)
    }
    return {
      organizationId,
      phoneNumberId,
      conversationId: conversation.id,
      contactId: customer.id,
      customer: { phone: customer.phone, name: customer.name ?? '' },
      orderId,
      isFirstMessage: conversation.created,
      holder: conversation.holder,
    }
  } catch (e) {
    await supabaseAdmin.from('processed_messages').delete().match(claim)
    throw e
  }
}

/** Corrects a message already here: edited, deleted, or with a reaction on it. */
export async function amendMessage(organizationId: string, raw: any) {
  const target = raw.reaction?.message_id ?? raw.edit?.original_message_id ?? raw.revoke?.original_message_id
  if (!target) return
  const patch =
    raw.type === 'reaction'
      ? { reaction: raw.reaction.emoji || null }
      : raw.type === 'revoke'
        ? { message_type: 'deleted', content_text: 'Message supprimé', media_url: null, media_caption: null }
        : { content_text: contentOf(raw.edit.message ?? {}).text, edited_at: new Date().toISOString() }
  const { data: messages, error } = await supabaseAdmin
    .from('messages')
    .update(patch)
    .eq('organization_id', organizationId)
    .eq('wamid', target)
    .select('conversation_id')
  if (error) throw error
  const message = messages[0]
  if (!message || !('content_text' in patch)) return
  // The list shows the last message
  const { data: last } = await supabaseAdmin.from('messages').select('wamid').eq('conversation_id', message.conversation_id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (last?.wamid === target) await supabaseAdmin.from('conversations').update({ last_message_text: patch.content_text }).eq('id', message.conversation_id)
}
