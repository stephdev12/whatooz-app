import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { resolveBaseUrl } from './providers'

/** After a teammate answers, the assistant stays out of the conversation for this long. */
export const HUMAN_TAKEOVER_MS = 12 * 60 * 60 * 1000

export interface AssistantSettings {
  organization_id: string
  enabled: boolean
  provider: string
  model: string | null
  base_url: string | null
  api_key_encrypted: string | null
  instructions: string
  knowledge: string
  tone: string
  active_when: 'always' | 'outside_hours'
  open_from: string
  open_to: string
  timezone: string
  can_sell: boolean
  last_error: string | null
}

export async function getAssistantSettings(organizationId: string): Promise<AssistantSettings | null> {
  const { data } = await supabaseAdmin
    .from('assistant_settings')
    .select('*')
    .eq('organization_id', organizationId)
    .maybeSingle()
  return data as AssistantSettings | null
}

/** Whatooz can offer replies without a key when the platform has its own AI account. */
export function includedProvider() {
  const { ASSISTANT_API_KEY: apiKey, ASSISTANT_BASE_URL: baseURL, ASSISTANT_MODEL: model } = process.env
  return apiKey && baseURL && model ? { apiKey, baseURL, model } : null
}

export type ModelAccess = { apiKey: string; baseURL: string; model: string }

export function resolveModelAccess(s: Pick<AssistantSettings, 'provider' | 'model' | 'base_url' | 'api_key_encrypted'>): ModelAccess | null {
  if (s.provider === 'included') return includedProvider()
  if (!s.api_key_encrypted || !s.model) return null
  const baseURL = resolveBaseUrl(s.provider, s.model, s.base_url)
  return baseURL ? { apiKey: decrypt(s.api_key_encrypted), baseURL, model: s.model } : null
}

/** Outside opening hours, on the merchant's clock (handles 20:00 → 08:00). */
export function isOutsideHours(s: Pick<AssistantSettings, 'open_from' | 'open_to' | 'timezone'>, now = new Date()) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: s.timezone, hour: '2-digit', minute: '2-digit' }).format(now)
  const open = s.open_from <= s.open_to ? clock >= s.open_from && clock < s.open_to : clock >= s.open_from || clock < s.open_to
  return !open
}
