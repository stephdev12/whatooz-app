'use client'

import { useState } from 'react'
import Link from 'next/link'
import { MoreHorizontal } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Confirm, Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem } from '@/components/ui/menu'
import { Chip } from '@/components/ui/page'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatDateTime, formatMoney, formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { nameOf, orderState, phoneOf, type Order } from './order'

const SOURCE: Record<string, string> = { shop: 'Boutique en ligne', automation: 'Automatisation', whatsapp: 'Panier WhatsApp' }

export function OrderDetail({ order, organizationId, onClose, onChange }: { order: Order | null; organizationId: string; onClose: () => void; onChange: (order: Order) => void }) {
  const { isManager, isOperator } = usePermissions()
  const [last, setLast] = useState(order)
  if (order && order !== last) setLast(order)
  const o = order ?? last
  const [asking, setAsking] = useState<'cash' | 'cancel' | null>(null)
  const [busy, setBusy] = useState(false)
  if (!o) return null

  const act = async (action: 'deliver' | 'reopen' | 'cancel' | 'cash') => {
    setBusy(true)
    try {
      const now = await api(`/api/orders/${o.id}`, organizationId, { method: 'PATCH', body: { action } })
      play(action === 'deliver' || action === 'cash' ? 'success' : 'off')
      onChange({ ...o, ...now })
      setAsking(null)
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const state = orderState(o)
  const paid = o.payment_status === 'PAID'
  const over = o.status === 'DELIVERED' || o.status === 'CANCELLED'
  const phone = phoneOf(o)
  return (
    <>
      <Sheet
        open={Boolean(order)}
        onOpenChange={(open) => !open && onClose()}
        title={formatMoney(Number(o.total_amount), o.currency)}
        description={formatDateTime(o.created_at)}
        footer={
          isOperator && (
            <>
              {(over || (!paid && isManager)) && (
                <Menu align="start" trigger={<Button variant="ghost" size="icon" aria-label="Plus" className="mr-auto"><MoreHorizontal className="size-5" /></Button>}>
                  {over && <MenuItem onClick={() => void act('reopen')}><Icon name="undo" size={18} />{o.status === 'CANCELLED' ? 'Rétablir' : 'Pas encore livrée'}</MenuItem>}
                  {!paid && isManager && o.payment_status !== 'REVIEW' && <MenuItem onClick={() => setAsking('cash')}><Icon name="money" size={18} />Payée en main propre</MenuItem>}
                  {!paid && isManager && o.status !== 'CANCELLED' && <MenuItem danger onClick={() => setAsking('cancel')}><Icon name="trash" size={18} />Annuler la commande</MenuItem>}
                </Menu>
              )}
              {!over && <Button loading={busy && !asking} onClick={() => void act('deliver')}>Marquer livrée</Button>}
            </>
          )
        }
      >
        <Chip tone={state.tone}>{state.label}</Chip>
        {phone && (
          <Link href={`/dashboard/inbox?to=${phone}`} className="press -mx-2 mt-4 flex items-center gap-3 rounded-2xl p-2 hover:bg-muted">
            <Avatar name={nameOf(o)} size={42} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{nameOf(o) || formatPhone(phone)}</span>
              {nameOf(o) && <span className="block text-[13px] text-muted-foreground">{formatPhone(phone)}</span>}
            </span>
            <span className="flex items-center gap-1.5 pr-1 text-[13.5px] font-medium"><Icon name="chat" tone="green" size={20} />Écrire</span>
          </Link>
        )}
        {o.order_items.length > 0 ? (
          <ul className="mt-4 divide-y divide-border">
            {o.order_items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-3">
                {i.image_url ? <img src={i.image_url} alt="" className="size-12 rounded-xl bg-muted object-cover" /> : <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Icon name="product" size={22} /></span>}
                <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-medium">{i.name || i.retailer_id}</span><span className="block text-[13px] tabular-nums text-muted-foreground">{i.quantity} × {formatMoney(Number(i.unit_price), o.currency)}</span></span>
                <span className="text-[14.5px] tabular-nums">{formatMoney(i.quantity * Number(i.unit_price), o.currency)}</span>
              </li>
            ))}
          </ul>
        ) : (
          o.metadata?.description && <p className="mt-4 rounded-2xl bg-muted px-4 py-3 text-[14.5px]">{o.metadata.description}</p>
        )}
        <dl className="mt-4 divide-y divide-border border-t border-border text-[14px] [&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:py-2.5 [&_dd]:min-w-0 [&_dd]:truncate [&_dt]:text-muted-foreground">
          <div><dt>Total</dt><dd className="font-semibold tabular-nums">{formatMoney(Number(o.total_amount), o.currency)}</dd></div>
          {paid && <div><dt>Paiement</dt><dd>{o.payment_provider === 'cash' ? 'En main propre' : 'En ligne'}</dd></div>}
          {o.metadata?.source && SOURCE[o.metadata.source] && <div><dt>Origine</dt><dd>{SOURCE[o.metadata.source]}</dd></div>}
          <div><dt>Référence</dt><dd className="tabular-nums">{o.id.slice(0, 8).toUpperCase()}</dd></div>
        </dl>
        {!paid && o.status !== 'CANCELLED' && o.saspay_checkout_url && (
          <Button variant="secondary" className="mt-4 w-full" onClick={() => { void navigator.clipboard.writeText(o.saspay_checkout_url!); notify.info('Lien copié', 'Collez-le dans la conversation.') }}><Icon name="link" size={18} />Copier le lien de paiement</Button>
        )}
        {o.payment_status === 'REVIEW' && <p className="mt-4 rounded-2xl bg-muted px-4 py-3 text-[13.5px] leading-relaxed text-muted-foreground">Le montant reçu ne correspond pas à la commande. Notre équipe vérifie avant de créditer votre solde.</p>}
      </Sheet>
      <Confirm open={asking === 'cash'} onOpenChange={() => setAsking(null)} title="Payée en main propre ?" description={`Vous avez reçu ${formatMoney(Number(o.total_amount), o.currency)} vous-même. Votre solde en ligne ne change pas.`} action="Confirmer" loading={busy} onConfirm={() => void act('cash')} />
      <Confirm open={asking === 'cancel'} onOpenChange={() => setAsking(null)} title="Annuler cette commande ?" description="Vous pourrez la rétablir plus tard." action="Annuler la commande" loading={busy} onConfirm={() => void act('cancel')} />
    </>
  )
}
