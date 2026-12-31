import { NextResponse } from 'next/server'
import { hasValidCronSecret } from '@/lib/auth/guard'
import { tick } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Called every minute by the database (migration 032) with Authorization: Bearer CRON_SECRET. */
export async function GET(request: Request) {
  if (!hasValidCronSecret(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const done = await tick(0)
  if (!done) return NextResponse.json({ error: 'Database unavailable' }, { status: 503 })
  return NextResponse.json({ success: true, timestamp: new Date().toISOString(), ...done })
}

export const POST = GET
