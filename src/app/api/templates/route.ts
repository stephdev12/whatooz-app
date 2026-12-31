import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { saveTemplateDraft } from '@/lib/templates/service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const g = await requireOrgMember(request, { orgId: new URL(request.url).searchParams.get('organizationId') })
  if (!g.ok) return g.response
  const { data, error } = await supabaseAdmin
    .from('whatsapp_templates')
    .select('*')
    .eq('organization_id', g.ctx.orgId)
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: 'Modèles indisponibles' }, { status: 500 })
  return NextResponse.json(data)
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const g = await requireOrgMember(request, { orgId: body?.organization_id, minRole: 'MANAGER' })
  if (!g.ok) return g.response
  if (!body.name || !body.language || !body.category) return NextResponse.json({ error: 'Nom, langue et catégorie requis' }, { status: 400 })
  try {
    return NextResponse.json(await saveTemplateDraft(g.ctx.orgId, body))
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 422 })
  }
}
