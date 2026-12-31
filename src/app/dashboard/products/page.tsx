'use client'

import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, MoreHorizontal } from 'lucide-react'
import { StorefrontDialog } from '@/components/catalog/storefront'
import { SECTIONS } from '@/components/shell/nav'
import { Button, buttonClass } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem } from '@/components/ui/menu'
import { Chip, Empty, Page, Skeleton } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatDateTime, formatMoney, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { createClient } from '@/lib/supabase/client'

interface Product {
  id: string
  name: string | null
  retailer_id: string
  description: string | null
  price: number | null
  currency: string | null
  image_url: string | null
  availability: string | null
  url: string | null
}
const soldOut = (p: Product) => p.availability === 'out of stock' || p.availability === 'discontinued'
const priceOf = (p: Product) => (Number(p.price) > 0 ? formatMoney(Number(p.price), p.currency) : 'Prix à définir')

export default function ProductsPage() {
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [products, setProducts] = useState<Product[] | null>(null)
  const [catalogs, setCatalogs] = useState<{ meta_catalog_id: string; last_synced_at: string }[]>([])
  const [failed, setFailed] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Product | null>(null)
  const [showcase, setShowcase] = useState(false)

  const load = useCallback(async () => {
    if (!organizationId) return
    setFailed(false)
    const db = createClient()
    const [p, c] = await Promise.all([
      db.from('meta_catalog_products').select('id, name, retailer_id, description, price, currency, image_url, availability, url').eq('organization_id', organizationId).order('name').limit(1000),
      db.from('meta_catalogs').select('meta_catalog_id, last_synced_at').eq('organization_id', organizationId),
    ])
    if (p.error) return setFailed(true)
    setProducts(p.data)
    setCatalogs(c.data ?? [])
  }, [organizationId])
  useEffect(() => void load(), [load])

  const sync = async () => {
    setSyncing(true)
    try {
      const { products: n, catalogs: c } = await api('/api/whatsapp/catalog/sync', organizationId, { method: 'POST' })
      await load()
      if (c) notify.done('Catalogue à jour', plural(n, 'produit'))
      else notify.info('Aucun catalogue relié', 'Reliez un catalogue à votre compte WhatsApp dans Meta Commerce.')
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setSyncing(false)
    }
  }
  const shop = activeOrganization && typeof location !== 'undefined' ? `${location.origin}/shop/${activeOrganization.slug}` : ''
  const manage = `https://business.facebook.com/commerce/${catalogs.length === 1 ? `catalogs/${catalogs[0].meta_catalog_id}/products` : ''}`
  const q = query.trim().toLowerCase()
  const shown = products?.filter((p) => `${p.name} ${p.retailer_id}`.toLowerCase().includes(q))

  return (
    <Page
      title={SECTIONS.sales.label}
      tabs={[...SECTIONS.sales.tabs]}
      tab="products"
      actions={
        products && products.length > 0 && (
          <>
            <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus"><MoreHorizontal className="size-5" /></Button>}>
              {isManager && <MenuItem onClick={() => void sync()}><Icon name="refresh" size={18} />Actualiser depuis Meta</MenuItem>}
              {isManager && <MenuItem onClick={() => setShowcase(true)}><Icon name="cart" size={18} />Vitrine WhatsApp</MenuItem>}
              <MenuItem onClick={() => window.open(manage, '_blank', 'noopener')}><Icon name="edit" size={18} />Modifier chez Meta</MenuItem>
              <MenuItem onClick={() => { void navigator.clipboard.writeText(shop); notify.info('Lien copié') }}><Icon name="link" size={18} />Copier le lien de la boutique</MenuItem>
            </Menu>
            <a href={shop} target="_blank" rel="noopener" className={buttonClass('default')}>Voir ma boutique</a>
          </>
        )
      }
    >
      {failed ? (
        <Empty icon="warning" title="Catalogue indisponible" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !shown ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Chargement">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-3xl" />)}</div>
      ) : !products!.length ? (
        <Empty
          icon="catalog"
          tone="teal"
          title="Vos produits, dans WhatsApp"
          action={isManager && <div className="flex flex-wrap justify-center gap-2"><a href="https://business.facebook.com/commerce/" target="_blank" rel="noopener" className={buttonClass('secondary')}>Ouvrir Meta Commerce<ExternalLink className="size-3.5" /></a><Button loading={syncing} onClick={() => void sync()}>Récupérer mes produits</Button></div>}
        >
          Ajoutez-les dans votre catalogue Meta relié à WhatsApp, puis récupérez-les ici : votre boutique en ligne est prête aussitôt.
        </Empty>
      ) : (
        <>
          <div className="mb-4 flex items-center gap-4">
            {products!.length > 8 && <SearchField value={query} onChange={setQuery} className="w-full max-w-sm" />}
            <p className="ml-auto text-[13px] text-muted-foreground max-sm:hidden">{syncing ? 'Actualisation…' : catalogs[0] && `Mis à jour ${formatDateTime(catalogs[0].last_synced_at)}`}</p>
          </div>
          <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((p) => (
              <button key={p.id} type="button" onClick={() => setOpen(p)} className="press group overflow-hidden rounded-3xl bg-card p-1.5 text-left shadow-card">
                <span className="relative flex aspect-square items-center justify-center overflow-hidden rounded-[19px] bg-muted text-muted-foreground">
                  {p.image_url ? <img src={p.image_url} alt="" loading="lazy" className={`size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] ${soldOut(p) ? 'opacity-45' : ''}`} /> : <Icon name="product" size={36} />}
                  {soldOut(p) && <Chip className="absolute left-2 top-2 bg-card">Épuisé</Chip>}
                </span>
                <span className="block px-2.5 pb-2.5 pt-3">
                  <span className="block truncate text-[14.5px] font-medium">{p.name || p.retailer_id}</span>
                  <span className="mt-0.5 block text-[13.5px] tabular-nums text-muted-foreground">{priceOf(p)}</span>
                </span>
              </button>
            ))}
          </div>
          {!shown.length && <p className="py-14 text-center text-[14px] text-muted-foreground">Rien ne correspond.</p>}
        </>
      )}
      {organizationId && <StorefrontDialog organizationId={organizationId} open={showcase} onOpenChange={setShowcase} />}
      <Dialog open={Boolean(open)} onOpenChange={() => setOpen(null)} title={open?.name || open?.retailer_id || ''} description={open ? priceOf(open) : undefined} footer={open?.url && <a href={open.url} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary')}>Voir la page<ExternalLink className="size-3.5" /></a>}>
        {open?.image_url && <img src={open.image_url} alt={open.name ?? ''} className="max-h-80 w-full rounded-2xl bg-muted object-contain" />}
        {open?.description && <p className="mt-4 whitespace-pre-line text-[14.5px] leading-relaxed">{open.description}</p>}
        <p className="mt-4 text-[13px] text-muted-foreground">Référence {open?.retailer_id}{open && soldOut(open) && ' · épuisé'}</p>
      </Dialog>
    </Page>
  )
}
