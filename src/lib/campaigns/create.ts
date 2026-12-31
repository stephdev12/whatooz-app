import { supabaseAdmin } from '@/lib/supabase/admin'
import { checkQuota } from '@/lib/quota'
import { DAYS, DEFAULT_TIMEZONE, isValidTimezone, nextOccurrence } from './schedule'

export interface NewCampaign {
  organizationId: string
  name: string
  targetType?: 'all' | 'tags' | 'contacts'
  targetTags?: string[]
  targetContacts?: string[]
  payload: Record<string, any>
  scheduledAt?: string | null
  createdBy?: 'app' | 'mcp'
  /** Kept aside: nothing leaves until someone sends it */
  draft?: boolean
}

type Refusal = { ok: false; status: number; error: string }

/** Checks the message, the audience and the schedule, against what the plan allows. */
async function prepare(input: Omit<NewCampaign, 'createdBy'>, isNew: boolean): Promise<Refusal | { ok: true; scheduled: boolean; row: Record<string, unknown> }> {
  const { organizationId } = input
  const refuse = (error: string, status = 400): Refusal => ({ ok: false, status, error })
  if (isNew) {
    const quota = await checkQuota(organizationId, 'campaigns')
    if (!quota.allowed) return refuse(quota.error!, 403)
  }
  const payload = { ...input.payload }
  const recurring = payload.scheduling?.mode === 'recurring'
  if (recurring) {
    const days = (payload.scheduling.days ?? []).filter((d: string) => DAYS.includes(d))
    const times = (payload.scheduling.times ?? []).filter((t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    if (!days.length || !times.length) return refuse('Choisissez au moins un jour et une heure.')
    payload.scheduling = { mode: 'recurring', days, times: [...new Set(times)].sort(), timezone: isValidTimezone(payload.scheduling.timezone) ? payload.scheduling.timezone : DEFAULT_TIMEZONE }
  } else delete payload.scheduling
  const scheduledAt = !recurring && input.scheduledAt ? new Date(input.scheduledAt) : null
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) return refuse('Date d’envoi invalide.')

  const scheduled = recurring || Boolean(scheduledAt)
  if (scheduled && !input.draft) {
    const quota = await checkQuota(organizationId, 'scheduled_campaigns')
    if (!quota.allowed) return refuse(quota.error!, 403)
  }
  if (!payload.templateName && !payload.templateId) return refuse('Choisissez un modèle de message.')

  const targetType = input.targetContacts?.length ? 'contacts' : input.targetTags?.length ? 'tags' : (input.targetType ?? 'all')
  if (targetType === 'contacts' && !input.targetContacts?.length) return refuse('Choisissez au moins une personne.')
  if (targetType === 'tags' && !input.targetTags?.length) return refuse('Choisissez au moins une étiquette.')
  return {
    ok: true,
    scheduled,
    row: {
      name: input.name.trim().slice(0, 120),
      target_type: targetType,
      target_tags: input.targetTags ?? [],
      target_contacts: input.targetContacts ?? [],
      message_type: 'template',
      message_payload: payload,
      scheduled_at: scheduledAt?.toISOString() ?? null,
      recurrence: recurring ? 'recurring' : 'once',
      status: scheduled && !input.draft ? 'scheduled' : 'draft',
    },
  }
}

/** Creates a campaign after checking it. Does not send it. */
export async function createCampaign(input: NewCampaign) {
  const ready = await prepare(input, true)
  if (!ready.ok) return ready
  const { data, error } = await supabaseAdmin
    .from('broadcast_campaigns')
    .insert({ ...ready.row, organization_id: input.organizationId, stats: { sent: 0, failed: 0 }, created_by: input.createdBy ?? 'app' })
    .select()
    .single()
  if (error) return { ok: false as const, status: 500, error: 'La diffusion n’a pas pu être enregistrée.' }
  return { ok: true as const, campaign: data, scheduled: ready.scheduled }
}

/** Changes a campaign that has not left yet. */
export async function updateCampaign(id: string, input: NewCampaign) {
  const ready = await prepare(input, false)
  if (!ready.ok) return ready
  const { data } = await supabaseAdmin
    .from('broadcast_campaigns')
    .update({ ...ready.row, error_message: null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('organization_id', input.organizationId)
    // Another sender may have just taken it
    .in('status', ['draft', 'scheduled', 'paused'])
    .select()
    .maybeSingle()
  if (!data) return { ok: false as const, status: 409, error: 'Cette diffusion est déjà partie.' }
  return { ok: true as const, campaign: data, scheduled: ready.scheduled }
}

/** Adds the live delivery figures (sent, delivered, read, failed) and the next departure. */
export async function withLiveStats<T extends { id: string; stats?: any; status?: string; scheduled_at?: string | null; message_payload?: any }>(campaigns: T[]) {
  const { data } = await supabaseAdmin.rpc('campaign_stats', { p_ids: campaigns.map((c) => c.id) })
  const live = new Map((data ?? []).map((s: any) => [s.campaign_id, s]))
  return campaigns.map((c) => {
    const s: any = live.get(c.id)
    const scheduling = c.message_payload?.scheduling
    const next_at = c.status !== 'scheduled' ? null : scheduling?.mode === 'recurring' ? (nextOccurrence(scheduling)?.toISOString() ?? null) : (c.scheduled_at ?? null)
    return { ...c, next_at, ...(s && { stats: { total: c.stats?.total, sent: Number(s.sent), delivered: Number(s.delivered), read: Number(s.read), failed: Number(s.failed) } }) }
  })
}
