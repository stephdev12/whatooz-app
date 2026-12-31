import { NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth/guard'
import { getPlanDefinition, TRIAL_PLAN_CODE } from '@/lib/plans'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/** GET — every workspace with its plan and sales, for the administration page */
export async function GET() {
  const g = await requirePlatformAdmin()
  if (!g.ok) return g.response
  const { data, error } = await supabaseAdmin.rpc('platform_overview')
  if (error) {
    console.error('[Admin overview]', error)
    return NextResponse.json({ error: 'Chiffres indisponibles' }, { status: 500 })
  }
  const now = new Date().toISOString()
  const spaces = (data as any[]).map(({ status, trial_ends_at, current_period_end, plan_code, ...space }) => {
    const paid = status === 'active' && (!current_period_end || current_period_end > now)
    const trial = status === 'trialing' && trial_ends_at > now
    const plan = getPlanDefinition(trial ? TRIAL_PLAN_CODE : plan_code)
    return {
      ...space,
      state: paid ? 'paid' : trial ? 'trial' : 'ended',
      plan: plan.name,
      until: paid ? current_period_end : trial_ends_at,
      // Only what someone really pays each month: no trials, no plans given without an end date
      monthly: paid && current_period_end && plan.priceFcfa !== 'custom' ? plan.priceFcfa : 0,
    }
  })
  return NextResponse.json({ spaces })
}
