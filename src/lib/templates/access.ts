import { NextResponse } from 'next/server'
import { requireOrgMember, type OrgRole } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'

/** Resolves the organization from the template itself, then checks the caller's role in it. */
export async function requireTemplate(request: Request, id: string, minRole?: OrgRole) {
  const { data } = /^[0-9a-f-]{36}$/i.test(id)
    ? await supabaseAdmin.from('whatsapp_templates').select('*').eq('id', id).maybeSingle()
    : { data: null }
  if (!data) return { ok: false as const, response: NextResponse.json({ error: 'Modèle introuvable' }, { status: 404 }) }
  const g = await requireOrgMember(request, { orgId: data.organization_id, minRole })
  return g.ok ? { ok: true as const, ctx: g.ctx, template: data } : g
}
