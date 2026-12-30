import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { ALL_SCOPES, CODE_TTL_S, hash, matchesRedirect, secret } from '@/lib/mcp/auth'
import { siteUrl } from '@/lib/site'
import { supabaseAdmin } from '@/lib/supabase/admin'

/** The consent screen's answer. Same-site only: another page cannot approve for the person. */
export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (origin && origin !== siteUrl(request) && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: 'Origine refusée' }, { status: 403 })
  }
  const body = await request.json().catch(() => null)
  const { client_id, redirect_uri, code_challenge, state, organization_id } = body ?? {}
  const { data: client } = await supabaseAdmin.from('mcp_clients').select('redirect_uris').eq('client_id', String(client_id)).maybeSingle()
  if (!client || !matchesRedirect(client.redirect_uris, redirect_uri)) {
    return NextResponse.json({ error: 'Application inconnue' }, { status: 400 })
  }
  const back = new URL(redirect_uri)
  if (typeof state === 'string') back.searchParams.set('state', state)

  if (!body.approve) {
    back.searchParams.set('error', 'access_denied')
    return NextResponse.json({ redirect: back.toString() })
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(code_challenge ?? '')) return NextResponse.json({ error: 'Demande incomplète' }, { status: 400 })
  const g = await requireOrgMember(request, { orgId: organization_id, minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const scopes = ALL_SCOPES.filter((s) => Array.isArray(body.scopes) && body.scopes.includes(s))
  if (!scopes.length) return NextResponse.json({ error: 'Choisissez au moins une autorisation' }, { status: 400 })

  const code = secret('wtz_code')
  const { error } = await supabaseAdmin.from('mcp_codes').insert({
    code_hash: hash(code),
    client_id,
    redirect_uri,
    code_challenge,
    organization_id: g.ctx.orgId,
    user_id: g.ctx.user.id,
    scopes,
    expires_at: new Date(Date.now() + CODE_TTL_S * 1000).toISOString(),
  })
  if (error) return NextResponse.json({ error: 'Connexion impossible, réessayez' }, { status: 500 })
  back.searchParams.set('code', code)
  return NextResponse.json({ redirect: back.toString() })
}
