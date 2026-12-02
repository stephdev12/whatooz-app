import { NextResponse } from 'next/server'
import { checkAndDispatchDueCampaigns } from '@/lib/whatsapp/campaign-dispatcher'
import { reconcilePendingPayments } from '@/lib/payments/reconcile'
import { processDueWaits } from '@/lib/automations/runtime'
import { hasValidCronSecret, getSessionUser } from '@/lib/auth/guard'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  // Scheduler (CRON_SECRET) or a logged-in user opening the campaigns page
  if (!hasValidCronSecret(request) && !(await getSessionUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const summary = await checkAndDispatchDueCampaigns()
    // Safety net for lost SasPay webhooks (only from the scheduler, not page visits)
    const fromScheduler = hasValidCronSecret(request)
    const payments = fromScheduler ? await reconcilePendingPayments() : undefined
    // Durable workflows: finished delays + reply/Flow timeouts
    const workflows = fromScheduler ? await processDueWaits() : undefined
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...summary,
      payments,
      workflows,
    })
  } catch (err: any) {
    console.error('[Campaign Cron Error]:', err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function POST(request: Request) {
  return GET(request)
}
