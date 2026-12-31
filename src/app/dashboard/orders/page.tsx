'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { OrderDetail } from '@/components/sales/detail'
import { contentsOf, nameOf, ORDER_FIELDS, orderState, phoneOf, type Order } from '@/components/sales/order'
import { SECTIONS } from '@/components/shell/nav'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem } from '@/components/ui/menu'
import { Chip, Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { Segmented } from '@/components/ui/segmented'
import { useOrganization } from '@/hooks/use-organization'
import { downloadCsv } from '@/lib/csv'
import { formatDateTime, formatMoney, formatPhone, formatWhen } from '@/lib/format'
import { notify } from '@/lib/notify'
import { createClient } from '@/lib/supabase/client'

type Filter = 'all' | 'unpaid' | 'todo' | 'done'
const PAGE = 50

export default function OrdersPage() {
  const { activeOrganization } = useOrganization()
  const organizationId = activeOrganization?.id ?? ''
  const [items, setItems] = useState<Order[] | null>(null)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Order | null>(null)

  const select = useCallback(
    async (from: number, count: number) => {
      const db = createClient()
      let request = db.from('orders').select(ORDER_FIELDS).eq('organization_id', organizationId).order('created_at', { ascending: false }).order('id').range(from, from + count - 1)
      if (filter === 'unpaid') request = request.neq('payment_status', 'PAID').neq('status', 'CANCELLED')
      if (filter === 'todo') request = request.eq('payment_status', 'PAID').in('status', ['PAID', 'PENDING_PAYMENT'])
      if (filter === 'done') request = request.eq('status', 'DELIVERED')
      const q = query.trim().replace(/[%,()\\*"]/g, '')
      if (q) {
        const digits = q.replace(/\D/g, '')
        const { data: people } = await db.from('contacts').select('id').eq('organization_id', organizationId).ilike('name', `%${q}%`).limit(80)
        request = request.or([`metadata->>customer_name.ilike.%${q}%`, digits.length > 2 && `customer_phone.ilike.%${digits}%`, people?.length && `contact_id.in.(${people.map((p) => p.id).join(',')})`].filter(Boolean).join(','))
      }
      return request
    },
    [filter, organizationId, query]
  )
  const run = useRef(0)
  const load = useCallback(async () => {
    if (!organizationId) return
    const mine = ++run.current
    setFailed(false)
    const { data, error } = await select(0, PAGE)
    if (mine !== run.current) return
    if (error) return setFailed(true)
    setItems(data as unknown as Order[])
    setMore(data.length === PAGE)
  }, [organizationId, select])
  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 250 : 0)
    const fresh = () => !document.hidden && void load()
    document.addEventListener('visibilitychange', fresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', fresh)
    }
  }, [load, query])
  const next = async () => {
    const { data } = await select(items!.length, PAGE)
    if (!data) return
    setItems((all) => [...all!, ...(data as unknown as Order[]).filter((o) => !all!.some((x) => x.id === o.id))])
    setMore(data.length === PAGE)
  }
  // A link to one order: ?id=
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('id')
    if (!id || !organizationId) return
    history.replaceState(null, '', location.pathname)
    void createClient().from('orders').select(ORDER_FIELDS).eq('organization_id', organizationId).eq('id', id).maybeSingle().then(({ data }) => (data ? setOpen(data as unknown as Order) : notify.failed('Commande introuvable')))
  }, [organizationId])

  const exportAll = async () => {
    const all: Order[] = []
    for (;;) {
      const { data, error } = await select(all.length, 1000)
      if (error) return notify.failed('Export impossible')
      all.push(...(data as unknown as Order[]))
      if (data.length < 1000) break
    }
    downloadCsv('Commandes', ['Date', 'Client', 'Téléphone', 'Contenu', 'Montant', 'Devise', 'État', 'Référence'], all.map((o) => [formatDateTime(o.created_at), nameOf(o), phoneOf(o) && `+${phoneOf(o)}`, o.order_items.length ? o.order_items.map((i) => `${i.quantity} × ${i.name || i.retailer_id}`) : contentsOf(o), Number(o.total_amount), o.currency, orderState(o).label, o.id.slice(0, 8).toUpperCase()]))
  }

  const nothing = items?.length === 0 && filter === 'all' && !query
  return (
    <Page
      title={SECTIONS.sales.label}
      tabs={[...SECTIONS.sales.tabs]}
      tab="orders"
      actions={!nothing && <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus"><MoreHorizontal className="size-5" /></Button>}><MenuItem onClick={() => void exportAll()}><Icon name="download" size={18} />Exporter</MenuItem></Menu>}
    >
      {failed ? (
        <Empty icon="warning" title="Commandes indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : nothing ? (
        <NoOrders organizationId={organizationId} slug={activeOrganization?.slug} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Segmented label="État" options={[{ value: 'all', label: 'Toutes' }, { value: 'unpaid', label: 'À payer' }, { value: 'todo', label: 'À livrer' }, { value: 'done', label: 'Livrées' }]} value={filter} onChange={(f) => { setFilter(f); setItems(null) }} />
            <SearchField value={query} onChange={setQuery} placeholder="Client ou numéro" className="w-full sm:ml-auto sm:w-60" />
          </div>
          {!items ? (
            <SkeletonList rows={7} />
          ) : (
            <List>
              {items.map((o) => {
                const s = orderState(o)
                return (
                  <button key={o.id} type="button" onClick={() => setOpen(o)} className="flex min-h-[66px] w-full items-center gap-3.5 px-4 py-2.5 text-left transition-colors hover:bg-muted/70">
                    <Avatar name={nameOf(o)} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-medium">{nameOf(o) || formatPhone(phoneOf(o)) || 'Client'}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">{formatWhen(o.created_at)} · {contentsOf(o)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3 max-sm:flex-col max-sm:items-end max-sm:gap-1">
                      <span className="text-[14.5px] font-semibold tabular-nums">{formatMoney(Number(o.total_amount), o.currency)}</span>
                      <Chip tone={s.tone} className="sm:min-w-[76px] sm:justify-center">{s.label}</Chip>
                    </span>
                  </button>
                )
              })}
              {!items.length && <p className="py-14 text-center text-[14px] text-muted-foreground">{query ? 'Rien ne correspond.' : { all: '', unpaid: 'Aucune commande à payer.', todo: 'Rien à livrer pour l’instant.', done: 'Aucune commande livrée.' }[filter]}</p>}
            </List>
          )}
          {items && more && <div className="flex justify-center"><Button variant="secondary" onClick={() => void next()}>Afficher la suite</Button></div>}
        </>
      )}
      <OrderDetail order={open} organizationId={organizationId} onClose={() => setOpen(null)} onChange={(o) => { setOpen(o); setItems((all) => all && all.map((x) => (x.id === o.id ? o : x))) }} />
    </Page>
  )
}

/** The first sale needs two things: products, and a link to share. */
function NoOrders({ organizationId, slug }: { organizationId: string; slug?: string }) {
  const [products, setProducts] = useState<number | null>(null)
  useEffect(() => {
    if (organizationId) void createClient().from('meta_catalog_products').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).then(({ count }) => setProducts(count ?? 0))
  }, [organizationId])
  if (products === null) return null
  return products ? (
    <Empty icon="orders" tone="teal" title="Prêt pour la première commande" action={slug && <Button onClick={() => { void navigator.clipboard.writeText(`${location.origin}/shop/${slug}`); notify.info('Lien copié') }}><Icon name="link" size={18} />Copier le lien de ma boutique</Button>}>
      Partagez votre boutique ou envoyez un produit dans une conversation. Les commandes et les paiements arrivent ici.
    </Empty>
  ) : (
    <Empty icon="orders" tone="teal" title="Vendez dans la conversation" action={<Button onClick={() => { location.href = '/dashboard/products' }}>Ajouter mes produits</Button>}>
      Vos clients choisissent, paient par mobile money et la commande arrive ici.
    </Empty>
  )
}
