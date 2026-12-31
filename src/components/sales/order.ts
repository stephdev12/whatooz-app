import type { Tone } from '@/components/ui/icon'
import { addressOf } from '@/lib/format'

export interface OrderItem {
  id: string
  name: string | null
  retailer_id: string
  quantity: number
  unit_price: number
  image_url: string | null
}
export interface Order {
  id: string
  total_amount: number
  currency: string
  status: string
  payment_status: string | null
  payment_provider: string | null
  payment_reference: string | null
  saspay_checkout_url: string | null
  customer_phone: string | null
  created_at: string
  metadata: { source?: string; customer_name?: string; description?: string; note?: string } | null
  contacts: { name: string | null; phone: string } | null
  order_items: OrderItem[]
}
export const ORDER_FIELDS = 'id, total_amount, currency, status, payment_status, payment_provider, payment_reference, saspay_checkout_url, customer_phone, created_at, metadata, contacts(name, phone), order_items(id, name, retailer_id, quantity, unit_price, image_url)'

export const phoneOf = (o: Order) => o.contacts?.phone || o.customer_phone || ''
export const nameOf = (o: Order) => {
  const name = o.contacts?.name || o.metadata?.customer_name || ''
  return addressOf(name) === phoneOf(o) ? '' : name
}
export const contentsOf = (o: Order) => {
  const [first, ...rest] = o.order_items
  if (!first) return o.metadata?.description || 'Paiement'
  return `${first.quantity > 1 ? `${first.quantity} × ` : ''}${first.name || first.retailer_id}${rest.length ? ` et ${rest.length} autre${rest.length > 1 ? 's' : ''}` : ''}`
}

type State = { label: string; tone: 'gray' | 'green' | 'amber' | 'blue'; icon: Tone }
export function orderState(o: Pick<Order, 'status' | 'payment_status'>): State {
  const paid = o.payment_status === 'PAID'
  if (o.payment_status === 'REVIEW') return { label: 'Paiement à vérifier', tone: 'amber', icon: 'amber' }
  if (o.status === 'DELIVERED') return paid ? { label: 'Livrée', tone: 'gray', icon: 'gray' } : { label: 'Livrée, à payer', tone: 'amber', icon: 'amber' }
  if (paid) return { label: 'Payée', tone: 'green', icon: 'green' }
  if (o.status === 'CANCELLED') return { label: 'Annulée', tone: 'gray', icon: 'gray' }
  return { label: 'À payer', tone: 'amber', icon: 'amber' }
}
