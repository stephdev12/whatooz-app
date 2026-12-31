import type { IconName } from '@/components/icons/solar'
import type { Tone } from '@/components/ui/icon'
import { hasRole, type OrgRole } from '@/lib/auth/roles'

interface Kind {
  label: string
  detail: string
  icon: IconName
  tone: Tone
  minRole: OrgRole
}

/** What a phone or a computer can be told about. Each one can be switched off. */
export const KINDS = {
  message: { label: 'Messages des clients', detail: 'Chaque message reçu sur WhatsApp', icon: 'inbox', tone: 'blue', minRole: 'AGENT' },
  turn: { label: 'Conversations pour vous', detail: 'Celles que l’on vous confie', icon: 'user', tone: 'green', minRole: 'AGENT' },
  sale: { label: 'Ventes', detail: 'Commandes et paiements reçus', icon: 'orders', tone: 'teal', minRole: 'AGENT' },
  campaign: { label: 'Diffusions', detail: 'Leur départ et leur résultat', icon: 'broadcast', tone: 'rose', minRole: 'MANAGER' },
  report: { label: 'Rapports de votre IA', detail: 'Envoyés par votre IA connectée', icon: 'assistant', tone: 'violet', minRole: 'VIEWER' },
  alert: { label: 'Problèmes à régler', detail: 'Numéro coupé, message non parti', icon: 'warning', tone: 'amber', minRole: 'AGENT' },
} as const satisfies Record<string, Kind>

export type NoticeKind = keyof typeof KINDS
export const NOTICE_KINDS = Object.keys(KINDS) as NoticeKind[]

const ROLES: OrgRole[] = ['OWNER', 'ADMIN', 'MANAGER', 'AGENT', 'VIEWER']
export const rolesFor = (kind: NoticeKind) => ROLES.filter((r) => hasRole(r, KINDS[kind].minRole))
