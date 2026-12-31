import { after, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/guard'
import { tick } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Called by an open dashboard: wakes the scheduler, answers right away. */
export async function POST() {
  if (!(await getSessionUser())) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  after(() => tick().catch((e) => console.error('[Tick]', e)))
  return new NextResponse(null, { status: 204 })
}
