import { supabaseAdmin } from '@/lib/supabase/admin'
import { DEFAULT_TIMEZONE } from '@/lib/campaigns/schedule'

export interface DayActivity {
  day: string
  received: number
  sent: number
  by_assistant: number
  new_contacts: number
  revenue: number
}

const count = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0
const head = { count: 'exact' as const, head: true }

/** Figures of the last `days` days, compared with the period just before. All read from real rows. */
export async function getActivity(organizationId: string, days: number, timezone = DEFAULT_TIMEZONE) {
  const { data, error } = await supabaseAdmin.rpc('activity_by_day', { p_org: organizationId, p_days: days * 2, p_timezone: timezone })
  if (error) throw error
  const rows: DayActivity[] = (data ?? []).map((r: any) => ({
    day: r.day,
    received: Number(r.received),
    sent: Number(r.sent),
    by_assistant: Number(r.by_assistant),
    new_contacts: Number(r.new_contacts),
    revenue: Number(r.revenue),
  }))
  const sum = (list: DayActivity[]) =>
    list.reduce(
      (t, r) => ({
        received: t.received + r.received,
        sent: t.sent + r.sent,
        by_assistant: t.by_assistant + r.by_assistant,
        new_contacts: t.new_contacts + r.new_contacts,
        revenue: t.revenue + r.revenue,
      }),
      { received: 0, sent: 0, by_assistant: 0, new_contacts: 0, revenue: 0 }
    )
  const current = rows.slice(-days)
  return { days: current, totals: sum(current), previous: sum(rows.slice(0, -days)) }
}

/** What needs attention now. */
export async function getSituation(organizationId: string) {
  const conversations = () => supabaseAdmin.from('conversations').select('id', head).eq('organization_id', organizationId)
  const [open, unread, contacts, automations, scheduled, toPay] = await Promise.all([
    count(conversations().eq('status', 'open')),
    count(conversations().gt('unread_count', 0)),
    count(supabaseAdmin.from('contacts').select('id', head).eq('organization_id', organizationId)),
    count(supabaseAdmin.from('automations').select('id', head).eq('organization_id', organizationId).eq('is_active', true)),
    count(supabaseAdmin.from('broadcast_campaigns').select('id', head).eq('organization_id', organizationId).eq('status', 'scheduled')),
    count(supabaseAdmin.from('orders').select('id', head).eq('organization_id', organizationId).eq('payment_status', 'PENDING')),
  ])
  return { open, unread, contacts, automations, scheduled, toPay }
}
