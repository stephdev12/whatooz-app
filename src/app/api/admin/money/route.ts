import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth/guard'
import { resolvePlanReview } from '@/lib/payments/reconcile'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/** GET — withdrawals to pay and payments kept aside */
export async function GET() {
  const g = await requirePlatformAdmin()
  if (!g.ok) return g.response
  const [withdrawals, reviews, plans] = await Promise.all([
    supabaseAdmin.from('withdrawals').select('id, amount, currency, method, destination_phone, created_at, organizations(name)').eq('status', 'PENDING').order('created_at').limit(200),
    supabaseAdmin.from('payment_transactions').select('id, amount, currency, provider_transaction_id, customer_phone, metadata, created_at, organizations(name), orders(total_amount)').eq('status', 'review').order('created_at').limit(200),
    supabaseAdmin.from('subscription_checkouts').select('id, amount, paid_amount, created_at, organizations(name), plans(name)').eq('status', 'review').order('created_at').limit(200),
  ])
  if (withdrawals.error || reviews.error || plans.error) return NextResponse.json({ error: 'Liste indisponible' }, { status: 500 })
  return NextResponse.json({ withdrawals: withdrawals.data, reviews: reviews.data, plans: plans.data })
}

const Body = z.object({ type: z.enum(['withdrawal', 'review', 'plan']), id: z.string().uuid(), accept: z.boolean(), note: z.string().trim().max(200).optional() })

/** POST — withdrawal paid or refused; payment credited or closed */
export async function POST(request: Request) {
  const g = await requirePlatformAdmin()
  if (!g.ok) return g.response
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Demande invalide' }, { status: 400 })
  const { type, id, accept, note } = parsed.data
  const { data, error } =
    type === 'plan'
      ? await resolvePlanReview(id, accept).then((data) => ({ data, error: null }), (error) => ({ data: null, error }))
      : type === 'withdrawal'
      ? await supabaseAdmin.rpc('settle_withdrawal', { p_id: id, p_paid: accept, p_note: note ?? null })
      : await supabaseAdmin.rpc('resolve_payment_review', { p_tx_id: id, p_credit: accept })
  if (error) {
    console.error('[Admin money]', error)
    return NextResponse.json({ error: 'Non enregistré' }, { status: 500 })
  }
  if (data === 'already_applied') return NextResponse.json({ error: 'Déjà traité.' }, { status: 409 })
  if (data === 'nothing_paid') return NextResponse.json({ error: 'Aucune somme reçue sur ce paiement : classez-le.' }, { status: 409 })
  return NextResponse.json({ result: data })
}
