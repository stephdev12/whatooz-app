import { formatDay, formatTime, plural } from '@/lib/format'

export interface Campaign {
  id: string
  name: string
  status: 'draft' | 'scheduled' | 'sending' | 'completed' | 'failed' | 'paused'
  scheduled_at: string | null
  next_at: string | null
  target_type: 'all' | 'tags' | 'contacts'
  target_tags: string[] | null
  target_contacts: string[] | null
  message_payload: { templateName?: string; templateLanguage?: string; templateVariablesMapping?: Record<string, any>; phoneNumberId?: string; scheduling?: Scheduling } | null
  stats: { total?: number; sent?: number; delivered?: number; read?: number; failed?: number } | null
  error_message: string | null
  run_started_at: string | null
  updated_at: string
  created_at: string
}
export interface Scheduling {
  mode: 'recurring'
  days: string[]
  times: string[]
  timezone: string
}
export interface TagOption {
  id: string
  name: string
  color: string | null
}

export const WEEK = [
  ['monday', 'lundi'], ['tuesday', 'mardi'], ['wednesday', 'mercredi'], ['thursday', 'jeudi'], ['friday', 'vendredi'], ['saturday', 'samedi'], ['sunday', 'dimanche'],
] as const

const together = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} et ${words[words.length - 1]}` : (words[0] ?? ''))
export const scheduleText = ({ days, times }: Pick<Scheduling, 'days' | 'times'>) => {
  const on = WEEK.filter(([d]) => days.includes(d)).map(([, label]) => label)
  return `${on.length === 7 ? 'Tous les jours' : `Chaque ${together(on)}`} à ${together([...times].sort())}`
}

const DAY = 86_400_000
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** "Aujourd’hui à 18:00", "Demain à 09:00", "Lundi à 09:00", "12 févr. à 09:00" */
export function whenText(iso: string | Date) {
  const date = new Date(iso)
  const n = Math.round((midnight(date) - midnight(new Date())) / DAY)
  const day = n === 0 ? 'Aujourd’hui' : n === 1 ? 'Demain' : n === -1 ? 'Hier' : n > 1 && n < 7 ? new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(date) : formatDay(date)
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} à ${formatTime(date)}`
}

export function audienceText(c: Pick<Campaign, 'target_type' | 'target_tags' | 'target_contacts'>, tags: TagOption[]) {
  if (c.target_contacts?.length) return plural(c.target_contacts.length, 'personne')
  if (c.target_type === 'tags') return together((c.target_tags ?? []).map((id) => tags.find((t) => t.id === id)?.name ?? 'étiquette supprimée')) || 'Personne'
  return 'Tout le monde'
}
export const share = (part = 0, whole = 0) => (whole ? Math.round((part / whole) * 100) : 0)
