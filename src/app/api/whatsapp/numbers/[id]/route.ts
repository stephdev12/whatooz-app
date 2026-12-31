import { shareKey } from '@/lib/whatsapp/flows/live'
import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { activate, LinkError, NUMBER_FIELDS } from '@/lib/whatsapp/link-number'
import { subscribeWabaToApp, verifyPhoneNumber } from '@/lib/whatsapp/meta-api'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

async function open(request: Request, params: Params['params']) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return { response: g.response }
  const { id } = await params
  const { data } = /^[0-9a-f-]{36}$/i.test(id) ? await supabaseAdmin.from('whatsapp_config').select('*').eq('id', id).eq('organization_id', g.ctx.orgId).maybeSingle() : { data: null }
  return data ? { number: data, orgId: g.ctx.orgId } : { response: NextResponse.json({ error: 'Numéro introuvable' }, { status: 404 }) }
}
const update = (id: string, patch: Record<string, unknown>) =>
  supabaseAdmin.from('whatsapp_config').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select(NUMBER_FIELDS).single()

/** POST — checks the link with Meta: name, quality, open to sending ({ pin } when it asks for its code), and that messages reach us */
export async function POST(request: Request, { params }: Params) {
  const o = await open(request, params)
  if ('response' in o) return o.response
  const body = await request.json().catch(() => null)
  const given = typeof body?.pin === 'string' && /^\d{6}$/.test(body.pin) ? (body.pin as string) : undefined
  try {
    const accessToken = decrypt(o.number.access_token_encrypted)
    const phone = await verifyPhoneNumber({ phoneNumberId: o.number.phone_number_id, accessToken })
    await subscribeWabaToApp({ wabaId: o.number.waba_id, accessToken })
    const pin = await activate(phone, accessToken, given ?? (o.number.two_step_pin_encrypted ? decrypt(o.number.two_step_pin_encrypted) : undefined))
    await shareKey(o.orgId, { phoneNumberId: o.number.phone_number_id, accessToken }).catch((e) => console.warn('[Numbers] forms key refused', e?.message))
    const { data, error } = await update(o.number.id, { ...(pin && { two_step_pin_encrypted: encrypt(pin) }), coexists: Boolean(phone.is_on_biz_app), disconnect_reason: null, display_phone_number: phone.display_phone_number, verified_name: phone.verified_name ?? null, quality_rating: phone.quality_rating ?? null, connected: true })
    if (error) throw error
    return NextResponse.json({ number: data })
  } catch (e: any) {
    console.error('[Numbers]', e)
    await update(o.number.id, { connected: false })
    if (e instanceof LinkError) return NextResponse.json({ error: e.message, needsPin: e.needsPin }, { status: 409 })
    return NextResponse.json({ error: 'Meta ne répond plus pour ce numéro. Reliez-le de nouveau.' }, { status: 502 })
  }
}

/** PATCH — { label } or { main: true } */
export async function PATCH(request: Request, { params }: Params) {
  const o = await open(request, params)
  if ('response' in o) return o.response
  const body = await request.json().catch(() => null)
  const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 40) : ''
  if (!label && body?.main !== true) return NextResponse.json({ error: 'Rien à modifier' }, { status: 400 })
  if (body.main === true) await supabaseAdmin.from('whatsapp_config').update({ is_default: false }).eq('organization_id', o.orgId).neq('id', o.number.id)
  const { data, error } = await update(o.number.id, { ...(label && { phone_label: label }), ...(body.main === true && { is_default: true }) })
  if (error) return NextResponse.json({ error: 'Numéro non modifié' }, { status: 500 })
  return NextResponse.json({ number: data })
}

/** DELETE — unlinks the number. Conversations are kept. */
export async function DELETE(request: Request, { params }: Params) {
  const o = await open(request, params)
  if ('response' in o) return o.response
  const { error } = await supabaseAdmin.from('whatsapp_config').delete().eq('id', o.number.id)
  if (error) return NextResponse.json({ error: 'Numéro non retiré' }, { status: 500 })
  if (o.number.is_default) {
    const { data: next } = await supabaseAdmin.from('whatsapp_config').select('id').eq('organization_id', o.orgId).order('created_at').limit(1).maybeSingle()
    if (next) await update(next.id, { is_default: true })
  }
  return NextResponse.json({ success: true })
}
