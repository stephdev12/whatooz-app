import { NextResponse } from 'next/server'
import { createShopOrder, parseCustomer, validateCart } from '@/lib/commerce/cart'
import { createOrderPayment } from '@/lib/payments/order-payment'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

/** Public shop checkout, paid online with SasPay. */
export async function POST(req: Request) {
  if (!(await rateLimit(`checkout:${clientIp(req)}`, 20, 600))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' }, { status: 429 })
  }
  const body = await req.json().catch(() => null)

  const validation = await validateCart(body?.organization_id, body?.items)
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })
  const parsed = parseCustomer(body?.customer)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const organizationId = body.organization_id as string
  const { customer } = parsed
  try {
    const { data: org } = await supabaseAdmin.from('organizations').select('name, slug').eq('id', organizationId).single()
    const orderId = await createShopOrder({ organizationId, cart: validation.cart, customer, provider: 'saspay' })
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin
    const payment = await createOrderPayment({
      organizationId,
      orderId,
      description: `Commande ${org?.name ?? 'Whatooz'}`,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerEmail: customer.email,
      returnUrl: `${appUrl}/shop/${org?.slug ?? ''}?paiement=retour`,
      metadata: { source: 'shop' },
    })
    return NextResponse.json({ checkout_url: payment.checkoutUrl, order_id: orderId })
  } catch (error) {
    console.error('[Checkout]', error)
    return NextResponse.json({ error: "Le paiement n'a pas pu être préparé. Réessayez." }, { status: 502 })
  }
}
