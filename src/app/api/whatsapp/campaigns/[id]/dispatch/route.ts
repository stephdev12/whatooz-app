import { after, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { executeCampaign } from '@/lib/campaigns/send'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Sends it now. The sending goes on after the answer: the page follows the progress. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: campaign } = /^[0-9a-f-]{36}$/i.test(id)
    ? await supabaseAdmin.from('broadcast_campaigns').select('organization_id, status').eq('id', id).maybeSingle()
    : { data: null }
  if (!campaign) return NextResponse.json({ error: 'Diffusion introuvable' }, { status: 404 })
  const g = await requireOrgMember(request, { orgId: campaign.organization_id, minRole: 'MANAGER' })
  if (!g.ok) return g.response
  if (campaign.status === 'sending') return NextResponse.json({ error: 'Cette diffusion est déjà en cours d’envoi.' }, { status: 409 })
  after(() => executeCampaign(id).catch((e) => console.error('[Campaign]', e)))
  return NextResponse.json({ status: 'sending' })
}
