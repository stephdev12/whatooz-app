import { NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { isPlatformAdmin } from '@/lib/admin'
import { hasRole, type OrgRole } from '@/lib/auth/roles'

export type { OrgRole }

export interface OrgContext {
  user: User
  orgId: string
  role: OrgRole
}

export type GuardResult = { ok: true; ctx: OrgContext } | { ok: false; response: NextResponse }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(status: number, error: string): { ok: false; response: NextResponse } {
  return { ok: false, response: NextResponse.json({ error }, { status }) }
}

/** Authenticated Supabase user from the session cookie, or null. */
export async function getSessionUser(): Promise<User | null> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  return data.user ?? null
}

/**
 * Requires a logged-in user who is a member of the requested organization
 * (header `x-organization-id`, or `orgId` passed explicitly) with at least `minRole`.
 *
 * Usage:
 *   const g = await requireOrgMember(request, { minRole: 'MANAGER' })
 *   if (!g.ok) return g.response
 *   const { orgId, user } = g.ctx
 */
export async function requireOrgMember(
  request: Request,
  opts: { minRole?: OrgRole; orgId?: string | null } = {}
): Promise<GuardResult> {
  const user = await getSessionUser()
  if (!user) return fail(401, 'Connectez-vous pour continuer.')

  const orgId =
    opts.orgId ??
    request.headers.get('x-organization-id') ??
    new URL(request.url).searchParams.get('orgId')
  if (!orgId || !UUID_RE.test(orgId)) return fail(400, 'Choisissez un espace de travail.')

  const { data: member } = await supabaseAdmin
    .from('organization_members')
    .select('role')
    .eq('organization_id', orgId)
    .eq('user_id', user.id)
    .maybeSingle()

  let role = member?.role as OrgRole | undefined
  if (!role && isPlatformAdmin(user.email) && user.email_confirmed_at) role = 'OWNER'
  if (!role) return fail(403, 'Vous ne faites pas partie de cet espace.')

  if (opts.minRole && !hasRole(role, opts.minRole)) {
    return fail(403, 'Votre rôle ne permet pas cette action.')
  }
  return { ok: true, ctx: { user, orgId, role } }
}

/** Requires the platform's own administrator, with a confirmed address. */
export async function requirePlatformAdmin(): Promise<{ ok: true; user: User } | { ok: false; response: NextResponse }> {
  const user = await getSessionUser()
  if (!user) return fail(401, 'Connectez-vous')
  return isPlatformAdmin(user.email) && user.email_confirmed_at ? { ok: true, user } : fail(403, 'Réservé à l’administration')
}

/** Constant-time check of a shared secret (cron jobs, internal calls). */
export function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const header =
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ??
    request.headers.get('x-cron-secret') ??
    ''
  if (header.length !== secret.length) return false
  let diff = 0
  for (let i = 0; i < secret.length; i++) diff |= header.charCodeAt(i) ^ secret.charCodeAt(i)
  return diff === 0
}
