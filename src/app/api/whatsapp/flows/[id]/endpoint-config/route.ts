import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { askServer } from '@/lib/whatsapp/flows/endpoint'
import { newSecret } from '@/lib/whatsapp/flows/live'
import { getFlow } from '@/lib/whatsapp/flows/service'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

const read = (flowId: string) => supabaseAdmin.from('flow_endpoint_configs').select('target_url, signing_secret_encrypted').eq('flow_id', flowId).maybeSingle()

/** The server that gives a form its live data */
export async function GET(request: NextRequest, { params }: Params) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const flow = await getFlow(g.ctx.orgId, (await params).id)
  if (!flow) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
  const { data } = await read(flow.id)
  return NextResponse.json({ url: data?.target_url ?? '', secret: data?.signing_secret_encrypted ? decrypt(data.signing_secret_encrypted) : null })
}

/** Saves the address, then asks it once to see whether it answers. */
export async function PUT(request: NextRequest, { params }: Params) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const flow = await getFlow(g.ctx.orgId, (await params).id)
  if (!flow) return NextResponse.json({ error: 'Formulaire introuvable' }, { status: 404 })
  const url = String((await request.json().catch(() => null))?.url ?? '').trim()
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') return NextResponse.json({ error: 'Indiquez une adresse qui commence par https://' }, { status: 400 })

  const { data: known } = await read(flow.id)
  const secret = known?.signing_secret_encrypted ? decrypt(known.signing_secret_encrypted) : newSecret()
  const { error } = await supabaseAdmin
    .from('flow_endpoint_configs')
    .upsert({ organization_id: g.ctx.orgId, flow_id: flow.id, target_url: url, signing_secret_encrypted: known?.signing_secret_encrypted ?? encrypt(secret), is_active: true }, { onConflict: 'flow_id' })
  if (error) return NextResponse.json({ error: 'Adresse non enregistrée' }, { status: 500 })
  const problem = await askServer({ url, secret }, { version: '3.0', action: 'ping' }).then(() => null, (e) => e?.message || 'Votre serveur ne répond pas.')
  return NextResponse.json({ url, secret, problem })
}
