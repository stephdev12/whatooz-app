import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { reconcileOrgSubscriptions } from '@/lib/payments/reconcile'

export const dynamic = 'force-dynamic'

/** Called by the billing page when the user comes back from SasPay checkout. */
export async function POST(request: Request) {
  const guard = await requireOrgMember(request)
  if (!guard.ok) return guard.response
  try {
    return NextResponse.json(await reconcileOrgSubscriptions(guard.ctx.orgId))
  } catch (err) {
    console.error('[Billing reconcile]', err)
    return NextResponse.json({ error: 'Vérification du paiement impossible pour le moment' }, { status: 502 })
  }
}
