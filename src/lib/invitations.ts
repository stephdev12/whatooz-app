import crypto from 'crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email/resend'
import { invitationEmail } from '@/lib/email/templates/invitation'
import type { OrgRole } from '@/lib/auth/guard'

export const INVITABLE_ROLES = ['ADMIN', 'MANAGER', 'AGENT', 'VIEWER'] as const
export type InvitableRole = (typeof INVITABLE_ROLES)[number]

const EXPIRES_DAYS = 7
const RESEND_COOLDOWN_MS = 60 * 1000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex')

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

/** Who may grant which role: only an OWNER can create ADMINs. */
export function canGrantRole(actor: OrgRole, target: string): boolean {
  if (!INVITABLE_ROLES.includes(target as InvitableRole)) return false
  if (actor === 'OWNER') return true
  if (actor === 'ADMIN') return target !== 'ADMIN'
  return false
}

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

async function deliver(inv: { email: string; role: string; message?: string | null }, orgId: string, inviterId: string, token: string) {
  const [{ data: org }, { data: inviter }] = await Promise.all([
    supabaseAdmin.from('organizations').select('name').eq('id', orgId).single(),
    supabaseAdmin.from('profiles').select('full_name, email').eq('user_id', inviterId).maybeSingle(),
  ])
  const link = `${appUrl()}/invite/${token}`
  const mail = invitationEmail({
    orgName: org?.name ?? 'votre équipe',
    inviterName: inviter?.full_name || inviter?.email || 'Un membre de votre équipe',
    role: inv.role,
    link,
    message: inv.message,
    expiresInDays: EXPIRES_DAYS,
  })
  const sent = await sendEmail({ to: inv.email, ...mail, replyTo: inviter?.email ?? undefined })
  return { link, sent }
}

/**
 * Creates (or refreshes) a pending invitation and emails it.
 * Returns the link too, so the admin can share it manually if email is not configured.
 */
export async function createInvitation(p: {
  orgId: string
  actorId: string
  actorRole: OrgRole
  email: string
  role: string
  message?: string
  maxMembers?: number
}): Promise<Result<{ id: string; link: string; emailSent: boolean; emailError?: string }>> {
  const email = p.email.trim().toLowerCase()
  if (!EMAIL_RE.test(email)) return { ok: false, status: 400, error: 'Adresse e-mail invalide' }
  if (!canGrantRole(p.actorRole, p.role)) {
    return { ok: false, status: 403, error: "Vous ne pouvez pas attribuer ce rôle" }
  }
  const message = p.message?.trim().slice(0, 500) || null

  // Already a member?
  const { data: existingUser } = await supabaseAdmin
    .from('profiles')
    .select('user_id')
    .ilike('email', email)
    .maybeSingle()
  if (existingUser) {
    const { data: member } = await supabaseAdmin
      .from('organization_members')
      .select('id')
      .eq('organization_id', p.orgId)
      .eq('user_id', existingUser.user_id)
      .maybeSingle()
    if (member) return { ok: false, status: 409, error: 'Cette personne fait déjà partie de l’équipe' }
  }

  // Seats: members + pending invitations must fit in the plan
  if (typeof p.maxMembers === 'number') {
    const [{ count: members }, { count: pending }] = await Promise.all([
      supabaseAdmin.from('organization_members').select('id', { count: 'exact', head: true }).eq('organization_id', p.orgId),
      supabaseAdmin
        .from('organization_invitations')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', p.orgId)
        .eq('status', 'pending')
        .neq('email', email),
    ])
    if ((members ?? 0) + (pending ?? 0) >= p.maxMembers) {
      return { ok: false, status: 403, error: `Votre forfait est limité à ${p.maxMembers} membres (invitations en attente comprises).` }
    }
  }

  const token = crypto.randomBytes(32).toString('base64url')
  const expires_at = new Date(Date.now() + EXPIRES_DAYS * 86400000).toISOString()

  const { data: existing } = await supabaseAdmin
    .from('organization_invitations')
    .select('id, send_count, last_sent_at')
    .eq('organization_id', p.orgId)
    .eq('status', 'pending')
    .ilike('email', email)
    .maybeSingle()

  let id: string
  if (existing) {
    if (Date.now() - Date.parse(existing.last_sent_at) < RESEND_COOLDOWN_MS) {
      return { ok: false, status: 429, error: 'Invitation déjà envoyée il y a moins d’une minute' }
    }
    const { error } = await supabaseAdmin
      .from('organization_invitations')
      .update({
        role: p.role,
        message,
        token_hash: hashToken(token), // previous link stops working
        expires_at,
        last_sent_at: new Date().toISOString(),
        send_count: existing.send_count + 1,
        invited_by: p.actorId,
      })
      .eq('id', existing.id)
    if (error) return { ok: false, status: 500, error: error.message }
    id = existing.id
  } else {
    const { data, error } = await supabaseAdmin
      .from('organization_invitations')
      .insert({ organization_id: p.orgId, email, role: p.role, message, token_hash: hashToken(token), invited_by: p.actorId, expires_at })
      .select('id')
      .single()
    if (error || !data) return { ok: false, status: 500, error: error?.message ?? 'Création impossible' }
    id = data.id
  }

  const { link, sent } = await deliver({ email, role: p.role, message }, p.orgId, p.actorId, token)
  return { ok: true, data: { id, link, emailSent: sent.ok, emailError: sent.ok ? undefined : sent.error } }
}

/** Re-sends an existing pending invitation with a fresh link. */
export async function resendInvitation(orgId: string, invitationId: string, actorId: string, actorRole: OrgRole) {
  const { data: inv } = await supabaseAdmin
    .from('organization_invitations')
    .select('email, role, message, status')
    .eq('id', invitationId)
    .eq('organization_id', orgId)
    .maybeSingle()
  if (!inv || inv.status !== 'pending') return { ok: false as const, status: 404, error: 'Invitation introuvable' }
  return createInvitation({ orgId, actorId, actorRole, email: inv.email, role: inv.role, message: inv.message ?? undefined })
}

export interface InvitationPreview {
  id: string
  email: string
  role: string
  status: 'pending' | 'accepted' | 'revoked' | 'expired'
  organization: { id: string; name: string; logo_url: string | null }
  inviterName: string | null
  expiresAt: string
}

/** Public preview of an invitation from its link token. */
export async function getInvitationByToken(token: string): Promise<InvitationPreview | null> {
  if (!token || token.length < 20 || token.length > 100) return null
  const { data: inv } = await supabaseAdmin
    .from('organization_invitations')
    .select('id, email, role, status, expires_at, invited_by, organization_id, organizations(id, name, logo_url)')
    .eq('token_hash', hashToken(token))
    .maybeSingle()
  if (!inv) return null

  let status = inv.status as InvitationPreview['status']
  if (status === 'pending' && Date.parse(inv.expires_at) < Date.now()) {
    status = 'expired'
    await supabaseAdmin.from('organization_invitations').update({ status: 'expired' }).eq('id', inv.id)
  }

  const { data: inviter } = inv.invited_by
    ? await supabaseAdmin.from('profiles').select('full_name').eq('user_id', inv.invited_by).maybeSingle()
    : { data: null }

  const org: any = Array.isArray(inv.organizations) ? inv.organizations[0] : inv.organizations
  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    status,
    organization: { id: org?.id ?? inv.organization_id, name: org?.name ?? '', logo_url: org?.logo_url ?? null },
    inviterName: inviter?.full_name ?? null,
    expiresAt: inv.expires_at,
  }
}

/** Accepts an invitation for the logged-in user (email must match). */
export async function acceptInvitation(
  token: string,
  user: { id: string; email?: string | null }
): Promise<Result<{ organizationId: string }>> {
  const inv = await getInvitationByToken(token)
  if (!inv) return { ok: false, status: 404, error: 'Invitation introuvable' }
  if (inv.status === 'accepted') return { ok: false, status: 409, error: 'Cette invitation a déjà été utilisée' }
  if (inv.status !== 'pending') return { ok: false, status: 410, error: 'Cette invitation a expiré ou a été annulée' }
  if ((user.email ?? '').toLowerCase() !== inv.email.toLowerCase()) {
    return { ok: false, status: 403, error: `Cette invitation est destinée à ${inv.email}. Connectez-vous avec cette adresse.` }
  }

  // Claim first (single use), then add the membership
  const { data: claimed } = await supabaseAdmin
    .from('organization_invitations')
    .update({ status: 'accepted', accepted_by: user.id, accepted_at: new Date().toISOString() })
    .eq('id', inv.id)
    .eq('status', 'pending')
    .select('id')
  if (!claimed?.length) return { ok: false, status: 409, error: 'Cette invitation a déjà été utilisée' }

  const { error } = await supabaseAdmin
    .from('organization_members')
    .upsert(
      { organization_id: inv.organization.id, user_id: user.id, role: inv.role },
      { onConflict: 'organization_id,user_id', ignoreDuplicates: true }
    )
  if (error) {
    await supabaseAdmin.from('organization_invitations').update({ status: 'pending', accepted_by: null, accepted_at: null }).eq('id', inv.id)
    return { ok: false, status: 500, error: error.message }
  }
  return { ok: true, data: { organizationId: inv.organization.id } }
}
