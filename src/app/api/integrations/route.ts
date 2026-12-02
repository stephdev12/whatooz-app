import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireOrgMember } from '@/lib/auth/guard'

export const dynamic = 'force-dynamic'

/** GET — connected accounts of the organization (no tokens). */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const { data, error } = await supabaseAdmin
    .from('integration_connections')
    .select('id, provider, account_email, status, created_at')
    .eq('organization_id', g.ctx.orgId)
    .order('created_at', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ connections: data ?? [] })
}

/** DELETE — disconnect an account { id } (MANAGER+). */
export async function DELETE(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const { id } = await request.json().catch(() => ({}))
  const { error } = await supabaseAdmin
    .from('integration_connections')
    .delete()
    .eq('id', id)
    .eq('organization_id', g.ctx.orgId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
