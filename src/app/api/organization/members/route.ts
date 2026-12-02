import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireOrgMember, type OrgRole } from '@/lib/auth/guard'
import { getOrganizationPlan } from '@/lib/quota'
import { isPlatformAdmin } from '@/lib/admin'
import { createInvitation, canGrantRole } from '@/lib/invitations'

export const dynamic = 'force-dynamic'

/** Can `actor` modify or remove a member currently holding `target`? */
function canManage(actor: OrgRole, target: OrgRole) {
  if (target === 'OWNER') return false
  if (actor === 'OWNER') return true
  return actor === 'ADMIN' && target !== 'ADMIN'
}

async function memberRole(orgId: string, userId: string) {
  const { data } = await supabaseAdmin
    .from('organization_members')
    .select('role')
    .eq('organization_id', orgId)
    .eq('user_id', userId)
    .maybeSingle()
  return (data?.role as OrgRole | undefined) ?? null
}

/** GET — members of the organization (any member). */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response

  const supabase = await createClient()
  const { data: members, error } = await supabase
    .from('organization_members_view')
    .select('*')
    .eq('organization_id', g.ctx.orgId)
    .order('joined_at', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ members, myRole: g.ctx.role })
}

/** POST — add a member = send an invitation { email, role, message? } (OWNER/ADMIN). */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { orgId, user, role } = g.ctx
  const body = await request.json().catch(() => ({}))

  const result = await createInvitation({
    orgId,
    actorId: user.id,
    actorRole: role,
    email: String(body.email ?? ''),
    role: String(body.role ?? 'AGENT'),
    message: typeof body.message === 'string' ? body.message : undefined,
    maxMembers: isPlatformAdmin(user.email) ? undefined : (await getOrganizationPlan(orgId)).plan.limits.users,
  })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ success: true, invited: true, ...result.data })
}

/** PATCH — change a member's role { targetUserId, role } (OWNER/ADMIN, hierarchy enforced). */
export async function PATCH(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { orgId, user, role: actor } = g.ctx
  const { targetUserId, role } = await request.json().catch(() => ({}))

  if (!targetUserId || !role) return NextResponse.json({ error: 'targetUserId et role requis' }, { status: 400 })
  if (targetUserId === user.id) return NextResponse.json({ error: 'Vous ne pouvez pas modifier votre propre rôle' }, { status: 400 })

  const current = await memberRole(orgId, targetUserId)
  if (!current) return NextResponse.json({ error: 'Membre introuvable' }, { status: 404 })
  if (!canManage(actor, current) || !canGrantRole(actor, role)) {
    return NextResponse.json({ error: 'Permissions insuffisantes pour ce changement de rôle' }, { status: 403 })
  }

  const { error } = await supabaseAdmin
    .from('organization_members')
    .update({ role, updated_at: new Date().toISOString() })
    .eq('organization_id', orgId)
    .eq('user_id', targetUserId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}

/** DELETE — remove a member { targetUserId } (hierarchy enforced; the OWNER cannot be removed). */
export async function DELETE(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { orgId, user, role: actor } = g.ctx
  const { targetUserId } = await request.json().catch(() => ({}))

  if (!targetUserId) return NextResponse.json({ error: 'targetUserId requis' }, { status: 400 })
  if (targetUserId === user.id) return NextResponse.json({ error: 'Vous ne pouvez pas vous retirer vous-même' }, { status: 400 })

  const current = await memberRole(orgId, targetUserId)
  if (!current) return NextResponse.json({ error: 'Membre introuvable' }, { status: 404 })
  if (!canManage(actor, current)) return NextResponse.json({ error: 'Permissions insuffisantes' }, { status: 403 })

  const { error } = await supabaseAdmin
    .from('organization_members')
    .delete()
    .eq('organization_id', orgId)
    .eq('user_id', targetUserId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Unassign their open conversations so nothing gets stuck
  await supabaseAdmin
    .from('conversations')
    .update({ assigned_user_id: null })
    .eq('organization_id', orgId)
    .eq('assigned_user_id', targetUserId)

  return NextResponse.json({ success: true })
}
