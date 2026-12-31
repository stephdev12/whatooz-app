import { after, NextResponse } from 'next/server'
import { requireOrgMember, type OrgRole } from '@/lib/auth/guard'
import { updateCampaign, withLiveStats } from '@/lib/campaigns/create'
import { executeCampaign } from '@/lib/campaigns/send'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Props = { params: Promise<{ id: string }> }

/** The campaign's own organization decides who may touch it. */
async function reach(request: Request, id: string, minRole?: OrgRole) {
  const { data } = /^[0-9a-f-]{36}$/i.test(id) ? await supabaseAdmin.from('broadcast_campaigns').select('*').eq('id', id).maybeSingle() : { data: null }
  if (!data) return { ok: false as const, response: NextResponse.json({ error: 'Diffusion introuvable' }, { status: 404 }) }
  const g = await requireOrgMember(request, { orgId: data.organization_id, minRole })
  return g.ok ? { ok: true as const, campaign: data } : g
}

/** GET — the campaign, its figures and what went wrong */
export async function GET(request: Request, { params }: Props) {
  const r = await reach(request, (await params).id)
  if (!r.ok) return r.response
  const { data: failures } = await supabaseAdmin
    .from('messages')
    .select('error_message, conversations(contact_name, contact_phone)')
    .eq('campaign_id', r.campaign.id)
    .eq('status', 'failed')
    .order('created_at', { ascending: false })
    .limit(200)
  const [campaign] = await withLiveStats([r.campaign])
  return NextResponse.json({ campaign, failures: (failures ?? []).map((f: any) => ({ error: f.error_message, name: f.conversations?.contact_name, phone: f.conversations?.contact_phone })) })
}

/** PATCH { stop: true } keeps it without sending; otherwise the whole campaign, changed. */
export async function PATCH(request: Request, { params }: Props) {
  const r = await reach(request, (await params).id, 'MANAGER')
  if (!r.ok) return r.response
  const body = await request.json().catch(() => null)
  if (body?.stop) {
    const { data } = await supabaseAdmin.from('broadcast_campaigns').update({ status: 'draft', updated_at: new Date().toISOString() }).eq('id', r.campaign.id).eq('status', 'scheduled').select().maybeSingle()
    return data ? NextResponse.json(data) : NextResponse.json({ error: 'Cette diffusion est déjà partie.' }, { status: 409 })
  }
  if (!body?.name?.trim() || !body.message_payload) return NextResponse.json({ error: 'Champs obligatoires manquants.' }, { status: 400 })
  const updated = await updateCampaign(r.campaign.id, {
    organizationId: r.campaign.organization_id,
    name: body.name,
    targetType: body.target_type,
    targetTags: body.target_tags,
    targetContacts: body.target_contacts,
    payload: body.message_payload,
    scheduledAt: body.scheduled_at,
    draft: body.draft === true,
  })
  if (!updated.ok) return NextResponse.json({ error: updated.error }, { status: updated.status })
  if (!updated.scheduled && body.draft !== true) {
    after(() => executeCampaign(r.campaign.id).catch((e) => console.error('[Campaign]', e)))
    return NextResponse.json({ ...updated.campaign, status: 'sending' })
  }
  return NextResponse.json(updated.campaign)
}

export async function DELETE(request: Request, { params }: Props) {
  const r = await reach(request, (await params).id, 'MANAGER')
  if (!r.ok) return r.response
  if (r.campaign.status === 'sending') return NextResponse.json({ error: 'Attendez la fin de l’envoi pour la supprimer.' }, { status: 409 })
  const { error } = await supabaseAdmin.from('broadcast_campaigns').delete().eq('id', r.campaign.id)
  return error ? NextResponse.json({ error: 'Suppression impossible' }, { status: 500 }) : NextResponse.json({ success: true })
}
