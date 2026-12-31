import { countryCode, international } from '@/lib/phone'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'

export interface CartItemInput {
  id: string
  quantity: number
}

export interface ValidatedCart {
  items: {
    meta_product_id: string
    retailer_id: string
    name: string | null
    image_url: string | null
    quantity: number
    unit_price: number
    currency: string
  }[]
  totalAmount: number
  currency: string
}

export interface ShopCustomer {
  name: string
  phone: string
  email: string | null
}

const MAX_ITEMS = 50
const MAX_QTY = 999

/** Products of the synced Meta catalog that can be sold online. */
export function sellableProducts(organizationId: string) {
  return supabaseAdmin
    .from('meta_catalog_products')
    .select('id, retailer_id, name, description, price, currency, image_url, availability')
    .eq('organization_id', organizationId)
    .gt('price', 0)
    .or('availability.is.null,availability.neq.out of stock')
}

/**
 * Server-side cart validation for public checkouts.
 * Prices always come from the DB; products must be available and belong to the shop's organization.
 */
export async function validateCart(
  organizationId: unknown,
  items: unknown
): Promise<{ ok: true; cart: ValidatedCart } | { ok: false; error: string }> {
  if (typeof organizationId !== 'string' || !organizationId) return { ok: false, error: 'Boutique invalide' }
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) {
    return { ok: false, error: 'Panier invalide' }
  }

  const qty = new Map<string, number>()
  for (const raw of items as CartItemInput[]) {
    const q = Number(raw?.quantity)
    if (typeof raw?.id !== 'string' || !Number.isInteger(q) || q < 1 || q > MAX_QTY) {
      return { ok: false, error: 'Quantité invalide' }
    }
    qty.set(raw.id, (qty.get(raw.id) ?? 0) + q)
  }

  const { data: products, error } = await sellableProducts(organizationId).in('id', [...qty.keys()])
  if (error || !products || products.length !== qty.size) {
    return { ok: false, error: 'Produit introuvable ou indisponible' }
  }

  const currency = products[0].currency || 'XOF'
  if (products.some((p) => (p.currency || 'XOF') !== currency)) return { ok: false, error: 'Devises incompatibles' }

  let totalAmount = 0
  const lines = products.map((p) => {
    const quantity = qty.get(p.id)!
    const unit_price = Number(p.price)
    totalAmount += unit_price * quantity
    return {
      meta_product_id: p.id,
      retailer_id: p.retailer_id,
      name: p.name,
      image_url: p.image_url,
      quantity,
      unit_price,
      currency,
    }
  })
  return { ok: true, cart: { items: lines, totalAmount, currency } }
}

export function parseCustomer(raw: any): { ok: true; customer: ShopCustomer } | { ok: false; error: string } {
  const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : ''
  const phone = typeof raw?.phone === 'string' ? raw.phone.replace(/[\s().-]/g, '') : ''
  const email = typeof raw?.email === 'string' ? raw.email.trim().slice(0, 200) : ''
  if (!name) return { ok: false, error: 'Nom requis' }
  if (!/^\+?\d{8,15}$/.test(phone)) return { ok: false, error: 'Numéro de téléphone invalide' }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'E-mail invalide' }
  return { ok: true, customer: { name, phone, email: email || null } }
}

/** Creates the contact (if new), the order and its lines from a validated cart. */
export async function createShopOrder(input: {
  organizationId: string
  cart: ValidatedCart
  customer: ShopCustomer
  provider: 'saspay' | 'whatsapp'
}) {
  const { organizationId, cart, provider } = input
  // A local number gets the country code of the shop's own number, or the order would never find its conversation
  const own = await getWhatsAppConfig<{ display_phone_number: string | null }>({ organizationId, select: 'display_phone_number' })
  const customer = { ...input.customer, phone: international(input.customer.phone, countryCode(own?.display_phone_number)) }

  const { data: existing } = await supabaseAdmin
    .from('contacts')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('phone', customer.phone)
    .limit(1)
  let contactId = existing?.[0]?.id ?? null
  if (!contactId) {
    const { data: created } = await supabaseAdmin
      .from('contacts')
      .insert({ organization_id: organizationId, name: customer.name, phone: customer.phone, email: customer.email })
      .select('id')
      .single()
    contactId = created?.id ?? null
  }

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      customer_phone: customer.phone,
      subtotal: cart.totalAmount,
      total_amount: cart.totalAmount,
      currency: cart.currency,
      status: 'PENDING_PAYMENT',
      payment_status: 'PENDING',
      payment_provider: provider,
      metadata: { source: 'shop', customer_name: customer.name, customer_email: customer.email },
    })
    .select('id')
    .single()
  if (error || !order) throw new Error('Commande non créée')

  const { error: itemsError } = await supabaseAdmin
    .from('order_items')
    .insert(cart.items.map((i) => ({ order_id: order.id, ...i })))
  if (itemsError) {
    await supabaseAdmin.from('orders').delete().eq('id', order.id)
    throw new Error('Commande non créée')
  }
  return order.id as string
}
