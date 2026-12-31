import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { syncCatalogs } from '@/lib/commerce/catalog'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Refreshes the products from Meta */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  try {
    return NextResponse.json(await syncCatalogs(g.ctx.orgId))
  } catch (e: any) {
    console.error('[Catalog]', e)
    return NextResponse.json({ error: e.message || 'Synchronisation impossible' }, { status: 502 })
  }
}
