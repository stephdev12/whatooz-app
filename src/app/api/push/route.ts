import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionUser, requireOrgMember } from '@/lib/auth/guard'
import { NOTICE_KINDS, type NoticeKind } from '@/lib/push/kinds'
import { isPushService, pushKeys } from '@/lib/push/send'
import { rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
const MAX_DEVICES = 10
const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status })

/** GET — the key browsers subscribe with, my devices, and what I muted in this workspace. */
export async function GET(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const [{ data: devices }, { data: member }] = await Promise.all([
    supabaseAdmin.from('push_devices').select('id, name, endpoint, seen_at').eq('user_id', g.ctx.user.id).order('seen_at', { ascending: false }),
    supabaseAdmin.from('organization_members').select('muted_notices').eq('organization_id', g.ctx.orgId).eq('user_id', g.ctx.user.id).maybeSingle(),
  ])
  return NextResponse.json({ publicKey: pushKeys()?.publicKey ?? null, devices: devices ?? [], muted: member?.muted_notices ?? [] })
}

const Subscription = z.object({
  endpoint: z.string().max(1000).refine(isPushService),
  keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(16).max(40) }),
  name: z.string().trim().min(1).max(60).default('Navigateur'),
})

/** POST — this device receives my notifications from now on, and nobody else's. */
export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return refuse('Connectez-vous pour continuer.', 401)
  const parsed = Subscription.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return refuse('Ce navigateur n’est pas pris en charge.')
  if (!(await rateLimit(`push:${user.id}`, 60, 3600))) return refuse('Trop d’essais. Patientez un moment.', 429)
  const { endpoint, keys, name } = parsed.data
  const { error } = await supabaseAdmin
    .from('push_devices')
    .upsert({ user_id: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, name, seen_at: new Date().toISOString() }, { onConflict: 'endpoint' })
  if (error) return refuse('Notifications non activées. Réessayez.', 500)

  const { data: old } = await supabaseAdmin.from('push_devices').select('id').eq('user_id', user.id).order('seen_at', { ascending: false }).range(MAX_DEVICES, MAX_DEVICES + 50)
  if (old?.length) await supabaseAdmin.from('push_devices').delete().in('id', old.map((d) => d.id))
  return NextResponse.json({ ok: true })
}

const Choice = z.object({ kind: z.enum(NOTICE_KINDS as [NoticeKind, ...NoticeKind[]]), on: z.boolean() })

/** PATCH — hear about this in this workspace, or not. */
export async function PATCH(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const parsed = Choice.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return refuse('Demande invalide')
  const mine = () => ({ organization_id: g.ctx.orgId, user_id: g.ctx.user.id })
  const { data: member } = await supabaseAdmin.from('organization_members').select('muted_notices').match(mine()).maybeSingle()
  if (!member) return refuse('Vous ne faites pas partie de cet espace.', 403)
  const others = (member.muted_notices as string[]).filter((k) => k !== parsed.data.kind)
  const muted = parsed.data.on ? others : [...others, parsed.data.kind]
  const { error } = await supabaseAdmin.from('organization_members').update({ muted_notices: muted }).match(mine())
  return error ? refuse('Non enregistré. Réessayez.', 500) : NextResponse.json({ muted })
}

const Forget = z.union([z.object({ endpoint: z.string().max(1000) }), z.object({ id: z.string().uuid() }), z.object({ all: z.literal(true) })])

/** DELETE — one of my devices, or all of them, stops receiving anything. */
export async function DELETE(request: Request) {
  const user = await getSessionUser()
  if (!user) return refuse('Connectez-vous pour continuer.', 401)
  const parsed = Forget.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return refuse('Demande invalide')
  const query = supabaseAdmin.from('push_devices').delete().eq('user_id', user.id)
  const { error } = await ('all' in parsed.data ? query : query.match(parsed.data))
  return error ? refuse('Non enregistré. Réessayez.', 500) : NextResponse.json({ ok: true })
}
