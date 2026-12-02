import { supabaseAdmin } from '@/lib/supabase/admin'

export interface CartItemInput {
  id: string
  quantity: number
}

export interface ValidatedCart {
  validItems: { product_id: string; quantity: number; unit_price: number }[]
  totalAmount: number
  currency: string
}

const MAX_ITEMS = 50
const MAX_QTY = 999

/**
 * Server-side cart validation for public checkouts.
 * Prices always come from the DB; products must be active and belong to the shop's organization.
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

  const { data: products, error } = await supabaseAdmin
    .from('products')
    .select('id, price, currency, stock, is_active')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .in('id', [...qty.keys()])

  if (error || !products || products.length !== qty.size) {
    return { ok: false, error: 'Produit introuvable ou indisponible' }
  }

  const currency = products[0].currency || 'XOF'
  let totalAmount = 0
  const validItems = products.map((p) => {
    const quantity = qty.get(p.id)!
    totalAmount += Number(p.price) * quantity
    return { product_id: p.id, quantity, unit_price: Number(p.price) }
  })

  for (const p of products) {
    if (typeof p.stock === 'number' && p.stock < qty.get(p.id)!) {
      return { ok: false, error: 'Stock insuffisant' }
    }
    if ((p.currency || 'XOF') !== currency) return { ok: false, error: 'Devises incompatibles' }
  }

  if (!(totalAmount > 0)) return { ok: false, error: 'Montant invalide' }
  return { ok: true, cart: { validItems, totalAmount, currency } }
}
