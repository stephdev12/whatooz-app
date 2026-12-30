import crypto from 'crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'

/**
 * Google OAuth ("Connecter Google") + Google Sheets API v4.
 * Scope `spreadsheets` only (no Drive scope): users paste the sheet URL,
 * tabs and header row are then loaded automatically.
 */
export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/spreadsheets',
]

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}
export const googleRedirectUri = () => `${appUrl()}/api/integrations/google/callback`

// ---- signed OAuth state (CSRF protection) ----------------------------------
const stateKey = () => process.env.ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || 'dev'

export function signState(payload: { orgId: string; userId: string; returnTo?: string }) {
  const body = Buffer.from(JSON.stringify({ ...payload, n: crypto.randomBytes(8).toString('hex'), t: Date.now() })).toString('base64url')
  const sig = crypto.createHmac('sha256', stateKey()).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyState(state: string): { orgId: string; userId: string; returnTo?: string } | null {
  const [body, sig] = (state || '').split('.')
  if (!body || !sig) return null
  const expected = crypto.createHmac('sha256', stateKey()).update(body).digest('base64url')
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
  const data = JSON.parse(Buffer.from(body, 'base64url').toString())
  if (Date.now() - data.t > 15 * 60 * 1000) return null // 15 min to complete the consent screen
  return data
}

export function googleAuthUrl(state: string, calendar = false) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: [...GOOGLE_SCOPES, ...(calendar ? ['https://www.googleapis.com/auth/calendar.events'] : [])].join(' '),
    access_type: 'offline',
    prompt: 'consent', // always returns a refresh_token
    include_granted_scopes: 'true',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}

export async function exchangeCode(code: string) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirect_uri: googleRedirectUri(),
      grant_type: 'authorization_code',
    }),
  })
  const data: any = await res.json()
  if (!res.ok) throw new Error(data.error_description || data.error || 'Échange OAuth Google impossible')
  return data as { access_token: string; refresh_token?: string; expires_in: number; scope: string; id_token?: string }
}

export async function fetchGoogleEmail(accessToken: string) {
  const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  const data: any = await res.json().catch(() => ({}))
  return (data.email as string) || null
}

// ---- token management -------------------------------------------------------
/** Returns a valid access token for a connection of the organization (refreshing it if needed). */
export async function getGoogleAccessToken(connectionId: string, organizationId: string): Promise<string> {
  const { data: conn } = await supabaseAdmin
    .from('integration_connections')
    .select('id, access_token_encrypted, refresh_token_encrypted, expires_at, status')
    .eq('id', connectionId)
    .eq('organization_id', organizationId)
    .eq('provider', 'google')
    .maybeSingle()
  if (!conn) throw new Error('Connexion Google introuvable. Reconnectez votre compte Google.')

  if (conn.access_token_encrypted && conn.expires_at && Date.parse(conn.expires_at) - Date.now() > 60_000) {
    return decrypt(conn.access_token_encrypted)
  }
  if (!conn.refresh_token_encrypted) throw new Error('Connexion Google expirée. Reconnectez votre compte Google.')

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      refresh_token: decrypt(conn.refresh_token_encrypted),
      grant_type: 'refresh_token',
    }),
  })
  const data: any = await res.json()
  if (!res.ok) {
    await supabaseAdmin.from('integration_connections').update({ status: 'error' }).eq('id', conn.id)
    throw new Error('Accès Google révoqué ou expiré. Reconnectez votre compte Google.')
  }
  await supabaseAdmin
    .from('integration_connections')
    .update({
      access_token_encrypted: encrypt(data.access_token),
      expires_at: new Date(Date.now() + data.expires_in * 1000).toISOString(),
      status: 'active',
      updated_at: new Date().toISOString(),
    })
    .eq('id', conn.id)
  return data.access_token
}

// ---- Sheets API -------------------------------------------------------------
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'

/** Accepts a full Google Sheets URL or a raw spreadsheet id. */
export function parseSpreadsheetId(input: string): string | null {
  const s = (input || '').trim()
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,})/)
  if (m) return m[1]
  return /^[a-zA-Z0-9-_]{20,}$/.test(s) ? s : null
}

async function gfetch(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  })
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = data?.error?.message || res.statusText
    if (res.status === 404) throw new Error('Feuille Google introuvable (vérifiez le lien)')
    if (res.status === 403) throw new Error('Accès refusé à cette feuille : le compte Google connecté doit pouvoir la modifier')
    throw new Error(`Google Sheets (${res.status}) : ${msg}`)
  }
  return data
}

const a1 = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`

export async function getSpreadsheetInfo(token: string, spreadsheetId: string) {
  const data = await gfetch(token, `${SHEETS}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`)
  return {
    title: data.properties?.title as string,
    sheets: (data.sheets ?? []).map((s: any) => ({ id: s.properties.sheetId as number, title: s.properties.title as string })),
  }
}

export async function getHeaderRow(token: string, spreadsheetId: string, sheet: string): Promise<string[]> {
  const data = await gfetch(token, `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(`${a1(sheet)}!1:1`)}`)
  return ((data.values?.[0] as string[]) ?? []).map((h) => String(h).trim())
}

/** Writes the header row (used when the sheet is empty and the user defines columns). */
export async function setHeaderRow(token: string, spreadsheetId: string, sheet: string, headers: string[]) {
  return gfetch(token, `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(`${a1(sheet)}!A1`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [headers] }),
  })
}

/** Appends one row; `values` maps column header -> value (unknown columns are added to the header). */
export async function appendRowByHeaders(
  token: string,
  spreadsheetId: string,
  sheet: string,
  values: Record<string, unknown>
) {
  let headers = await getHeaderRow(token, spreadsheetId, sheet)
  const missing = Object.keys(values).filter((k) => !headers.includes(k))
  if (missing.length) {
    headers = [...headers, ...missing]
    await setHeaderRow(token, spreadsheetId, sheet, headers)
  }
  const row = headers.map((h) => (values[h] === undefined || values[h] === null ? '' : String(values[h])))
  const data = await gfetch(
    token,
    `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(`${a1(sheet)}!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    { method: 'POST', body: JSON.stringify({ values: [row] }) }
  )
  return { updatedRange: data.updates?.updatedRange as string | undefined, row: Object.fromEntries(headers.map((h, i) => [h, row[i]])) }
}

/** Reads rows as objects keyed by header; optional exact-match filter on one column. */
export async function readRows(
  token: string,
  spreadsheetId: string,
  sheet: string,
  filter?: { column: string; value: string }
) {
  const data = await gfetch(token, `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(a1(sheet))}`)
  const [headers = [], ...rows] = (data.values as string[][]) ?? []
  const objects = rows.map((r, i) => ({
    _row: i + 2,
    ...Object.fromEntries(headers.map((h, j) => [String(h).trim(), r[j] ?? ''])),
  })) as Array<Record<string, string | number>>
  if (!filter?.column) return objects
  const needle = String(filter.value).trim().toLowerCase()
  return objects.filter((o) => String(o[filter.column] ?? '').trim().toLowerCase() === needle)
}

/** Updates the first row whose `matchColumn` equals `matchValue` (appends it if none). */
export async function updateRowByMatch(
  token: string,
  spreadsheetId: string,
  sheet: string,
  matchColumn: string,
  matchValue: string,
  values: Record<string, unknown>
) {
  const rows = await readRows(token, spreadsheetId, sheet, { column: matchColumn, value: matchValue })
  if (!rows.length) return { ...(await appendRowByHeaders(token, spreadsheetId, sheet, { [matchColumn]: matchValue, ...values })), created: true }

  const headers = await getHeaderRow(token, spreadsheetId, sheet)
  const rowNumber = Number(rows[0]._row)
  const current = rows[0]
  const merged = headers.map((h) => (values[h] !== undefined ? String(values[h]) : String(current[h] ?? '')))
  await gfetch(
    token,
    `${SHEETS}/${spreadsheetId}/values/${encodeURIComponent(`${a1(sheet)}!A${rowNumber}`)}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ values: [merged] }) }
  )
  return { row: Object.fromEntries(headers.map((h, i) => [h, merged[i]])), rowNumber, created: false }
}
