import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireOrgMember } from '@/lib/auth/guard'

export const dynamic = 'force-dynamic'

/** GET /api/automations/runs?automationId=... — latest executions with their waits. */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const automationId = request.nextUrl.searchParams.get('automationId')
  if (!automationId) return NextResponse.json({ error: 'automationId requis' }, { status: 400 })

  const { data: runs, error } = await supabaseAdmin
    .from('workflow_runs')
    .select('id, status, trigger_type, contact_phone, is_test, logs, error, started_at, finished_at')
    .eq('organization_id', g.ctx.orgId)
    .eq('automation_id', automationId)
    .order('started_at', { ascending: false })
    .limit(50)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const ids = (runs ?? []).filter((r) => r.status === 'waiting').map((r) => r.id)
  const { data: waits } = ids.length
    ? await supabaseAdmin
        .from('workflow_waits')
        .select('run_id, node_id, kind, resume_at')
        .in('run_id', ids)
        .eq('status', 'waiting')
    : { data: [] as any[] }

  return NextResponse.json({
    runs: (runs ?? []).map((r) => ({ ...r, waits: (waits ?? []).filter((w) => w.run_id === r.id) })),
  })
}

/** DELETE { runId } — cancel a waiting execution (MANAGER+). */
export async function DELETE(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const { runId } = await request.json().catch(() => ({}))
  if (!runId) return NextResponse.json({ error: 'runId requis' }, { status: 400 })
  await supabaseAdmin.from('workflow_waits').update({ status: 'cancelled' }).eq('run_id', runId).eq('organization_id', g.ctx.orgId).eq('status', 'waiting')
  await supabaseAdmin.from('workflow_runs').update({ status: 'cancelled', finished_at: new Date().toISOString() }).eq('id', runId).eq('organization_id', g.ctx.orgId)
  return NextResponse.json({ success: true })
}
