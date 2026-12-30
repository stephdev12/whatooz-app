import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { getWabaAccount, NotConnectedError } from '@/lib/whatsapp/account'
import { listTemplates } from '@/lib/whatsapp/meta-api'

export const dynamic = 'force-dynamic'

/** GET — live list of the account's templates at Meta. */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  try {
    return NextResponse.json({ templates: await listTemplates(await getWabaAccount(g.ctx.orgId)) })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e instanceof NotConnectedError ? 400 : 502 })
  }
}
