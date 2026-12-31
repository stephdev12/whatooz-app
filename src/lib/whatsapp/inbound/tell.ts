import { preview } from '@/components/inbox/text'
import { formatMoney, formatPhone } from '@/lib/format'
import { tell } from '@/lib/push/send'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { InboundMessage } from './parse'
import type { StoredMessage } from './store'

/** Rings the phones of whoever answers there: its holder, or the whole team when nobody has it. */
export async function tellMessage(stored: StoredMessage, m: InboundMessage) {
  if (m.isEcho) return
  const { organizationId, conversationId, orderId, holder, customer } = stored
  const name = customer.name || formatPhone(customer.phone)
  if (orderId) {
    const { data: order } = await supabaseAdmin.from('orders').select('total_amount, currency').eq('id', orderId).maybeSingle()
    const amount = order ? `, ${formatMoney(Number(order.total_amount), order.currency)}` : ''
    await tell(organizationId, 'sale', { title: `Nouvelle commande${amount}`, body: name, url: `/dashboard/inbox?c=${conversationId}`, tag: `order-${orderId}` })
    return
  }
  // The assistant has it in hand: it calls when it needs someone
  if (holder === 'assistant') return
  await tell(organizationId, 'message', { title: name, body: preview(m.text).text || 'Nouveau message', url: `/dashboard/inbox?c=${conversationId}`, tag: conversationId, quiet: true }, { only: holder })
}
