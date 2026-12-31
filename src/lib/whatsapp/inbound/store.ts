import { supabaseAdmin } from '@/lib/supabase/admin'
import { optOutIntent, type InboundMessage } from './parse'

export interface StoredMessage {
  organizationId: string
  phoneNumberId: string
  conversationId: string
  contactId: string | null
  orderId?: string
  isFirstMessage: boolean
}

async function upsertContact(organizationId: string, m: InboundMessage) {
  const { data: rows, error } = await supabaseAdmin
    .from('contacts')
    .select('id, name')
    .eq('organization_id', organizationId)
    .eq('phone', m.phone)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw error
  const known = rows?.[0]
  const hasName = m.profileName !== m.phone
  const optOut = m.isEcho ? null : optOutIntent(m.text)

  if (known) {
    const patch: Record<string, unknown> = {}
    if (hasName && (!known.name || known.name === m.phone)) patch.name = m.profileName
    if (optOut) patch.marketing_opt_out = optOut === 'out'
    if (Object.keys(patch).length) await supabaseAdmin.from('contacts').update(patch).eq('id', known.id)
    return known.id as string
  }
  const { data: created, error: insertError } = await supabaseAdmin
    .from('contacts')
    .insert({ organization_id: organizationId, phone: m.phone, name: m.profileName, marketing_opt_out: optOut === 'out' })
    .select('id')
    .maybeSingle()
  if (insertError) throw insertError
  return (created?.id ?? null) as string | null
}

async function upsertConversation(organizationId: string, phoneNumberId: string, contactId: string | null, m: InboundMessage) {
  const { data: rows, error } = await supabaseAdmin
    .from('conversations')
    .select('id, unread_count, contact_name, status')
    .eq('organization_id', organizationId)
    .eq('contact_phone', m.phone)
    .eq('phone_number_id', phoneNumberId)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (error) throw error
  const known = rows?.[0]

  const shared = {
    last_message_text: m.text,
    last_message_at: m.timestamp,
    has_replied: m.isEcho,
    ...(m.isEcho ? {} : { last_customer_message_at: m.timestamp }),
  }

  if (known) {
    const { error: updateError } = await supabaseAdmin
      .from('conversations')
      .update({
        ...shared,
        updated_at: new Date().toISOString(),
        status: m.isEcho ? known.status : 'open',
        ...(m.isEcho ? {} : { unread_count: (known.unread_count || 0) + 1 }),
        ...(m.profileName !== m.phone && (!known.contact_name || known.contact_name === m.phone)
          ? { contact_name: m.profileName }
          : {}),
      })
      .eq('id', known.id)
    if (updateError) throw updateError
    return { id: known.id as string, created: false }
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from('conversations')
    .insert({
      ...shared,
      organization_id: organizationId,
      contact_id: contactId,
      contact_phone: m.phone,
      contact_name: m.profileName,
      status: 'open',
      unread_count: m.isEcho ? 0 : 1,
      phone_number_id: phoneNumberId,
    })
    .select('id')
    .single()
  if (insertError) throw insertError
  return { id: created.id as string, created: true }
}

async function storeOrder(organizationId: string, contactId: string | null, conversationId: string, m: InboundMessage) {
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
      contact_id: contactId,
      conversation_id: conversationId,
      customer_phone: m.phone,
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
    customer_phone: m.phone,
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
    const contactId = await upsertContact(organizationId, m)
    const conversation = await upsertConversation(organizationId, phoneNumberId, contactId, m)
    const { error } = await supabaseAdmin.from('messages').insert({
      conversation_id: conversation.id,
      organization_id: organizationId,
      direction: m.isEcho ? 'outbound' : 'inbound',
      message_type: m.type,
      content_text: m.text,
      media_url: m.mediaId,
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
          contact_phone: m.phone,
          contact_name: m.profileName,
          response_data: answers,
        })
      }
      if (m.productInquiry) {
        await supabaseAdmin.from('commerce_events').insert({
          organization_id: organizationId,
          event_type: 'PRODUCT_SELECTED',
          customer_phone: m.phone,
          product_retailer_id: m.productInquiry,
          payload: m.raw,
        })
      }
      if (m.type === 'order' && m.raw.order && !m.isEcho) {
        orderId = await storeOrder(organizationId, contactId, conversation.id, m)
      }
    } catch (e) {
      console.error('[Webhook] side record failed', e)
    }
    return { organizationId, phoneNumberId, conversationId: conversation.id, contactId, orderId, isFirstMessage: conversation.created }
  } catch (e) {
    await supabaseAdmin.from('processed_messages').delete().match(claim)
    throw e
  }
}
