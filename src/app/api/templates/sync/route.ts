import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { syncTemplates } from '@/lib/templates/service'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const g = await requireOrgMember(request, { orgId: body?.organization_id, minRole: 'MANAGER' })
  if (!g.ok) return g.response
  try {
    return NextResponse.json({ success: true, count: await syncTemplates(g.ctx.orgId) })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 422 })
  }
}
