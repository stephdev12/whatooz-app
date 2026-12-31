import { supabaseAdmin } from '@/lib/supabase/admin'
import { getCheckoutStatus, type CheckoutState } from './saspay-api'
import { triggerEventAutomations } from '@/lib/automations/runtime'
import { formatMoney } from '@/lib/format'
import { tell } from '@/lib/push/send'

const PLATFORM_FEE = 0.025 // 2.5 % Whatooz fee on shop sales
const PERIOD_MS = 30 * 24 * 60 * 60 * 1000
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

const TX_COLUMNS = 'id, order_id, provider_transaction_id, amount, currency'
type OrderTx = { id: string; order_id: string; provider_transaction_id: string; amount: number; currency: string | null }
const orderState = (tx: OrderTx) => getCheckoutStatus(tx.provider_transaction_id, { amount: Number(tx.amount), currency: tx.currency || 'XOF' })

/**
 * Applies a verified SasPay state to a shop order payment (payment_transactions row).
 * The money part runs in one SQL transaction (settle_order_payment): it checks that the
 * amount really collected covers the order and that a session is only used once.
 */
async function applyOrderPayment(
  tx: OrderTx,
  state: CheckoutState
) {
  if (state.status === 'pending') return false
  const paid = state.status === 'paid'

  if (paid) {
    const { data: outcome, error } = await supabaseAdmin.rpc('settle_order_payment', {
      p_tx_id: tx.id,
      p_paid_amount: state.amount,
      p_paid_currency: tx.currency || 'XOF',
      p_fee_rate: PLATFORM_FEE,
    })
    if (error) throw error
    if (outcome !== 'paid') {
      if (outcome !== 'already_applied') console.warn(`[Reconcile] transaction ${tx.id} not credited: ${outcome}`)
      return false
    }
  } else {
    const { data: claimed } = await supabaseAdmin
      .from('payment_transactions')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('id', tx.id)
      .eq('status', 'pending')
      .select('id')
    if (!claimed?.length) return false
    // A failed attempt never downgrades an order already paid by another one
    await supabaseAdmin
      .from('orders')
      .update({ payment_status: 'FAILED', updated_at: new Date().toISOString() })
      .eq('id', tx.order_id)
      .neq('payment_status', 'PAID')
  }

  const { data: order } = await supabaseAdmin
    .from('orders')
    .select('id, organization_id, total_amount, currency, contact_id, conversation_id, customer_phone')
    .eq('id', tx.order_id)
    .maybeSingle()
  if (!order) return true

  if (paid) {
    const { data: buyer } = order.contact_id ? await supabaseAdmin.from('contacts').select('name').eq('id', order.contact_id).maybeSingle() : { data: null }
    const amount = formatMoney(state.amount ?? Number(order.total_amount), order.currency)
    await tell(order.organization_id, 'sale', { title: `Vente payée, ${amount}`, body: buyer?.name || 'Un client vient de payer sa commande.', url: '/dashboard/orders', tag: `order-${order.id}` })
  }

  // Feeds commerce automations (PAYMENT_SUCCESS / PAYMENT_FAILED triggers)
  await supabaseAdmin.from('commerce_events').insert({
    organization_id: order.organization_id,
    event_type: paid ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED',
    order_id: order.id,
    payload: { session_id: tx.provider_transaction_id, status: state.status },
  })

  // Runs "Paiement confirmé" automations (e.g. thank-you message, add to sheet)
  if (order.customer_phone) {
    try {
      await triggerEventAutomations({
        organizationId: order.organization_id,
        triggerType: paid ? 'payment_confirmed' : 'payment_failed',
        contactPhone: order.customer_phone,
        contactId: order.contact_id,
        conversationId: order.conversation_id,
        order,
        payment: { status: state.status, provider: 'saspay', reference: tx.provider_transaction_id },
      })
    } catch (e) {
      console.error('[Reconcile] payment automations failed', e)
    }
  }
  return true
}

/** Applies a verified state to a subscription checkout; tells what it became, or null when nothing changed. */
async function applySubscriptionCheckout(
  row: { id: string; session_id: string; organization_id: string; plan_id: string; amount: number },
  state: CheckoutState
): Promise<'paid' | 'failed' | 'review' | null> {
  if (state.status === 'pending') return null

  // Paid less than the plan price, or amount unknown: a person decides from the administration
  const short = state.status === 'paid' && (state.amount === null || state.amount < Number(row.amount))
  const status = short ? 'review' : state.status

  const { data: claimed, error } = await supabaseAdmin
    .from('subscription_checkouts')
    .update({
      status,
      transaction_id: state.transactionId,
      paid_amount: state.amount,
      paid_at: status === 'paid' ? new Date().toISOString() : null,
    })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('id')
  if (error) throw error
  if (short) console.warn(`[Reconcile] subscription checkout ${row.id}: amount paid is ${state.amount ?? 'unknown'}, plan price ${row.amount}`)
  if (!claimed?.length) return null
  if (status === 'paid') await extendPlan(row)
  return status
}

/** Adds 30 days of the plan to the workspace. */
async function extendPlan(row: { session_id: string; organization_id: string; plan_id: string }) {
  const { data: sub } = await supabaseAdmin
    .from('subscriptions')
    .select('current_period_end')
    .eq('organization_id', row.organization_id)
    .maybeSingle()

  // Renewal extends from the later of now / current end: no paid day is lost
  const base = Math.max(Date.now(), sub?.current_period_end ? Date.parse(sub.current_period_end) : 0)
  const { error } = await supabaseAdmin.from('subscriptions').upsert(
    {
      organization_id: row.organization_id,
      plan_id: row.plan_id,
      status: 'active',
      current_period_end: new Date(base + PERIOD_MS).toISOString(),
      last_payment_reference: row.session_id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'organization_id' }
  )
  if (error) throw error
}

/** Administration: a plan payment kept aside is accepted or closed, once. */
export async function resolvePlanReview(id: string, accept: boolean) {
  const { data: row, error } = await supabaseAdmin
    .from('subscription_checkouts')
    .update(accept ? { status: 'paid', paid_at: new Date().toISOString() } : { status: 'closed' })
    .eq('id', id)
    .eq('status', 'review')
    .select('session_id, organization_id, plan_id')
    .maybeSingle()
  if (error) throw error
  if (!row) return 'already_applied'
  if (accept) await extendPlan(row)
  return accept ? 'credited' : 'closed'
}

/** Re-checks one order right away (customer back on the shop). */
export async function reconcileOrder(orderId: string) {
  const { data: txs } = await supabaseAdmin
    .from('payment_transactions')
    .select(TX_COLUMNS)
    .eq('order_id', orderId)
    .eq('provider', 'saspay')
    .eq('status', 'pending')
    .not('provider_transaction_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(3)
  for (const tx of txs ?? []) await applyOrderPayment(tx, await orderState(tx))
}

const SUB_COLUMNS = 'id, session_id, organization_id, plan_id, amount'
const planState = (row: { session_id: string; amount: number }) => getCheckoutStatus(row.session_id, { amount: Number(row.amount), currency: 'XOF' })

/** Re-checks the pending subscription checkouts of one organization (billing return page). */
export async function reconcileOrgSubscriptions(organizationId: string) {
  const { data: rows } = await supabaseAdmin
    .from('subscription_checkouts')
    .select(SUB_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .gte('created_at', new Date(Date.now() - LOOKBACK_MS).toISOString())
    .limit(5)
  const results = []
  for (const row of rows ?? []) results.push(await applySubscriptionCheckout(row, await planState(row)))
  const paid = results.includes('paid')
  return { paid, review: !paid && results.includes('review'), pending: !paid && results.includes(null) }
}

/**
 * Reconciles every recent pending SasPay checkout (orders + subscriptions)
 * against SasPay's live status. Called by the signed webhook and the cron job,
 * so a lost webhook never leaves a payment unapplied.
 */
export async function reconcilePendingPayments(limit = 50) {
  const since = new Date(Date.now() - LOOKBACK_MS).toISOString()
  let applied = 0
  let checked = 0

  const { data: orderTxs } = await supabaseAdmin
    .from('payment_transactions')
    .select(TX_COLUMNS)
    .eq('provider', 'saspay')
    .eq('status', 'pending')
    .not('provider_transaction_id', 'is', null)
    .not('order_id', 'is', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(limit)

  for (const tx of orderTxs ?? []) {
    try {
      checked++
      if (await applyOrderPayment(tx, await orderState(tx))) applied++
    } catch (e) {
      console.error('[Reconcile] order tx', tx.id, e)
    }
  }

  const { data: subRows } = await supabaseAdmin
    .from('subscription_checkouts')
    .select(SUB_COLUMNS)
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(limit)

  for (const row of subRows ?? []) {
    try {
      checked++
      if (await applySubscriptionCheckout(row, await planState(row))) applied++
    } catch (e) {
      console.error('[Reconcile] subscription checkout', row.id, e)
    }
  }

  return { checked, applied }
}
