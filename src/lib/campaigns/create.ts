import { supabaseAdmin } from '@/lib/supabase/admin'
import { checkQuota } from '@/lib/quota'
import { DAYS, DEFAULT_TIMEZONE, isValidTimezone } from './schedule'

export interface NewCampaign {
  organizationId: string
  name: string
  targetType?: 'all' | 'tags' | 'contacts'
  targetTags?: string[]
  targetContacts?: string[]
  payload: Record<string, any>
  scheduledAt?: string | null
  createdBy?: 'app' | 'mcp'
}

/** Creates a campaign after checking the plan, the audience and the schedule. Does not send it. */
export async function createCampaign(input: NewCampaign) {
  const { organizationId } = input
  const quota = await checkQuota(organizationId, 'campaigns')
  if (!quota.allowed) return { ok: false as const, status: 403, error: quota.error! }

  const payload = { ...input.payload }
  const recurring = payload.scheduling?.mode === 'recurring'
  if (recurring) {
    const days = (payload.scheduling.days ?? []).filter((d: string) => DAYS.includes(d))
    const times = (payload.scheduling.times ?? []).filter((t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    if (!days.length || !times.length) return { ok: false as const, status: 400, error: 'Choisissez au moins un jour et une heure.' }
    payload.scheduling = {
      ...payload.scheduling,
      days,
      times,
      timezone: isValidTimezone(payload.scheduling.timezone) ? payload.scheduling.timezone : DEFAULT_TIMEZONE,
    }
  }
  const scheduledAt = !recurring && input.scheduledAt ? new Date(input.scheduledAt) : null
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) return { ok: false as const, status: 400, error: 'Date d’envoi invalide.' }

  const scheduled = recurring || Boolean(scheduledAt)
  if (scheduled) {
    const scheduledQuota = await checkQuota(organizationId, 'scheduled_campaigns')
    if (!scheduledQuota.allowed) return { ok: false as const, status: 403, error: scheduledQuota.error! }
  }
  if (!payload.templateName && !payload.templateId) return { ok: false as const, status: 400, error: 'Choisissez un modèle de message.' }

  const targetType = input.targetContacts?.length ? 'contacts' : input.targetTags?.length ? 'tags' : input.targetType ?? 'all'
  const { data, error } = await supabaseAdmin
    .from('broadcast_campaigns')
    .insert({
      organization_id: organizationId,
      name: input.name.trim().slice(0, 120),
      target_type: targetType,
      target_tags: input.targetTags ?? [],
      target_contacts: input.targetContacts ?? [],
      message_type: 'template',
      message_payload: payload,
      scheduled_at: scheduledAt?.toISOString() ?? null,
      recurrence: recurring ? 'recurring' : 'once',
      status: scheduled ? 'scheduled' : 'draft',
      stats: { sent: 0, failed: 0 },
      created_by: input.createdBy ?? 'app',
    })
    .select()
    .single()
  if (error) return { ok: false as const, status: 500, error: 'La campagne n’a pas pu être enregistrée.' }
  return { ok: true as const, campaign: data, scheduled }
}

/** Adds the live delivery figures (sent, delivered, read, failed) to campaigns. */
export async function withLiveStats<T extends { id: string; stats?: any }>(campaigns: T[]) {
  if (!campaigns.length) return campaigns
  const { data } = await supabaseAdmin.rpc('campaign_stats', { p_ids: campaigns.map((c) => c.id) })
  const live = new Map((data ?? []).map((s: any) => [s.campaign_id, s]))
  return campaigns.map((c) => {
    const s: any = live.get(c.id)
    return s ? { ...c, stats: { sent: Number(s.sent), delivered: Number(s.delivered), read: Number(s.read), failed: Number(s.failed) } } : c
  })
}
