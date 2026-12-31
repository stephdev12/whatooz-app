'use client'

import { useEffect, useState } from 'react'
import { Check, ExternalLink } from 'lucide-react'
import { shopColor, Storefront, type Shop, type ShopProduct } from '@/components/shop/storefront'
import { Button, buttonClass } from '@/components/ui/button'
import { FileField } from '@/components/ui/file-field'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Card, Empty, Page, Skeleton } from '@/components/ui/page'
import { Textarea } from '@/components/ui/textarea'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { notify } from '@/lib/notify'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

const COLORS = ['#1a1a19', '#fe5105', '#22a05a', '#1f6feb', '#7a4fd6', '#d6336c', '#b8860b', '#0f8b8d']
const FIELDS = 'id, name, slug, logo_url, description, theme_color'
const slugOf = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40)

export default function ShopSettingsPage() {
  const { activeOrganization, refreshOrganizations } = useOrganization()
  const { isAdmin } = usePermissions()
  const id = activeOrganization?.id
  const [saved, setSaved] = useState<Shop | null>(null)
  const [shop, setShop] = useState<Shop | null>(null)
  const [products, setProducts] = useState<ShopProduct[]>([])
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) return
    const db = createClient()
    void Promise.all([
      db.from('organizations').select(FIELDS).eq('id', id).single(),
      db.from('meta_catalog_products').select('id, name, description, price, currency, image_url').eq('organization_id', id).gt('price', 0).order('name').limit(6),
    ]).then(([org, list]) => {
      if (org.error) return setFailed(true)
      setSaved(org.data)
      setShop(org.data)
      setProducts(list.data ?? [])
    })
  }, [id])

  if (failed) return <Page title="Boutique en ligne" back="/dashboard/settings"><Empty icon="warning" title="Boutique indisponible" action={<Button onClick={() => location.reload()}>Réessayer</Button>} /></Page>
  if (!shop || !saved) return <Page title="Boutique en ligne" back="/dashboard/settings"><Skeleton className="h-96 rounded-3xl" /></Page>

  const set = (patch: Partial<Shop>) => setShop({ ...shop, ...patch })
  const slug = slugOf(shop.slug).replace(/-$/, '')
  const changed = JSON.stringify({ ...shop, slug }) !== JSON.stringify(saved)
  const save = async () => {
    setBusy(true)
    const patch = { slug, logo_url: shop.logo_url || null, description: shop.description?.trim() || null, theme_color: shop.theme_color || null }
    const { data, error } = await createClient().from('organizations').update(patch).eq('id', shop.id).select(FIELDS).maybeSingle()
    setBusy(false)
    if (error || !data) return notify.failed(error?.code === '23505' ? 'Cette adresse est déjà prise.' : 'Non enregistré. Réessayez.')
    setSaved(data)
    setShop(data)
    void refreshOrganizations()
    notify.done('Boutique mise à jour')
  }
  const color = shopColor(shop.theme_color).background

  return (
    <Page
      title="Boutique en ligne"
      back="/dashboard/settings"
      actions={
        <>
          <a href={`/shop/${saved.slug}`} target="_blank" rel="noopener" className={buttonClass('ghost', 'default', 'max-sm:hidden')}>Voir<ExternalLink className="size-3.5" /></a>
          {isAdmin && <Button disabled={!changed || slug.length < 3} loading={busy} onClick={() => void save()}>Enregistrer</Button>}
        </>
      }
    >
      <div className="grid items-start gap-7 lg:grid-cols-[1fr_340px]">
        <fieldset disabled={!isAdmin}>
          <Card className="flex flex-col gap-6 p-5 sm:p-6">
            <Field label="Logo"><FileField kind="image" value={shop.logo_url} onChange={(url) => set({ logo_url: url || null })} className="w-32 [&>button:first-of-type]:size-32 [&_img]:size-32 [&_span]:hidden" /></Field>
            <Field label="Phrase d’accueil"><Textarea rows={2} maxLength={180} value={shop.description ?? ''} onChange={(e) => set({ description: e.target.value })} placeholder="Robes et accessoires, livrés à Douala en 24 h." /></Field>
            <div>
              <p className="mb-2.5 text-[13px] font-medium">Couleur</p>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Couleur">
                {COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => set({ theme_color: c })} style={{ background: c }} className="press flex size-10 items-center justify-center rounded-full text-white ring-1 ring-inset ring-foreground/10">
                    <Check className={cn('size-5 transition-[opacity,transform] duration-150', color === c ? 'opacity-100' : 'scale-50 opacity-0')} />
                  </button>
                ))}
                <label className={cn('press relative flex size-10 cursor-pointer items-center justify-center rounded-full bg-muted text-[18px]', !COLORS.includes(color) && 'ring-2 ring-ring ring-offset-2 ring-offset-card')} style={COLORS.includes(color) ? undefined : { background: color }}>
                  <span className="sr-only">Autre couleur</span>
                  {COLORS.includes(color) && <span aria-hidden>+</span>}
                  <input type="color" value={color} onChange={(e) => set({ theme_color: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" />
                </label>
              </div>
            </div>
            <Field label="Adresse" hint={slug !== saved.slug ? 'L’ancien lien ne marchera plus.' : undefined} error={slug.length < 3 ? 'Trois lettres au moins.' : null}>
              <span className="flex items-center rounded-xl bg-input pl-3.5 text-[14px] text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                {typeof location === 'undefined' ? '' : location.host}/shop/
                <Input value={shop.slug} onChange={(e) => set({ slug: slugOf(e.target.value) })} autoCapitalize="none" spellCheck={false} className="bg-transparent px-0.5 text-foreground focus:bg-transparent focus:ring-0" />
              </span>
            </Field>
          </Card>
        </fieldset>
        <div className="mx-auto w-full max-w-[340px] lg:sticky lg:top-6">
          <div className="h-[600px] overflow-y-auto rounded-[36px] bg-background shadow-float ring-[6px] ring-card no-scrollbar" aria-label="Aperçu de la boutique">
            <Storefront preview shop={shop} products={products} />
          </div>
        </div>
      </div>
    </Page>
  )
}
