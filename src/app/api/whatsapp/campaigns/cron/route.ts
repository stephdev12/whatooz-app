import { NextResponse } from 'next/server'
import { hasValidCronSecret } from '@/lib/auth/guard'
import { runDueWork } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** External scheduler entry point (Authorization: Bearer CRON_SECRET). */
export async function GET(request: Request) {
  if (!hasValidCronSecret(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ success: true, timestamp: new Date().toISOString(), ...(await runDueWork()) })
}

export const POST = GET
