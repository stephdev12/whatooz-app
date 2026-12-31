import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { encrypt } from '@/lib/whatsapp/encryption'
import { getAssistantSettings, includedProvider, isOutsideHours, resolveModelAccess } from '@/lib/ai/settings'
import { isValidTimezone } from '@/lib/campaigns/schedule'

export const dynamic = 'force-dynamic'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const Settings = z
  .object({
    enabled: z.boolean(),
    provider: z.enum(['included', 'gemini', 'groq', 'openrouter', 'kie', 'custom']),
    model: z.string().max(120).nullable(),
    base_url: z.string().url().startsWith('https://', 'Adresse en https:// attendue').max(300).nullable(),
    instructions: z.string().max(8000),
    knowledge: z.string().max(40000),
    tone: z.enum(['chaleureux', 'professionnel', 'direct']),
    active_when: z.enum(['always', 'outside_hours']),
    open_from: time,
    open_to: time,
    timezone: z.string().refine(isValidTimezone),
    can_sell: z.boolean(),
    api_key: z.string().trim().min(8).max(400).nullable(),
  })
  .partial()

async function describe(organizationId: string) {
  const s = await getAssistantSettings(organizationId)
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const [{ count: replies }, { data: handoffs }] = await Promise.all([
    supabaseAdmin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .eq('sent_by', 'assistant')
      .gte('created_at', since),
    supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('organization_id', organizationId)
      .gt('assistant_paused_until', new Date().toISOString())
      .limit(1000),
  ])
  const { api_key_encrypted, organization_id: _org, ...visible } = s ?? ({} as any)
  const ready = s ? Boolean(resolveModelAccess(s)) : false
  return {
    settings: s ? { ...visible, has_key: Boolean(api_key_encrypted) } : null,
    ready,
    /** Answers new messages at this moment */
    answering: Boolean(s?.enabled && ready && (s.active_when === 'always' || isOutsideHours(s))),
    included: Boolean(includedProvider()),
    stats: { replies: replies ?? 0, handled_by_team: handoffs?.length ?? 0 },
  }
}

export async function GET(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  return NextResponse.json(await describe(g.ctx.orgId))
}

export async function PUT(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const parsed = Settings.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Réglage invalide' }, { status: 400 })

  const { api_key, ...patch } = parsed.data
  const current = await getAssistantSettings(g.ctx.orgId)
  const row: Record<string, unknown> = { ...patch, organization_id: g.ctx.orgId, updated_at: new Date().toISOString() }
  // A saved key only ever goes to the service it was typed for
  const destinationChanged =
    (patch.provider !== undefined && patch.provider !== current?.provider) ||
    (patch.base_url !== undefined && patch.base_url !== current?.base_url)
  if (api_key) row.api_key_encrypted = encrypt(api_key)
  else if (api_key === null || destinationChanged) row.api_key_encrypted = null

  const next = { ...current, ...row } as any
  if (next.enabled && !resolveModelAccess(next)) {
    if (patch.enabled) return NextResponse.json({ error: 'Choisissez un service IA et ajoutez sa clé avant d’activer.' }, { status: 400 })
    row.enabled = false
  }
  const { error } = await supabaseAdmin.from('assistant_settings').upsert(row, { onConflict: 'organization_id' })
  if (error) return NextResponse.json({ error: 'Réglages non enregistrés' }, { status: 500 })
  return NextResponse.json(await describe(g.ctx.orgId))
}
