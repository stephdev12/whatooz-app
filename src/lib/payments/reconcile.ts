import { supabaseAdmin } from '@/lib/supabase/admin'
import { getCheckoutStatus, type NormalizedStatus } from './saspay-api'
import { triggerEventAutomations } from '@/lib/automations/runtime'

const PLATFORM_FEE = 0.025 // 2.5 % Whatooz fee on shop sales
const PERIOD_MS = 30 * 24 * 60 * 60 * 1000
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Applies a verified status to a shop order payment (payment_transactions row).
 * Idempotent: the pending -> paid transition can only be claimed once.
 */
async function applyOrderPayment(
  tx: { id: string; order_id: string; provider_transaction_id: string },
  status: NormalizedStatus,
  raw: unknown
) {
  if (status === 'pending') return false

  const { data: claimed } = await supabaseAdmin
    .from('payment_transactions')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', tx.id)
    .eq('status', 'pending')
    .select('id')
  if (!claimed?.length) return false

  const { data: order } = await supabaseAdmin
    .from('orders')
    .select('id, organization_id, total_amount, currency, contact_id, conversation_id, customer_phone')
    .eq('id', tx.order_id)
    .maybeSingle()
  if (!order) return false

  if (status === 'paid') {
    const gross = Number(order.total_amount)
    const fee = Math.round(gross * PLATFORM_FEE)
    const net = gross - fee

    const { error } = await supabaseAdmin.rpc('increment_wallet_balance', {
      org_id: order.organization_id,
      amount_to_add: net,
    })
    if (error) throw error

    const { data: wallet } = await supabaseAdmin
      .from('wallets')
      .select('id, available_balance')
      .eq('organization_id', order.organization_id)
      .single()
    if (wallet) {
      await supabaseAdmin.from('wallet_transactions').insert({
        wallet_id: wallet.id,
        type: 'SALE',
        amount: net,
        direction: 'CREDIT',
        reference_type: 'order',
        reference_id: order.id,
        balance_before: Number(wallet.available_balance) - net,
        balance_after: wallet.available_balance,
        status: 'COMPLETED',
        idempotency_key: `sale:${tx.id}`,
        metadata: { gross_amount: gross, fee_amount: fee, saspay_session: tx.provider_transaction_id },
      })
    }
  }

  await supabaseAdmin
    .from('orders')
    .update({
      payment_status: status.toUpperCase(),
      payment_reference: tx.provider_transaction_id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id)

  // Feeds commerce automations (PAYMENT_SUCCESS / PAYMENT_FAILED triggers)
  await supabaseAdmin.from('commerce_events').insert({
    organization_id: order.organization_id,
    event_type: status === 'paid' ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED',
    order_id: order.id,
    payload: raw as any,
  })

  // Runs "Paiement confirmé" automations (e.g. thank-you message, add to sheet)
  if (order.customer_phone) {
    try {
      await triggerEventAutomations({
        organizationId: order.organization_id,
        triggerType: status === 'paid' ? 'payment_confirmed' : 'payment_failed',
        contactPhone: order.customer_phone,
        contactId: order.contact_id,
        conversationId: order.conversation_id,
        order,
        payment: { status, provider: 'saspay', reference: tx.provider_transaction_id },
      })
    } catch (e) {
      console.error('[Reconcile] payment automations failed', e)
    }
  }
  return true
}

/** Applies a verified status to a subscription checkout (subscription_checkouts row). */
async function applySubscriptionCheckout(
  row: { id: string; session_id: string; organization_id: string; plan_id: string },
  status: NormalizedStatus,
  transactionId: string | null
) {
  if (status === 'pending') return false

  const { data: claimed } = await supabaseAdmin
    .from('subscription_checkouts')
    .update({
      status,
      transaction_id: transactionId,
      paid_at: status === 'paid' ? new Date().toISOString() : null,
    })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('id')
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

/** Re-checks the pending subscription checkouts of one organization (billing return page). */
export async function reconcileOrgSubscriptions(organizationId: string) {
  const { data: rows } = await supabaseAdmin
    .from('subscription_checkouts')
    .select('id, session_id, organization_id, plan_id')
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .gte('created_at', new Date(Date.now() - LOOKBACK_MS).toISOString())
    .limit(5)
  let paid = false
  for (const row of rows ?? []) {
    const v = await getCheckoutStatus(row.session_id)
    await applySubscriptionCheckout(row, v.status, v.transactionId)
    if (v.status === 'paid') paid = true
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
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(limit)

  for (const tx of orderTxs ?? []) {
    try {
      checked++
      const v = await getCheckoutStatus(tx.provider_transaction_id)
      if (await applyOrderPayment(tx, v.status, v.raw)) applied++
    } catch (e) {
      console.error('[Reconcile] order tx', tx.id, e)
    }
  }

  const { data: subRows } = await supabaseAdmin
    .from('subscription_checkouts')
    .select('id, session_id, organization_id, plan_id')
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(limit)

  for (const row of subRows ?? []) {
    try {
      checked++
      const v = await getCheckoutStatus(row.session_id)
      if (await applySubscriptionCheckout(row, v.status, v.transactionId)) applied++
    } catch (e) {
      console.error('[Reconcile] subscription checkout', row.id, e)
    }
  }

  return { checked, applied }
}
