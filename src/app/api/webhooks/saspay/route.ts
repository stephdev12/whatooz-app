import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { SasPayService } from '@/lib/payments/saspay'

const PLATFORM_FEE = 0.025 // 2.5 % Whatooz fee on shop sales

/**
 * SasPay order-payment webhook.
 *
 * Security model: the payload is only a *notification*. We look up our own
 * pending transaction for the order, then re-read the checkout session from
 * SasPay server-to-server. Only that verified status (and amount) is applied.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const data = body.data || body
    const orderId: string | undefined = data.order_id || data.metadata?.order_id
    if (!orderId) return NextResponse.json({ success: true, ignored: true })

    const { data: tx } = await supabaseAdmin
      .from('payment_transactions')
      .select('id, status, amount, provider_transaction_id, order_id, organization_id')
      .eq('order_id', orderId)
      .eq('provider', 'saspay')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!tx?.provider_transaction_id) {
      return NextResponse.json({ error: 'Unknown transaction' }, { status: 404 })
    }
    if (tx.status === 'paid') {
      return NextResponse.json({ success: true, message: 'Already processed' })
    }

    const verified = await SasPayService.fetchVerifiedSession(tx.provider_transaction_id)
    if (!verified) {
      // Could not verify: let SasPay retry later
      return NextResponse.json({ error: 'Verification failed' }, { status: 502 })
    }
    if (verified.status === 'pending') return NextResponse.json({ success: true, pending: true })

    if (verified.status === 'paid' && verified.amount !== null && verified.amount < Number(tx.amount)) {
      console.error('[SasPay Webhook] Amount mismatch', { orderId, expected: tx.amount, got: verified.amount })
      return NextResponse.json({ error: 'Amount mismatch' }, { status: 400 })
    }

    // Idempotent state transition: only one concurrent webhook wins.
    const { data: claimed } = await supabaseAdmin
      .from('payment_transactions')
      .update({ status: verified.status, updated_at: new Date().toISOString() })
      .eq('id', tx.id)
      .neq('status', 'paid')
      .select('id')
    if (!claimed?.length) return NextResponse.json({ success: true, message: 'Already processed' })

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select('id, organization_id, total_amount')
      .eq('id', orderId)
      .maybeSingle()
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

    if (verified.status === 'paid') {
      const gross = Number(order.total_amount)
      const fee = Math.round(gross * PLATFORM_FEE)
      const net = gross - fee

      const { error: creditError } = await supabaseAdmin.rpc('increment_wallet_balance', {
        org_id: order.organization_id,
        amount_to_add: net,
      })
      if (creditError) throw creditError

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
        payment_status: verified.status.toUpperCase(),
        payment_reference: tx.provider_transaction_id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)

    await supabaseAdmin.from('commerce_events').insert({
      organization_id: order.organization_id,
      event_type: verified.status === 'paid' ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED',
      order_id: orderId,
      payload: verified.raw,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[SasPay Webhook] Error:', err)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
