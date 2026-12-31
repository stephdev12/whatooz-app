import { NextResponse } from 'next/server'
import { requireTemplate } from '@/lib/templates/access'
import { submitTemplate } from '@/lib/templates/service'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireTemplate(request, (await params).id, 'MANAGER')
  if (!g.ok) return g.response
  try {
    return NextResponse.json(await submitTemplate(g.ctx.orgId, g.template.id))
  } catch (e: any) {
    return NextResponse.json({ error: e.message, details: e.details }, { status: 422 })
  }
}
