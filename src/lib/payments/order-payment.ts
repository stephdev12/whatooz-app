import { supabaseAdmin } from '@/lib/supabase/admin'
import { createCheckoutSession } from './saspay-api'

export interface OrderPaymentInput {
  organizationId: string
  orderId: string
  description: string
  customerName?: string | null
  customerPhone?: string | null
  customerEmail?: string | null
  returnUrl?: string
  metadata?: Record<string, unknown>
}

/**
 * Creates the SasPay checkout of an order and records it for reconciliation.
 * The amount always comes from the order row, never from the caller.
 */
export async function createOrderPayment(input: OrderPaymentInput) {
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, total_amount, currency, payment_status')
    .eq('id', input.orderId)
    .eq('organization_id', input.organizationId)
    .maybeSingle()
  if (error || !order) throw new Error('Commande introuvable')
  if (order.payment_status === 'PAID') throw new Error('Cette commande est déjà payée')
  const amount = Number(order.total_amount)
  if (!(amount > 0)) throw new Error('Montant de commande invalide')

  const session = await createCheckoutSession({
    amount,
    currency: order.currency || 'XOF',
    description: input.description,
    customer_email: input.customerEmail || 'client@whatooz.space',
    customer_name: input.customerName || input.customerPhone || 'Client Whatooz',
    customer_phone: input.customerPhone || undefined,
    return_url: input.returnUrl,
    metadata: { ...input.metadata, organization_id: input.organizationId, order_id: order.id },
  })
  if (!session?.id || !session?.checkout_url) throw new Error("SasPay n'a pas retourné de lien de paiement")

  const { error: txError } = await supabaseAdmin.from('payment_transactions').insert({
    organization_id: input.organizationId,
    order_id: order.id,
    provider: 'saspay',
    provider_transaction_id: session.id,
    payment_link: session.checkout_url,
    amount,
    currency: order.currency || 'XOF',
    status: 'pending',
    customer_phone: input.customerPhone || null,
    metadata: input.metadata ?? null,
  })
  // Without this row the payment could never be credited: fail loudly, before the link is shared
  if (txError) throw new Error(`Paiement non enregistré : ${txError.message}`)

  await supabaseAdmin
    .from('orders')
    .update({ payment_reference: session.id, saspay_checkout_url: session.checkout_url })
    .eq('id', order.id)

  return { checkoutUrl: session.checkout_url, sessionId: session.id, amount, currency: order.currency || 'XOF' }
}
