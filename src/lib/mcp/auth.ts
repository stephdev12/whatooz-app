import { createHash, randomBytes } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { OrgRole } from '@/lib/auth/guard'

/** What a connected AI may do. Chosen by the person on the consent screen. */
export const SCOPES = {
  'whatooz:read': { label: 'Consulter', detail: 'Conversations, contacts, commandes et statistiques' },
  'whatooz:write': { label: 'Créer et modifier', detail: 'Automatisations, formulaires, modèles, contacts, diffusions en brouillon' },
  'whatooz:send': { label: 'Envoyer', detail: 'Répondre aux clients, programmer et lancer des diffusions' },
} as const
export type Scope = keyof typeof SCOPES
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[]

export const parseScopes = (raw: string | string[] | null | undefined): Scope[] => {
  const asked = Array.isArray(raw) ? raw : (raw ?? '').split(/\s+/)
  const known = ALL_SCOPES.filter((s) => asked.includes(s))
  return known.length ? known : ALL_SCOPES
}

export const ACCESS_TTL_S = 60 * 60
export const CODE_TTL_S = 5 * 60

export const secret = (prefix: string) => `${prefix}_${randomBytes(32).toString('base64url')}`
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')

export interface Connection {
  id: string
  name: string
  organizationId: string
  userId: string
  role: OrgRole
  scopes: Scope[]
}

/** Checks a bearer token. The person must still be a member: leaving the team cuts the access. */
export async function authenticate(request: Request): Promise<Connection | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token || !/^wtz_(at|key)_/.test(token)) return null
  const { data: row } = await supabaseAdmin
    .from('mcp_connections')
    .select('id, name, organization_id, user_id, scopes, access_expires_at, last_used_at')
    .eq('access_hash', hash(token))
    .maybeSingle()
  if (!row || (row.access_expires_at && Date.parse(row.access_expires_at) < Date.now())) return null

  const { data: member } = await supabaseAdmin
    .from('organization_members')
    .select('role')
    .eq('organization_id', row.organization_id)
    .eq('user_id', row.user_id)
    .maybeSingle()
  if (!member) return null

  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) {
    await supabaseAdmin.from('mcp_connections').update({ last_used_at: new Date().toISOString() }).eq('id', row.id)
  }
  return {
    id: row.id,
    name: row.name,
    organizationId: row.organization_id,
    userId: row.user_id,
    role: member.role as OrgRole,
    scopes: parseScopes(row.scopes),
  }
}

/** Web apps in https, apps on the person's computer in http://localhost or with their own scheme. */
export function isAllowedRedirect(uri: string) {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (url.hash || url.username) return false
  if (url.protocol === 'https:') return true
  if (url.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) && !['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:', 'ftp:', 'ws:', 'wss:'].includes(url.protocol)
}

/** Local apps pick a free port at each start: the port is not part of the comparison. */
export function matchesRedirect(registered: string[], uri: string) {
  if (registered.includes(uri)) return true
  try {
    const asked = new URL(uri)
    if (asked.protocol !== 'http:') return false
    return registered.some((r) => {
      const known = new URL(r)
      return known.protocol === 'http:' && known.hostname === asked.hostname && known.pathname === asked.pathname && known.search === asked.search
    })
  } catch {
    return false
  }
}

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
}
export const preflight = () => new Response(null, { status: 204, headers: cors })
