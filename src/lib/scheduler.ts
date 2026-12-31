import { supabaseAdmin } from '@/lib/supabase/admin'
import { dispatchDueCampaigns } from '@/lib/campaigns/schedule'
import { processDueWaits } from '@/lib/automations/runtime'
import { sendDueScheduledMessages } from '@/lib/whatsapp/outbound'
import { reconcilePendingPayments } from '@/lib/payments/reconcile'
import { readWaitingEvents } from '@/lib/whatsapp/inbound/sync'
import { renewTemplates } from '@/lib/templates/service'

/** Everything that is due: automation delays, scheduled campaigns, payments without webhook. */
export async function runDueWork() {
  const all = await Promise.allSettled([
    processDueWaits(),
    reconcilePendingPayments(),
    sendDueScheduledMessages(),
    dispatchDueCampaigns(),
    readWaitingEvents(),
    renewTemplates(),
  ])
  const [workflows, payments, messages, campaigns, history] = all
  for (const r of all) if (r.status === 'rejected') console.error('[Scheduler]', r.reason)
  const value = (r: PromiseSettledResult<unknown>) => (r.status === 'fulfilled' ? r.value : { error: true })
  return { workflows: value(workflows), payments: value(payments), messages: value(messages), campaigns: value(campaigns), history: value(history) }
}

/**
 * Wakes the scheduler from normal activity (a message arrives, a dashboard is open),
 * at most once a minute for the whole platform. The database calls every minute with 0:
 * it always runs, and activity has nothing left to do.
 */
export async function tick(everySeconds = 60) {
  const { data: mine, error } = await supabaseAdmin.rpc('claim_tick', { p_name: 'main', p_every_seconds: everySeconds })
  if (error || !mine) return null
  return runDueWork()
}
