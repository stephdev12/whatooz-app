import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { getOrganizationPlan } from '@/lib/quota'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { linkNumber, LinkError, NUMBER_FIELDS } from '@/lib/whatsapp/link-number'
import { exchangeCodeForToken } from '@/lib/whatsapp/meta-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET — numbers of the workspace, and how many the plan allows */
export async function GET(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const [{ data: numbers, error }, { plan }] = await Promise.all([
    supabaseAdmin.from('whatsapp_config').select(NUMBER_FIELDS).eq('organization_id', g.ctx.orgId).order('is_default', { ascending: false }).order('created_at'),
    getOrganizationPlan(g.ctx.orgId),
  ])
  if (error) return NextResponse.json({ error: 'Numéros indisponibles' }, { status: 500 })
  return NextResponse.json({ numbers, max: plan.limits.whatsappNumbers, plan: plan.name })
}

/**
 * POST — links a number, from Meta's window { code, wabaId?, phoneNumberId?, returned? }
 * or by hand { accessToken, wabaId, phoneNumberId, pin? }. `returned`: the code came by redirection.
 */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => null)
  const text = (key: string) => (typeof body?.[key] === 'string' && body[key].trim() ? (body[key].trim() as string) : undefined)
  const code = text('code')
  const wabaId = text('wabaId')
  const phoneNumberId = text('phoneNumberId')
  const pin = text('pin')
  let accessToken = text('accessToken')
  if (pin && !/^\d{6}$/.test(pin)) return NextResponse.json({ error: 'Le code a 6 chiffres.' }, { status: 400 })
  const badId = [wabaId, phoneNumberId].some((id) => id && !/^\d{5,30}$/.test(id))
  if (badId || !(code || (accessToken && wabaId && phoneNumberId))) {
    return NextResponse.json({ error: 'Renseignez les trois informations, telles que Meta les affiche.' }, { status: 400 })
  }

  try {
    if (code) {
      const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://whatooz.space'
      const token = await exchangeCodeForToken({ code, redirectUri: body.returned ? `${site}/api/whatsapp/embedded-signup/callback` : undefined })
      accessToken = token.access_token
    }
    return NextResponse.json(await linkNumber({ organizationId: g.ctx.orgId, accessToken: accessToken!, wabaId, phoneNumberId, pin }))
  } catch (e: any) {
    if (e instanceof LinkError) return NextResponse.json({ error: e.message }, { status: 409 })
    console.error('[Numbers]', e)
    return NextResponse.json({ error: `Meta n’a pas accepté la liaison. ${e.message ?? ''}`.trim() }, { status: 502 })
  }
}
