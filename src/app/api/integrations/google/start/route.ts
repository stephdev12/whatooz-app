import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { googleAuthUrl, signState } from '@/lib/integrations/google'

export const dynamic = 'force-dynamic'

/** GET /api/integrations/google/start?orgId=...&returnTo=/dashboard/... — opens Google consent. */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.json({ error: 'Google OAuth non configuré (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)' }, { status: 500 })
  }
  const rt = request.nextUrl.searchParams.get('returnTo') || ''
  const returnTo = rt.startsWith('/') && !rt.startsWith('//') ? rt : '/dashboard/automations'
  return NextResponse.redirect(googleAuthUrl(signState({ orgId: g.ctx.orgId, userId: g.ctx.user.id, returnTo }), request.nextUrl.searchParams.get('for') === 'calendar'))
}
