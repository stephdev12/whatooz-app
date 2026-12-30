import { supabaseAdmin } from '@/lib/supabase/admin'
import { executeCampaign, type DispatchResult } from './send'

export const DEFAULT_TIMEZONE = 'Africa/Douala'
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
/** A slot missed by more than this is skipped: nobody wants the 9 am offer at night. */
const MAX_DELAY_MIN = 180

export interface Scheduling {
  mode?: string
  days?: string[]
  times?: string[]
  timezone?: string
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false
  try {
    new Intl.DateTimeFormat('fr', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function localClock(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  )
  return { day: parts.weekday.toLowerCase(), minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** Is a recurring slot due now, on the merchant's clock, and not sent yet? */
export function isSlotDue(scheduling: Scheduling, lastRun: string | null, now = new Date()) {
  const timeZone = isValidTimezone(scheduling.timezone) ? scheduling.timezone : DEFAULT_TIMEZONE
  const clock = localClock(now, timeZone)
  if (!scheduling.days?.includes(clock.day)) return false
  return (scheduling.times?.length ? scheduling.times : ['09:00']).some((time) => {
    const [h, m] = time.split(':').map(Number)
    const late = clock.minutes - (h * 60 + (m || 0))
    if (late < 0 || late > MAX_DELAY_MIN) return false
    const slotAt = now.getTime() - late * 60_000
    return !lastRun || Date.parse(lastRun) < slotAt - 60_000
  })
}

/** Next occurrences of a recurring schedule, for display. */
export function nextOccurrence(scheduling: Scheduling, from = new Date()): Date | null {
  const timeZone = isValidTimezone(scheduling.timezone) ? scheduling.timezone : DEFAULT_TIMEZONE
  const times = scheduling.times?.length ? scheduling.times : ['09:00']
  const start = Math.ceil(from.getTime() / 60_000) * 60_000
  let best: number | null = null
  for (let d = 0; d <= 7; d++) {
    const probe = new Date(start + d * 86_400_000)
    const clock = localClock(probe, timeZone)
    for (const time of times) {
      const [h, m] = time.split(':').map(Number)
      const at = probe.getTime() + (h * 60 + (m || 0) - clock.minutes) * 60_000
      if (at >= start && scheduling.days?.includes(clock.day) && (best === null || at < best)) best = at
    }
    if (best !== null) return new Date(best)
  }
  return null
}

export { DAYS }

/** Sends what is due: scheduled campaigns, recurring slots, and interrupted runs. */
export async function dispatchDueCampaigns() {
  const now = new Date()
  const { data: scheduled } = await supabaseAdmin
    .from('broadcast_campaigns')
    .select('id, name, scheduled_at, run_started_at, message_payload')
    .eq('status', 'scheduled')
    .limit(500)
  const { data: stalled } = await supabaseAdmin
    .from('broadcast_campaigns')
    .select('id, name')
    .eq('status', 'sending')
    .lt('updated_at', new Date(now.getTime() - 3 * 60_000).toISOString())
    .limit(20)

  const due = (scheduled ?? []).filter((c) => {
    const scheduling = c.message_payload?.scheduling as Scheduling | undefined
    if (scheduling?.mode === 'recurring') return isSlotDue(scheduling, c.run_started_at, now)
    return Boolean(c.scheduled_at) && Date.parse(c.scheduled_at) <= now.getTime()
  })

  const results: DispatchResult[] = []
  const run = async (c: { id: string; name: string }, resume: boolean) => {
    try {
      results.push(await executeCampaign(c.id, { resume }))
    } catch (e: any) {
      console.error(`[Campaign] ${c.id}`, e)
      results.push({ campaignId: c.id, name: c.name, status: 'failed', sentCount: 0, failedCount: 0, error: e.message })
    }
  }
  for (const c of stalled ?? []) await run(c, true)
  for (const c of due) await run(c, false)
  return { checked: (scheduled?.length ?? 0) + (stalled?.length ?? 0), dispatched: results.length, results }
}
