import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { getSubscriptionState } from '@/lib/quota'

export const dynamic = 'force-dynamic'

/** GET — trial / subscription state of the active organization (banner & paywall). */
export async function GET(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  return NextResponse.json(await getSubscriptionState(g.ctx.orgId))
}
