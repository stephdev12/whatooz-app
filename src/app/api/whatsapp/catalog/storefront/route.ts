import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getStorefront, setStorefront } from '@/lib/whatsapp/meta-api'

export const dynamic = 'force-dynamic'

const numbersOf = async (organizationId: string) =>
  (await supabaseAdmin.from('whatsapp_config').select('id, phone_number_id, phone_label, display_phone_number, access_token_encrypted').eq('organization_id', organizationId).eq('connected', true).order('created_at')).data ?? []

/** GET — for each number, is the catalog on its profile, and can customers fill a cart? */
export async function GET(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  try {
    const numbers = await Promise.all(
      (await numbersOf(g.ctx.orgId)).map(async (n) => ({
        id: n.id,
        label: n.phone_label,
        phone: n.display_phone_number,
        ...(await getStorefront({ phoneNumberId: n.phone_number_id, accessToken: decrypt(n.access_token_encrypted) })),
      }))
    )
    return NextResponse.json({ numbers })
  } catch (e: any) {
    console.error('[Storefront]', e)
    return NextResponse.json({ error: e.message || 'Réglages indisponibles' }, { status: 502 })
  }
}

const Body = z.object({ numberId: z.string().uuid(), visible: z.boolean().optional(), cart: z.boolean().optional() }).refine((b) => b.visible !== undefined || b.cart !== undefined)

/** PATCH — { numberId, visible?, cart? } */
export async function PATCH(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Rien à modifier' }, { status: 400 })
  const number = (await numbersOf(g.ctx.orgId)).find((n) => n.id === body.data.numberId)
  if (!number) return NextResponse.json({ error: 'Numéro introuvable' }, { status: 404 })
  try {
    await setStorefront({ phoneNumberId: number.phone_number_id, accessToken: decrypt(number.access_token_encrypted), visible: body.data.visible, cart: body.data.cart })
    return NextResponse.json({ success: true })
  } catch (e: any) {
    console.error('[Storefront]', e)
    return NextResponse.json({ error: e.message || 'Réglage refusé par Meta' }, { status: 502 })
  }
}
