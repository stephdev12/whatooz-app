import { NextRequest, NextResponse } from 'next/server'
import { verifySaspayWebhook } from '@/lib/payments/saspay-api'
import { reconcilePendingPayments } from '@/lib/payments/reconcile'

export const dynamic = 'force-dynamic'

/**
 * SasPay webhook (orders AND subscriptions).
 * 1. Authenticate: HMAC-SHA256 over `${timestamp}.${rawBody}` (5-minute window).
 * 2. The event carries a SasPay *transaction*, not our checkout session, so it is
 *    used as a trigger: every pending checkout is re-read from SasPay's
 *    /checkout-sessions/{id}/status/ endpoint and the verified state is applied.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  if (!verifySaspayWebhook(rawBody, request.headers)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })
  }

  let event = ''
  try {
    event = JSON.parse(rawBody)?.event ?? ''
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (event === 'webhook.test') return NextResponse.json({ success: true, test: true })
  if (!event.startsWith('transaction.')) return NextResponse.json({ success: true, ignored: event })

  try {
    const result = await reconcilePendingPayments()
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[SasPay Webhook] reconcile error:', err)
    // 5xx => SasPay retries (+30s, +5min, +30min, +2h)
    return NextResponse.json({ error: 'Reconcile failed' }, { status: 500 })
  }
}
