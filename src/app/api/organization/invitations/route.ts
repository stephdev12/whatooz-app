import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getOrganizationPlan } from '@/lib/quota'
import { isPlatformAdmin } from '@/lib/admin'
import { createInvitation, resendInvitation } from '@/lib/invitations'

export const dynamic = 'force-dynamic'

/** GET — pending invitations of the organization (OWNER/ADMIN). */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response

  const { data, error } = await supabaseAdmin
    .from('organization_invitations')
    .select('id, email, role, status, expires_at, last_sent_at, send_count, created_at, invited_by')
    .eq('organization_id', g.ctx.orgId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const now = Date.now()
  return NextResponse.json({
    invitations: (data ?? []).map((i) => ({ ...i, expired: Date.parse(i.expires_at) < now })),
  })
}

/**
 * POST — invite by email: { email, role, message? }
 *        or resend:       { resendId }
 */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { orgId, user, role: actorRole } = g.ctx

  const body = await request.json().catch(() => ({}))

  const result = body.resendId
    ? await resendInvitation(orgId, String(body.resendId), user.id, actorRole)
    : await createInvitation({
        orgId,
        actorId: user.id,
        actorRole,
        email: String(body.email ?? ''),
        role: String(body.role ?? 'AGENT'),
        message: typeof body.message === 'string' ? body.message : undefined,
        maxMembers: isPlatformAdmin(user.email) ? undefined : (await getOrganizationPlan(orgId)).plan.limits.users,
      })

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ success: true, ...result.data })
}

/** DELETE — revoke a pending invitation: { id } */
export async function DELETE(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { id } = await request.json().catch(() => ({}))
  if (!id) return NextResponse.json({ error: 'id requis' }, { status: 400 })

  const { error } = await supabaseAdmin
    .from('organization_invitations')
    .update({ status: 'revoked' })
    .eq('id', id)
    .eq('organization_id', g.ctx.orgId)
    .eq('status', 'pending')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
