import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { ALL_SCOPES, hash, secret } from '@/lib/mcp/auth'
import { siteUrl } from '@/lib/site'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/** GET — connected AI apps and what they did lately. */
export async function GET(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const [{ data: connections }, { data: calls }] = await Promise.all([
    supabaseAdmin
      .from('mcp_connections')
      .select('id, kind, name, scopes, last_used_at, created_at, user_id')
      .eq('organization_id', g.ctx.orgId)
      .order('created_at', { ascending: false }),
    supabaseAdmin
      .from('mcp_calls')
      .select('id, connection_name, tool, ok, detail, created_at')
      .eq('organization_id', g.ctx.orgId)
      .order('created_at', { ascending: false })
      .limit(30),
  ])
  return NextResponse.json({ url: `${siteUrl(request)}/api/mcp`, connections: connections ?? [], calls: calls ?? [] })
}

/** POST — creates an access key for tools that do not open a sign-in page. Shown once. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => null)
  const name = String(body?.name ?? '').trim().slice(0, 60)
  const scopes = ALL_SCOPES.filter((s) => body?.scopes?.includes?.(s))
  if (!name || !scopes.length) return NextResponse.json({ error: 'Donnez un nom et au moins une autorisation' }, { status: 400 })
  const key = secret('wtz_key')
  const { data, error } = await supabaseAdmin
    .from('mcp_connections')
    .insert({ organization_id: g.ctx.orgId, user_id: g.ctx.user.id, kind: 'key', name, scopes, access_hash: hash(key) })
    .select('id, kind, name, scopes, last_used_at, created_at, user_id')
    .single()
  if (error) return NextResponse.json({ error: 'Clé non créée' }, { status: 500 })
  return NextResponse.json({ key, connection: data })
}
