import { NextResponse } from 'next/server'
import { requireTemplate } from '@/lib/templates/access'
import { removeTemplate, saveTemplateDraft } from '@/lib/templates/service'

type Props = { params: Promise<{ id: string }> }

export async function GET(request: Request, { params }: Props) {
  const g = await requireTemplate(request, (await params).id)
  return g.ok ? NextResponse.json(g.template) : g.response
}

export async function PATCH(request: Request, { params }: Props) {
  const g = await requireTemplate(request, (await params).id, 'MANAGER')
  if (!g.ok) return g.response
  try {
    return NextResponse.json(await saveTemplateDraft(g.ctx.orgId, await request.json(), g.template.id))
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 422 })
  }
}

/** Deletes the template here and at Meta. */
export async function DELETE(request: Request, { params }: Props) {
  const g = await requireTemplate(request, (await params).id, 'MANAGER')
  if (!g.ok) return g.response
  try {
    await removeTemplate(g.ctx.orgId, g.template.id)
    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 422 })
  }
}
