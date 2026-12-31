import { after, NextResponse } from 'next/server'
import { createShopOrder, parseCustomer, validateCart } from '@/lib/commerce/cart'
import { formatMoney } from '@/lib/format'
import { tell } from '@/lib/push/send'
import { rateLimit, clientIp } from '@/lib/rate-limit'

/** Public shop order, confirmed in WhatsApp with the merchant. */
export async function POST(req: Request) {
  if (!(await rateLimit(`checkout:${clientIp(req)}`, 20, 600))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' }, { status: 429 })
  }
  const body = await req.json().catch(() => null)

  const validation = await validateCart(body?.organization_id, body?.items)
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })
  const parsed = parseCustomer(body?.customer)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  try {
    const orderId = await createShopOrder({
      organizationId: body.organization_id,
      cart: validation.cart,
      customer: parsed.customer,
      provider: 'whatsapp',
    })
    const { totalAmount, currency } = validation.cart
    after(() => tell(body.organization_id, 'sale', { title: `Nouvelle commande, ${formatMoney(totalAmount, currency)}`, body: parsed.customer.name, url: '/dashboard/orders', tag: `order-${orderId}` }))
    return NextResponse.json({ order_id: orderId, total: totalAmount, currency })
  } catch (error) {
    console.error('[Checkout WhatsApp]', error)
    return NextResponse.json({ error: "La commande n'a pas pu être enregistrée. Réessayez." }, { status: 500 })
  }
}
