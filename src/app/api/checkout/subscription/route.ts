import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { createCheckoutSession } from '@/lib/payments/saspay-api'
import { getPlanDefinition, normalizePlanCode } from '@/lib/plans'

export async function POST(req: Request) {
  try {
    const { planId } = await req.json()
    if (typeof planId !== 'string' || !planId) {
      return NextResponse.json({ error: 'planId requis' }, { status: 400 })
    }

    // 1. Only OWNER/ADMIN of the organization can buy a plan
    const guard = await requireOrgMember(req, { minRole: 'ADMIN' })
    if (!guard.ok) return guard.response
    const { orgId: organization_id, user } = guard.ctx
    const supabase = await createClient()

    // 2. Fetch the plan details from database or static config
    let plan: any = null
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(planId)

    if (isUuid) {
      const { data: dbPlan } = await supabase
        .from('plans')
        .select('*')
        .eq('id', planId)
        .maybeSingle()
      plan = dbPlan
    } else {
      const { data: dbPlan } = await supabase
        .from('plans')
        .select('*')
        .eq('code', normalizePlanCode(planId))
        .maybeSingle()
      plan = dbPlan
    }

    // Fallback to static config if database row not yet created
    if (!plan) {
      const staticDef = getPlanDefinition(planId)
      plan = {
        id: isUuid ? planId : null,
        name: staticDef.name,
        price_fcfa: typeof staticDef.priceFcfa === 'number' ? staticDef.priceFcfa : 0,
      }
    }

    // 3. No free plan: the only free access is the 1-month trial
    if (!plan.id || !(plan.price_fcfa > 0)) {
      return NextResponse.json({ error: 'Forfait invalide' }, { status: 400 })
    }

    // 4. Create the SasPay hosted checkout, then record it for reconciliation
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
    const session = await createCheckoutSession({
      amount: plan.price_fcfa,
      currency: 'XOF',
      description: `Abonnement Whatooz - Forfait ${plan.name}`,
      customer_email: user.email || 'client@whatooz.com',
      customer_name: user.user_metadata?.full_name || 'Client',
      metadata: { type: 'subscription', organization_id, plan_id: plan.id },
      return_url: `${appUrl}/dashboard/settings/billing?status=success`,
    })

    const { error: recordError } = await supabaseAdmin.from('subscription_checkouts').insert({
      session_id: session.id,
      organization_id,
      plan_id: plan.id,
      amount: plan.price_fcfa,
      created_by: user.id,
    })
    if (recordError) throw recordError

    return NextResponse.json({ checkout_url: session.checkout_url, session_id: session.id })
  } catch (error: any) {
    console.error('Checkout error:', error)
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 })
  }
}
