import { randomUUID } from 'crypto'
import { cors, isAllowedRedirect, preflight } from '@/lib/mcp/auth'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
export const OPTIONS = preflight

const fail = (status: number, error: string, error_description: string) =>
  Response.json({ error, error_description }, { status, headers: cors })

/** Dynamic registration (RFC 7591): an AI app introduces itself before asking for consent. */
export async function POST(request: Request) {
  if (!(await rateLimit(`oauth-register:${clientIp(request)}`, 30, 3600))) return fail(429, 'slow_down', 'Too many registrations')
  const body = await request.json().catch(() => null)
  const uris: unknown = body?.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === 'string' && u.length < 500 && isAllowedRedirect(u))) {
    return fail(400, 'invalid_redirect_uri', 'redirect_uris must be https, a local address or an app scheme')
  }
  const name = String(body.client_name || 'Application IA').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 60)
  const client_id = randomUUID()
  const { error } = await supabaseAdmin.from('mcp_clients').insert({ client_id, client_name: name, redirect_uris: uris })
  if (error) return fail(500, 'server_error', 'Registration unavailable')
  return Response.json(
    {
      client_id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    { status: 201, headers: cors }
  )
}
