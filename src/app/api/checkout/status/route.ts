import { NextResponse } from 'next/server'
import { reconcileOrder } from '@/lib/payments/reconcile'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/** GET ?order= — has this shop order been paid? The order id, known only to the buyer, is the key. */
export async function GET(request: Request) {
  if (!(await rateLimit(`checkout-status:${clientIp(request)}`, 60, 600))) return NextResponse.json({ error: 'Trop de demandes' }, { status: 429 })
  const id = new URL(request.url).searchParams.get('order') ?? ''
  const read = () => supabaseAdmin.from('orders').select('payment_status').eq('id', id).eq('metadata->>source', 'shop').maybeSingle()
  let { data: order } = /^[0-9a-f-]{36}$/i.test(id) ? await read() : { data: null }
  if (!order) return NextResponse.json({ error: 'Commande introuvable' }, { status: 404 })
  if (order.payment_status === 'PENDING') {
    await reconcileOrder(id).catch((e) => console.error('[Checkout status]', e))
    order = (await read()).data ?? order
  }
  const state = { PAID: 'paid', FAILED: 'failed', REVIEW: 'review' }[order.payment_status as string] ?? 'pending'
  return NextResponse.json({ state })
}
