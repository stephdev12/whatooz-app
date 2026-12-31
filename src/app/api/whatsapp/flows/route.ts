import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { createFlow, deleteFlow, getFlow, listFlows, updateFlow } from '@/lib/whatsapp/flows/service'

export const dynamic = 'force-dynamic'

const failure = (e: any, status = 422) => NextResponse.json({ error: e?.message || 'Une erreur est survenue' }, { status })

/** GET — all, or with ?id= one form and its answers */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const id = request.nextUrl.searchParams.get('id')
  if (id) {
    const flow = await getFlow(g.ctx.orgId, id)
    if (!flow) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
    const { data } = await supabaseAdmin
      .from('flow_responses')
      .select('id, contact_phone, contact_name, response_data, created_at')
      .eq('organization_id', g.ctx.orgId)
      .eq('flow_id', flow.id)
      .order('created_at', { ascending: false })
      .limit(1000)
    return NextResponse.json({ flow, responses: data ?? [] })
  }
  try {
    const [{ flows, connected }, { data: responses }] = await Promise.all([
      listFlows(g.ctx.orgId),
      supabaseAdmin
        .from('flow_responses')
        .select('id, flow_id')
        .eq('organization_id', g.ctx.orgId)
        .limit(10000),
    ])
    const count: Record<string, number> = {}
    for (const r of responses ?? []) if (r.flow_id) count[r.flow_id] = (count[r.flow_id] ?? 0) + 1
    return NextResponse.json({ flows: flows.map((f) => ({ ...f, responses_count: count[f.id] ?? 0 })), metaConnected: connected })
  } catch (e) {
    return failure(e, 500)
  }
}

export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => null)
  if (!body?.name?.trim() || !body.flowJson) {
    return NextResponse.json({ error: 'Donnez un nom et au moins un écran.' }, { status: 400 })
  }
  try {
    return NextResponse.json({ success: true, ...(await createFlow(g.ctx.orgId, body)) })
  } catch (e) {
    return failure(e)
  }
}

export async function PATCH(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => null)
  if (!body?.flowId) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 400 })
  try {
    const result = await updateFlow(g.ctx.orgId, body.flowId, body)
    if (!result) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
    return NextResponse.json({ success: true, ...result })
  } catch (e) {
    return failure(e)
  }
}

export async function DELETE(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => null)
  const id = body?.flowId || body?.metaFlowId
  if (!id || !(await deleteFlow(g.ctx.orgId, id))) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
  return NextResponse.json({ success: true })
}
