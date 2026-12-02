import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { SasPayService } from '@/lib/payments/saspay'

const PERIOD_MS = 30 * 24 * 60 * 60 * 1000

/**
 * SasPay subscription webhook.
 * The payload only tells us *which* checkout session changed. Everything else
 * (status, amount, organization, plan) is read back from SasPay itself.
 */
export async function POST(req: Request) {
  try {
    const payload = await req.json().catch(() => null)
    if (!payload) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const d = payload.data || payload
    const sessionId: string | undefined = d.checkout_session_id || d.session_id || d.id
    if (!sessionId || typeof sessionId !== 'string') {
      return NextResponse.json({ success: true, ignored: true })
    }

    const verified = await SasPayService.fetchVerifiedSession(sessionId)
    if (!verified) return NextResponse.json({ error: 'Verification failed' }, { status: 502 })
    if (verified.status !== 'paid') return NextResponse.json({ success: true, status: verified.status })

    const meta = verified.raw?.metadata || verified.raw?.data?.metadata || {}
    if (meta.type !== 'subscription' || !meta.organization_id || !meta.plan_id) {
      return NextResponse.json({ success: true, ignored: true })
    }

    const { data: plan } = await supabaseAdmin
      .from('plans')
      .select('id, price_fcfa')
      .eq('id', meta.plan_id)
      .maybeSingle()
    if (!plan) return NextResponse.json({ error: 'Unknown plan' }, { status: 400 })
    if (verified.amount !== null && verified.amount < plan.price_fcfa) {
      console.error('[Subscription Webhook] Amount mismatch', { sessionId, expected: plan.price_fcfa, got: verified.amount })
      return NextResponse.json({ error: 'Amount mismatch' }, { status: 400 })
    }

    const { data: sub } = await supabaseAdmin
      .from('subscriptions')
      .select('current_period_end, last_payment_reference')
      .eq('organization_id', meta.organization_id)
      .maybeSingle()

    // Idempotency: the same session is applied only once
    if (sub?.last_payment_reference === sessionId) {
      return NextResponse.json({ success: true, message: 'Already processed' })
    }

    // Renewal extends from the later of now / current end (no lost days)
    const base = Math.max(Date.now(), sub?.current_period_end ? Date.parse(sub.current_period_end) : 0)
    const { error } = await supabaseAdmin
      .from('subscriptions')
      .upsert(
        {
          organization_id: meta.organization_id,
          plan_id: plan.id,
          status: 'active',
          current_period_end: new Date(base + PERIOD_MS).toISOString(),
          last_payment_reference: sessionId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'organization_id' }
      )
    if (error) {
      console.error('[Subscription Webhook] DB error:', error)
      return NextResponse.json({ error: 'Database update failed' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[Subscription Webhook] Error:', error)
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 })
  }
}
