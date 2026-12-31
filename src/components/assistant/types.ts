export interface Settings {
  enabled: boolean
  provider: string
  model: string | null
  base_url: string | null
  instructions: string
  knowledge: string
  tone: 'chaleureux' | 'professionnel' | 'direct'
  active_when: 'always' | 'outside_hours'
  open_from: string
  open_to: string
  timezone: string
  can_sell: boolean
  has_key: boolean
  last_error: string | null
}

export interface AssistantState {
  settings: Settings
  ready: boolean
  included: boolean
  stats: { replies: number; handled_by_team: number }
}

export const defaults = (): Settings => ({
  enabled: false,
  provider: 'gemini',
  model: null,
  base_url: null,
  instructions: '',
  knowledge: '',
  tone: 'chaleureux',
  active_when: 'always',
  open_from: '08:00',
  open_to: '18:00',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  can_sell: false,
  has_key: false,
  last_error: null,
})
