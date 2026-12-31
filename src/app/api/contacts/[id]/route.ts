import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { deleteContacts } from '@/lib/contacts'

export const dynamic = 'force-dynamic'

/** Removes one person, with their conversation if ?deleteConversations=true */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Contact introuvable' }, { status: 404 })
  try {
    const count = await deleteContacts(g.ctx.orgId, [id], new URL(request.url).searchParams.get('deleteConversations') === 'true')
    return count ? NextResponse.json({ success: true }) : NextResponse.json({ error: 'Contact introuvable' }, { status: 404 })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
