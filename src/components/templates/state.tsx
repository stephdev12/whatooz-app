import { Chip } from '@/components/ui/page'
import type { TemplateRow } from '@/lib/templates/types'

const REASONS: Record<string, string> = {
  ABUSIVE_CONTENT: 'Meta juge le contenu trompeur ou menaçant.',
  INCORRECT_CATEGORY: 'Ce message est une promotion : changez son usage puis renvoyez-le.',
  TAG_CONTENT_MISMATCH: 'L’usage ou la langue ne correspond pas au texte.',
  INVALID_FORMAT: 'La mise en forme ne convient pas. Vérifiez les informations insérées et les liens.',
  SCAM: 'Meta soupçonne une arnaque. Précisez qui vous êtes et ce que vous proposez.',
  PROMOTIONAL: 'Ce message est une promotion : changez son usage puis renvoyez-le.',
}
/** Why Meta said no, in plain words. */
export const reasonOf = (reason: string | null) => (reason && (REASONS[reason.toUpperCase()] ?? reason)) || 'Meta n’a pas donné de raison. Reformulez le message puis renvoyez-le.'

export const templateState = (t: Pick<TemplateRow, 'status' | 'definition_json'>) =>
  t.status === 'APPROVED'
    ? t.definition_json?.pending
      ? ({ label: 'Modifié', tone: 'amber' } as const)
      : ({ label: 'Approuvé', tone: 'green' } as const)
    : t.status === 'PENDING'
      ? ({ label: 'En examen', tone: 'blue' } as const)
      : t.status === 'REJECTED'
        ? ({ label: 'Refusé', tone: 'red' } as const)
        : t.status === 'PAUSED'
          ? ({ label: 'En pause', tone: 'amber' } as const)
          : t.status === 'DRAFT'
            ? ({ label: 'Brouillon', tone: 'gray' } as const)
            : ({ label: 'Désactivé', tone: 'red' } as const)

export const StateChip = ({ template, className }: { template: Pick<TemplateRow, 'status' | 'definition_json'>; className?: string }) => {
  const s = templateState(template)
  return <Chip tone={s.tone} className={className}>{s.label}</Chip>
}
