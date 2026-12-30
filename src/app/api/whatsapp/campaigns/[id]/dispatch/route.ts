import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireOrgMember } from '@/lib/auth/guard'
import { executeCampaign } from '@/lib/campaigns/send'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id) return NextResponse.json({ error: 'Campaign ID is required' }, { status: 400 })

  // The campaign's organization decides who may dispatch it (MANAGER+)
  const { data: campaign } = await supabaseAdmin
    .from('broadcast_campaigns')
    .select('organization_id')
    .eq('id', id)
    .maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })

  const guard = await requireOrgMember(request, { orgId: campaign.organization_id, minRole: 'MANAGER' })
  if (!guard.ok) return guard.response

  try {
    return NextResponse.json(await executeCampaign(id))
  } catch (err: any) {
    console.error(`[Manual Campaign Dispatch Error for ${id}]:`, err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
