import { createHash } from 'crypto'
import { ACCESS_TTL_S, cors, hash, preflight, secret } from '@/lib/mcp/auth'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
export const OPTIONS = preflight

const headers = { ...cors, 'Cache-Control': 'no-store' }
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers })

const issue = (scopes: string[]) => {
  const access = secret('wtz_at')
  const refresh = secret('wtz_rt')
  return {
    row: {
      access_hash: hash(access),
      access_expires_at: new Date(Date.now() + ACCESS_TTL_S * 1000).toISOString(),
      refresh_hash: hash(refresh),
    },
    body: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(' ') },
  }
}

export async function POST(request: Request) {
  if (!(await rateLimit(`oauth-token:${clientIp(request)}`, 120, 600))) return fail('slow_down', 429)
  const form = new URLSearchParams(await request.text())
  const clientId = form.get('client_id') ?? ''

  if (form.get('grant_type') === 'authorization_code') {
    // Deleting is what consumes the code: it can only succeed once
    const { data: code } = await supabaseAdmin
      .from('mcp_codes')
      .delete()
      .eq('code_hash', hash(form.get('code') ?? ''))
      .select('*, mcp_clients(client_name)')
      .maybeSingle()
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
    if (
      !code ||
      Date.parse(code.expires_at) < Date.now() ||
      code.client_id !== clientId ||
      code.redirect_uri !== form.get('redirect_uri') ||
      code.code_challenge !== challenge
    ) {
      return fail('invalid_grant')
    }
    const tokens = issue(code.scopes)
    const { error } = await supabaseAdmin.from('mcp_connections').insert({
      ...tokens.row,
      organization_id: code.organization_id,
      user_id: code.user_id,
      kind: 'oauth',
      name: (code.mcp_clients as any)?.client_name ?? 'Application IA',
      client_id: code.client_id,
      scopes: code.scopes,
    })
    return error ? fail('server_error', 500) : Response.json(tokens.body, { headers })
  }

  if (form.get('grant_type') === 'refresh_token') {
    const presented = hash(form.get('refresh_token') ?? '')
    const { data: current } = await supabaseAdmin
      .from('mcp_connections')
      .select('id, scopes')
      .eq('refresh_hash', presented)
      .eq('client_id', clientId)
      .maybeSingle()
    if (!current) {
      // An already used refresh token came back: the pair may have leaked, the connection is closed
      await supabaseAdmin.from('mcp_connections').delete().eq('previous_refresh_hash', presented)
      return fail('invalid_grant')
    }
    const tokens = issue(current.scopes)
    const { data: rotated } = await supabaseAdmin
      .from('mcp_connections')
      .update({ ...tokens.row, previous_refresh_hash: presented })
      .eq('id', current.id)
      .eq('refresh_hash', presented)
      .select('id')
    return rotated?.length ? Response.json(tokens.body, { headers }) : fail('invalid_grant')
  }
  return fail('unsupported_grant_type')
}
