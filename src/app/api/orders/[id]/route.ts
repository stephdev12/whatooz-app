import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/**
 * PATCH { action } — deliver, reopen, cancel, or cash (paid by hand: nothing goes to the
 * balance, since the money never went through the platform).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { action } = (await request.json().catch(() => null)) ?? {}
  const g = await requireOrgMember(request, { minRole: action === 'cash' || action === 'cancel' ? 'MANAGER' : 'AGENT' })
  if (!g.ok) return g.response
  const { id } = await params
  const mine = () => supabaseAdmin.from('orders').select('id, status, payment_status').eq('organization_id', g.ctx.orgId).eq('id', id).maybeSingle()
  const { data: order } = /^[0-9a-f-]{36}$/i.test(id) ? await mine() : { data: null }
  if (!order) return NextResponse.json({ error: 'Commande introuvable' }, { status: 404 })

  const paid = order.payment_status === 'PAID'
  const refuse = (error: string) => NextResponse.json({ error }, { status: 409 })
  if (paid && (action === 'cash' || action === 'cancel')) return refuse('Cette commande est déjà payée.')
  if (order.payment_status === 'REVIEW' && action === 'cash') return refuse('Un paiement est en cours de vérification pour cette commande.')
  const patch = {
    deliver: { status: 'DELIVERED' },
    reopen: { status: paid ? 'PAID' : 'PENDING_PAYMENT' },
    cancel: { status: 'CANCELLED' },
    cash: { status: order.status === 'DELIVERED' ? 'DELIVERED' : 'PAID', payment_status: 'PAID', payment_provider: 'cash' },
  }[action as string]
  if (!patch) return NextResponse.json({ error: 'Action inconnue' }, { status: 400 })

  const { data, error } = await supabaseAdmin
    .from('orders')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    // A payment may have arrived in between
    .eq('payment_status', order.payment_status)
    .select('id, status, payment_status, payment_provider')
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'Commande non modifiée' }, { status: 500 })
  return data ? NextResponse.json(data) : refuse('La commande vient de changer. Rechargez la page.')
}
