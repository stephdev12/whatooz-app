'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Icon } from '@/components/ui/icon'
import { Skeleton } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { useLoaded } from '@/hooks/use-loaded'
import { formatMoney } from '@/lib/format'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

export interface CatalogProduct {
  retailer_id: string
  name: string | null
  price: number | null
  currency: string | null
  image_url: string | null
  /** Meta's id of the catalog it belongs to */
  catalogId: string | null
}

/** The workspace's catalog; null while it loads */
export function useCatalog(organizationId: string) {
  return useLoaded(
    `products:${organizationId}`,
    () =>
      createClient()
        .from('meta_catalog_products')
        .select('retailer_id, name, price, currency, image_url, meta_catalogs(meta_catalog_id)')
        .eq('organization_id', organizationId)
        .order('name')
        .limit(500)
        .then(({ data }) => (data ?? []).map(({ meta_catalogs, ...p }: any): CatalogProduct => ({ ...p, catalogId: [meta_catalogs].flat()[0]?.meta_catalog_id ?? null }))),
    []
  ) as CatalogProduct[] | null
}

/** Choose products by their picture, in the order they will be sent. */
export function ProductGrid({ organizationId, ids, max, onChange }: { organizationId: string; ids: string[]; max: number; onChange: (ids: string[], products: CatalogProduct[]) => void }) {
  const all = useCatalog(organizationId)
  const [query, setQuery] = useState('')
  if (!all) return <Skeleton className="h-60 rounded-2xl" />
  if (!all.length)
    return (
      <p className="rounded-2xl bg-secondary/60 px-4 py-3 text-[13.5px] leading-relaxed text-muted-foreground">
        Votre catalogue est vide. <Link href="/dashboard/products" className="font-medium text-foreground underline underline-offset-2">Ouvrir le catalogue</Link>
      </p>
    )
  const picked = (list: string[]) => list.flatMap((id) => all.find((p) => p.retailer_id === id) ?? [])
  // WhatsApp shows the products of one catalog at a time
  const catalogId = picked(ids)[0]?.catalogId
  const toggle = (p: CatalogProduct) => {
    const same = !ids.length || p.catalogId === catalogId
    const next = ids.includes(p.retailer_id) ? ids.filter((x) => x !== p.retailer_id) : same ? [...ids, p.retailer_id].slice(0, max) : [p.retailer_id]
    play(next.length < ids.length ? 'off' : 'on')
    onChange(next, picked(next))
  }
  const shown = all.filter((p) => (p.name ?? '').toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      {all.length > 8 && <SearchField value={query} onChange={setQuery} placeholder="Chercher un produit" className="mb-2 bg-input shadow-none" />}
      <div className="grid grid-cols-3 gap-2 pt-1">
        {shown.map((p) => {
          const on = ids.includes(p.retailer_id)
          return (
            <button key={p.retailer_id} type="button" aria-pressed={on} disabled={!on && ids.length >= max} onClick={() => toggle(p)} className="press text-left disabled:opacity-40">
              <span className={cn('relative block aspect-square overflow-hidden rounded-2xl bg-muted ring-2 ring-transparent transition-shadow', on && 'ring-brand')}>
                {p.image_url ? <img src={p.image_url} alt="" loading="lazy" className="size-full object-cover" /> : <Icon name="product" tone="gray" size={26} className="absolute inset-0 m-auto" />}
                {on && <span className="absolute right-1.5 top-1.5 flex size-5 animate-pop items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white">{ids.indexOf(p.retailer_id) + 1}</span>}
              </span>
              <span className="mt-1 block truncate text-[12.5px] font-medium">{p.name}</span>
              {p.price != null && <span className="block text-[12px] text-muted-foreground">{formatMoney(Number(p.price), p.currency)}</span>}
            </button>
          )
        })}
      </div>
      {!shown.length && <p className="py-6 text-center text-[13.5px] text-muted-foreground">Aucun produit de ce nom.</p>}
    </>
  )
}
