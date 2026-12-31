import type { IconName } from '@/components/icons/solar'
import type { Tone } from '@/components/ui/icon'

export interface Section {
  label: string
  short?: string
  href: string
  icon: IconName
  tone: Tone
  /** Pages of the section, reached by the tabs under the title */
  tabs?: { value: string; label: string; href: string }[]
}

export const SECTIONS = {
  home: { label: 'Accueil', href: '/dashboard', icon: 'home', tone: 'orange' },
  inbox: { label: 'Messages', href: '/dashboard/inbox', icon: 'inbox', tone: 'blue' },
  contacts: { label: 'Contacts', href: '/dashboard/contacts', icon: 'contacts', tone: 'green' },
  campaigns: {
    label: 'Diffusions',
    href: '/dashboard/campaigns',
    icon: 'broadcast',
    tone: 'rose',
    tabs: [
      { value: 'campaigns', label: 'Diffusions', href: '/dashboard/campaigns' },
      { value: 'templates', label: 'Modèles', href: '/dashboard/templates' },
    ],
  },
  automations: {
    label: 'Automatisations',
    short: 'Auto',
    href: '/dashboard/automations',
    icon: 'automation',
    tone: 'amber',
    tabs: [
      { value: 'automations', label: 'Automatisations', href: '/dashboard/automations' },
      { value: 'flows', label: 'Formulaires', href: '/dashboard/flows' },
    ],
  },
  sales: {
    label: 'Ventes',
    href: '/dashboard/orders',
    icon: 'orders',
    tone: 'teal',
    tabs: [
      { value: 'orders', label: 'Commandes', href: '/dashboard/orders' },
      { value: 'products', label: 'Catalogue', href: '/dashboard/products' },
      { value: 'wallet', label: 'Solde', href: '/dashboard/wallet' },
    ],
  },
  assistant: {
    label: 'Assistant',
    href: '/dashboard/assistant',
    icon: 'assistant',
    tone: 'violet',
    tabs: [
      { value: 'assistant', label: 'Réponses', href: '/dashboard/assistant' },
      { value: 'connections', label: 'Mon IA', href: '/dashboard/assistant/connections' },
      { value: 'reports', label: 'Rapports', href: '/dashboard/assistant/reports' },
    ],
  },
  team: { label: 'Équipe', href: '/dashboard/team', icon: 'team', tone: 'sky' },
  settings: { label: 'Réglages', href: '/dashboard/settings', icon: 'settings', tone: 'gray' },
} as const satisfies Record<string, Section>

export const NAV: Section[] = Object.values(SECTIONS)
export const MOBILE_NAV: Section[] = [SECTIONS.home, SECTIONS.inbox, SECTIONS.automations, SECTIONS.sales]

export function isInSection(section: Section, pathname: string) {
  if (section.href === '/dashboard') return pathname === '/dashboard'
  const roots: string[] = section.tabs?.map((t) => t.href) ?? [section.href]
  return roots.some((r) => pathname === r || pathname.startsWith(`${r}/`))
}
