import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { previewFlow } from '@/lib/whatsapp/flows/service'

/** Sends the draft to Meta and gives its page to try it. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  try {
    const url = await previewFlow(g.ctx.orgId, (await params).id)
    return url ? NextResponse.json({ url }) : NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Aperçu indisponible' }, { status: 422 })
  }
}
