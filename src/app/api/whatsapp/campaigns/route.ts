import { after, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { createCampaign, withLiveStats } from '@/lib/campaigns/create'
import { executeCampaign } from '@/lib/campaigns/send'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const g = await requireOrgMember(request, { orgId: new URL(request.url).searchParams.get('organizationId') })
  if (!g.ok) return g.response
  const { data, error } = await supabaseAdmin
    .from('broadcast_campaigns')
    .select('*')
    .eq('organization_id', g.ctx.orgId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return NextResponse.json({ error: 'Campagnes indisponibles' }, { status: 500 })
  return NextResponse.json(await withLiveStats(data))
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const g = await requireOrgMember(request, { orgId: body?.organizationId, minRole: 'MANAGER' })
  if (!g.ok) return g.response
  if (!body?.name?.trim() || !body.message_payload) return NextResponse.json({ error: 'Champs obligatoires manquants.' }, { status: 400 })

  const created = await createCampaign({
    organizationId: g.ctx.orgId,
    name: body.name,
    targetType: body.target_type,
    targetTags: body.target_tags,
    targetContacts: body.target_contacts,
    payload: body.message_payload,
    scheduledAt: body.scheduled_at,
    draft: body.draft === true,
  })
  if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status })

  // Sending continues after the answer: the page follows the progress live
  if (!created.scheduled && body.draft !== true) {
    after(() => executeCampaign(created.campaign.id).catch((e) => console.error('[Campaign]', e)))
    return NextResponse.json({ ...created.campaign, status: 'sending' })
  }
  return NextResponse.json(created.campaign)
}
