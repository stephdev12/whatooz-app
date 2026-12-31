import { createClient } from '@/lib/supabase/server'
import { getPlanDefinition, normalizePlanCode, type PlanCode, type PlanDefinition } from '@/lib/plans'
import { isPlatformAdmin } from '@/lib/admin'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { TRIAL_DAYS, TRIAL_PLAN_CODE } from '@/lib/plans'

export type QuotaType = 'team_members' | 'automations' | 'whatsapp_numbers' | 'campaigns' | 'scheduled_campaigns'

export interface QuotaCheckResult {
  allowed: boolean
  error?: string
  current?: number
  max?: number
  planCode?: PlanCode
  planName?: string
}

/**
 * Récupère le plan actif d'une organisation (en tenant compte de l'état d'essai et de l'abonnement).
 */
export async function getOrganizationPlan(organizationId: string): Promise<{
  plan: PlanDefinition
  status: 'trialing' | 'active' | 'expired' | 'canceled'
  trialEndsAt?: string | null
  currentPeriodEnd?: string | null
}> {
  const supabase = await createClient()

  // Le Super Admin de la plateforme n'a AUCUNE restriction d'abonnement
  const { data: { user } } = await supabase.auth.getUser()
  if (user && isPlatformAdmin(user.email)) {
    return {
      plan: getPlanDefinition('enterprise'),
      status: 'active',
      trialEndsAt: null,
      currentPeriodEnd: null,
    }
  }

  const { data: subscription } = await supabaseAdmin
    .from('subscriptions')
    .select('status, trial_ends_at, current_period_end, plans(code, name, max_agents, max_automations, max_messages_per_month)')
    .eq('organization_id', organizationId)
    .maybeSingle()

  if (!subscription) {
    // No subscription row (should not happen: created by trigger with the trial).
    // Grant the trial for 30 days after the organization creation, then lock.
    const { data: org } = await supabaseAdmin.from('organizations').select('created_at').eq('id', organizationId).maybeSingle()
    const trialEnd = org?.created_at ? new Date(Date.parse(org.created_at) + TRIAL_DAYS * 86400000) : new Date(0)
    const inTrial = trialEnd > new Date()
    return {
      plan: getPlanDefinition(inTrial ? TRIAL_PLAN_CODE : 'free'),
      status: inTrial ? 'trialing' : 'expired',
      trialEndsAt: trialEnd.toISOString(),
    }
  }

  const rawPlanName = Array.isArray(subscription.plans)
    ? subscription.plans[0]?.name || subscription.plans[0]?.code
    : (subscription.plans as any)?.name || (subscription.plans as any)?.code

  const now = new Date()
  let status: 'trialing' | 'active' | 'expired' | 'canceled' = 'active'

  if (subscription.status === 'trialing') {
    if (subscription.trial_ends_at && new Date(subscription.trial_ends_at) < now) {
      status = 'expired'
    } else {
      status = 'trialing'
    }
  } else if (subscription.status === 'active') {
    if (subscription.current_period_end && new Date(subscription.current_period_end) < now) {
      status = 'expired'
    } else {
      status = 'active'
    }
  } else {
    status = (subscription.status as any) || 'canceled'
  }

  // Pendant la période d'essai gratuite, accorder les capacités complètes du plan Growth (le plus populaire)
  // pour que l'utilisateur découvre la puissance de la plateforme
  if (status === 'trialing') {
    return {
      plan: getPlanDefinition(TRIAL_PLAN_CODE),
      status,
      trialEndsAt: subscription.trial_ends_at,
      currentPeriodEnd: subscription.current_period_end,
    }
  }

  // Si l'essai est expiré et qu'aucun plan payant n'est actif, rétrograder automatiquement sur les limites Free
  if (status === 'expired') {
    return {
      plan: getPlanDefinition('free'),
      status,
      trialEndsAt: subscription.trial_ends_at,
      currentPeriodEnd: subscription.current_period_end,
    }
  }

  const resolvedCode = normalizePlanCode(rawPlanName)
  return {
    plan: getPlanDefinition(resolvedCode),
    status,
    trialEndsAt: subscription.trial_ends_at,
    currentPeriodEnd: subscription.current_period_end,
  }
}

const COUNTED = {
  team_members: { table: 'organization_members', limit: 'users', what: 'personnes' },
  whatsapp_numbers: { table: 'whatsapp_config', limit: 'whatsappNumbers', what: 'numéros WhatsApp' },
  automations: { table: 'automations', limit: 'activeAutomations', what: 'automatisations actives' },
} as const

/** Whether the workspace's plan allows one more of something, or a feature. */
export async function checkQuota(organizationId: string, quotaType: QuotaType): Promise<QuotaCheckResult> {
  const { plan, status } = await getOrganizationPlan(organizationId)
  const about = { planCode: plan.code, planName: plan.name }
  // Trial over and no paid plan: everything is locked until a plan is chosen
  if (status === 'expired' || status === 'canceled') {
    return { allowed: false, current: 0, max: 0, ...about, error: 'Votre essai gratuit est terminé. Choisissez un forfait pour continuer.' }
  }
  if (quotaType === 'campaigns') return plan.features.campaigns ? { allowed: true, ...about } : { allowed: false, ...about, error: 'Les diffusions sont comprises à partir du forfait Starter.' }
  if (quotaType === 'scheduled_campaigns') {
    return plan.features.scheduledCampaigns ? { allowed: true, ...about } : { allowed: false, ...about, error: 'La programmation des diffusions est comprise à partir du forfait Growth.' }
  }

  const { table, limit, what } = COUNTED[quotaType]
  let query = supabaseAdmin.from(table).select('*', { count: 'exact', head: true }).eq('organization_id', organizationId)
  if (quotaType === 'automations') query = query.eq('is_active', true)
  const { count, error } = await query
  if (error) return { allowed: false, ...about, error: 'Votre forfait n’a pas pu être vérifié. Réessayez.' }
  const current = count ?? 0
  const max = plan.limits[limit]
  return current < max ? { allowed: true, current, max, ...about } : { allowed: false, current, max, ...about, error: `Le forfait ${plan.name} comprend ${max} ${what}. Passez au forfait supérieur pour aller plus loin.` }
}

export interface SubscriptionState {
  locked: boolean
  status: 'trialing' | 'active' | 'expired' | 'canceled'
  planCode: PlanCode
  planName: string
  trialEndsAt?: string | null
  currentPeriodEnd?: string | null
  daysLeft: number | null
}

/** Whether the organization may use paid features right now (automations, sending, campaigns...). */
export async function getSubscriptionState(organizationId: string): Promise<SubscriptionState> {
  const { plan, status, trialEndsAt, currentPeriodEnd } = await getOrganizationPlan(organizationId)
  const end = status === 'trialing' ? trialEndsAt : currentPeriodEnd
  const daysLeft = end ? Math.max(0, Math.ceil((Date.parse(end) - Date.now()) / 86400000)) : null
  return {
    locked: status === 'expired' || status === 'canceled',
    status,
    planCode: plan.code,
    planName: plan.name,
    trialEndsAt,
    currentPeriodEnd,
    daysLeft,
  }
}
