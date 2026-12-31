/**
 * Plans: what each one allows. Prices are in FCFA per month.
 * What is listed in `highlights` is what the code really enforces (lib/quota).
 */

export type PlanCode = 'free' | 'starter' | 'growth' | 'business' | 'enterprise'

export interface PlanDefinition {
  code: PlanCode
  name: string
  popular?: boolean
  priceFcfa: number | 'custom'
  priceDisplay: string
  period: string
  tagline: string
  limits: { whatsappNumbers: number; users: number; activeAutomations: number }
  features: { campaigns: boolean; scheduledCampaigns: boolean }
  highlights: string[]
}

/** Only free access: a 1-month trial with the Growth features. */
export const TRIAL_DAYS = 30
export const TRIAL_PLAN_CODE: PlanCode = 'growth'
/** Plans shown in pricing grids (no free plan). */
export const PUBLIC_PLAN_CODES: PlanCode[] = ['starter', 'growth', 'business', 'enterprise']
/** In every plan */
export const INCLUDED = ['Messagerie partagée', 'Assistant qui répond aux clients', 'Votre IA connectée : Claude, ChatGPT, Le Chat', 'Modèles et formulaires WhatsApp', 'Catalogue, boutique et paiements', 'Google Sheets, Notion, Telegram']

export const PLANS_CONFIG: Record<PlanCode, PlanDefinition> = {
  // Not sellable: state of an organization whose trial ended without a paid plan
  free: {
    code: 'free',
    name: 'Essai terminé',
    priceFcfa: 0,
    priceDisplay: '0 FCFA',
    period: '',
    tagline: '',
    limits: { whatsappNumbers: 0, users: 0, activeAutomations: 0 },
    features: { campaigns: false, scheduledCampaigns: false },
    highlights: [],
  },
  starter: {
    code: 'starter',
    name: 'Starter',
    priceFcfa: 5000,
    priceDisplay: '5 000 FCFA',
    period: 'par mois',
    tagline: 'Pour vendre seul ou à deux.',
    limits: { whatsappNumbers: 1, users: 2, activeAutomations: 10 },
    features: { campaigns: true, scheduledCampaigns: false },
    highlights: ['1 numéro WhatsApp', '2 personnes', '10 automatisations actives', 'Diffusions immédiates'],
  },
  growth: {
    code: 'growth',
    name: 'Growth',
    popular: true,
    priceFcfa: 15000,
    priceDisplay: '15 000 FCFA',
    period: 'par mois',
    tagline: 'Pour une équipe qui automatise.',
    limits: { whatsappNumbers: 3, users: 5, activeAutomations: 50 },
    features: { campaigns: true, scheduledCampaigns: true },
    highlights: ['3 numéros WhatsApp', '5 personnes', '50 automatisations actives', 'Diffusions programmées et répétées'],
  },
  business: {
    code: 'business',
    name: 'Business',
    priceFcfa: 35000,
    priceDisplay: '35 000 FCFA',
    period: 'par mois',
    tagline: 'Pour plusieurs équipes.',
    limits: { whatsappNumbers: 10, users: 15, activeAutomations: 9999 },
    features: { campaigns: true, scheduledCampaigns: true },
    highlights: ['10 numéros WhatsApp', '15 personnes', 'Automatisations illimitées', 'Diffusions programmées et répétées', 'Support prioritaire'],
  },
  enterprise: {
    code: 'enterprise',
    name: 'Enterprise',
    priceFcfa: 'custom',
    priceDisplay: 'Sur devis',
    period: '',
    tagline: 'Des besoins particuliers, un accompagnement dédié.',
    limits: { whatsappNumbers: 9999, users: 9999, activeAutomations: 9999 },
    features: { campaigns: true, scheduledCampaigns: true },
    highlights: ['Limites sur mesure', 'Intégrations sur mesure', 'Accompagnement dédié'],
  },
}

/** Plan code from what the database holds: a code or a name. */
export function normalizePlanCode(raw?: string | null): PlanCode {
  const clean = raw?.trim().toLowerCase() ?? ''
  if (clean.includes('enter') || clean.includes('sur devis')) return 'enterprise'
  if (clean.includes('busi')) return 'business'
  if (clean.includes('grow') || clean.includes('pro')) return 'growth'
  if (clean.includes('start')) return 'starter'
  return 'free'
}

export const getPlanDefinition = (raw?: string | null): PlanDefinition => PLANS_CONFIG[normalizePlanCode(raw)]
