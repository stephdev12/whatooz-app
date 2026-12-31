import { supabaseAdmin } from '@/lib/supabase/admin'
import { getCheckoutStatus, type CheckoutState } from './saspay-api'
import { triggerEventAutomations } from '@/lib/automations/runtime'

const PLATFORM_FEE = 0.025 // 2.5 % Whatooz fee on shop sales
const PERIOD_MS = 30 * 24 * 60 * 60 * 1000
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Applies a verified SasPay state to a shop order payment (payment_transactions row).
 * The money part runs in one SQL transaction (settle_order_payment): it checks that the
 * amount really collected covers the order and that a session is only used once.
 */
async function applyOrderPayment(
  tx: { id: string; order_id: string; provider_transaction_id: string },
  state: CheckoutState
) {
  if (state.status === 'pending') return false
  const paid = state.status === 'paid'

  if (paid) {
    const { data: outcome, error } = await supabaseAdmin.rpc('settle_order_payment', {
      p_tx_id: tx.id,
      p_paid_amount: state.amount,
      p_paid_currency: state.currency,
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

/** Applies a verified state to a subscription checkout (subscription_checkouts row). */
async function applySubscriptionCheckout(
  row: { id: string; session_id: string; organization_id: string; plan_id: string; amount: number },
  state: CheckoutState
) {
  if (state.status === 'pending') return false

  // Paid less than the plan price: keep it out of the way for a manual check
  const short =
    state.status === 'paid' &&
    ((state.amount !== null && state.amount < Number(row.amount)) || (state.currency !== null && state.currency !== 'XOF'))
  const status = short ? 'review' : state.status

  const { data: claimed } = await supabaseAdmin
    .from('subscription_checkouts')
    .update({
      status,
      transaction_id: state.transactionId,
      paid_at: status === 'paid' ? new Date().toISOString() : null,
    })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('id')
  if (short) console.warn(`[Reconcile] subscription checkout ${row.id}: amount paid is below the plan price`)
  if (!claimed?.length || status !== 'paid') return !!claimed?.length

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
  return true
}

/** Re-checks one order right away (customer back on the shop). */
export async function reconcileOrder(orderId: string) {
  const { data: txs } = await supabaseAdmin
    .from('payment_transactions')
    .select('id, order_id, provider_transaction_id')
    .eq('order_id', orderId)
    .eq('provider', 'saspay')
    .eq('status', 'pending')
    .not('provider_transaction_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(3)
  for (const tx of txs ?? []) await applyOrderPayment(tx, await getCheckoutStatus(tx.provider_transaction_id))
}

const SUB_COLUMNS = 'id, session_id, organization_id, plan_id, amount'

/** Re-checks the pending subscription checkouts of one organization (billing return page). */
export async function reconcileOrgSubscriptions(organizationId: string) {
  const { data: rows } = await supabaseAdmin
    .from('subscription_checkouts')
    .select(SUB_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .gte('created_at', new Date(Date.now() - LOOKBACK_MS).toISOString())
    .limit(5)
  let paid = false
  for (const row of rows ?? []) {
    const state = await getCheckoutStatus(row.session_id)
    const applied = await applySubscriptionCheckout(row, state)
    if (applied && state.status === 'paid') paid = true
  }
  return { paid, pending: (rows?.length ?? 0) > 0 && !paid }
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
    .select('id, order_id, provider_transaction_id')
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
      if (await applyOrderPayment(tx, await getCheckoutStatus(tx.provider_transaction_id))) applied++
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
      if (await applySubscriptionCheckout(row, await getCheckoutStatus(row.session_id))) applied++
    } catch (e) {
      console.error('[Reconcile] subscription checkout', row.id, e)
    }
  }

  return { checked, applied }
}
