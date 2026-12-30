import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'

/** Cuts a connection at once. Its author can always do it, else an admin. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  let query = supabaseAdmin.from('mcp_connections').delete().eq('id', id).eq('organization_id', g.ctx.orgId)
  if (g.ctx.role !== 'OWNER' && g.ctx.role !== 'ADMIN') query = query.eq('user_id', g.ctx.user.id)
  const { data } = await query.select('id')
  if (!data?.length) return NextResponse.json({ error: 'Connexion introuvable' }, { status: 404 })
  return NextResponse.json({ success: true })
}
