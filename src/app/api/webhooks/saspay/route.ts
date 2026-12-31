import { NextRequest, NextResponse } from 'next/server'
import { verifySaspayWebhook } from '@/lib/payments/saspay-api'
import { reconcilePendingPayments } from '@/lib/payments/reconcile'

export const dynamic = 'force-dynamic'

/** SasPay checks that the address answers before it accepts it. */
export const GET = () => NextResponse.json({ status: 'active' })

/**
 * SasPay webhook (orders AND subscriptions).
 * 1. SasPay calls the address once before it gives the signing key: whatever is not about
 *    a payment is acknowledged and changes nothing.
 * 2. Authenticate: HMAC-SHA256 over `${timestamp}.${rawBody}` (5-minute window).
 * 3. The event carries a SasPay *transaction*, not our checkout session, so it is
 *    used as a trigger: every pending checkout is re-read from SasPay's
 *    /checkout-sessions/{id}/status/ endpoint and the verified state is applied.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  let event = ''
  try {
    event = String(JSON.parse(rawBody)?.event ?? '')
  } catch {
    // An empty call: nothing to read
  }
  if (!event.startsWith('transaction.')) return NextResponse.json({ success: true, ignored: true })

  if (!verifySaspayWebhook(rawBody, request.headers)) {
    // Without the key nothing can be trusted, so nothing is read: the scheduler confirms payments
    if (!process.env.SASPAY_WEBHOOK_SECRET) return NextResponse.json({ success: true, ignored: true })
    return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })
  }

  try {
    const result = await reconcilePendingPayments()
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[SasPay Webhook] reconcile error:', err)
    // 5xx => SasPay retries (+30s, +5min, +30min, +2h)
    return NextResponse.json({ error: 'Reconcile failed' }, { status: 500 })
  }
}
