import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { getGoogleAccessToken, getHeaderRow, getSpreadsheetInfo, parseSpreadsheetId } from '@/lib/integrations/google'

export const dynamic = 'force-dynamic'

/**
 * POST { connectionId, url }                    -> { spreadsheetId, title, sheets[] }
 * POST { connectionId, spreadsheetId, sheet }   -> { headers[] }
 * Powers the Google Sheets node picker in the workflow builder.
 */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => ({}))
  if (!body.connectionId) return NextResponse.json({ error: 'Choisissez un compte Google' }, { status: 400 })

  try {
    const token = await getGoogleAccessToken(String(body.connectionId), g.ctx.orgId)
    if (body.sheet) {
      const spreadsheetId = parseSpreadsheetId(String(body.spreadsheetId || ''))
      if (!spreadsheetId) return NextResponse.json({ error: 'Feuille invalide' }, { status: 400 })
      return NextResponse.json({ headers: await getHeaderRow(token, spreadsheetId, String(body.sheet)) })
    }
    const spreadsheetId = parseSpreadsheetId(String(body.url || ''))
    if (!spreadsheetId) {
      return NextResponse.json({ error: 'Collez le lien complet de la feuille Google Sheets' }, { status: 400 })
    }
    return NextResponse.json({ spreadsheetId, ...(await getSpreadsheetInfo(token, spreadsheetId)) })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 })
  }
}
