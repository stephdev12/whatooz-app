'use client'

import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Minus, Plus } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Dialog, Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { formatMoney, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'

export interface Shop {
  id: string
  name: string
  slug: string
  logo_url: string | null
  description: string | null
  theme_color: string | null
  phone?: string | null
}
export interface ShopProduct {
  id: string
  name: string | null
  description: string | null
  price: number
  currency: string | null
  image_url: string | null
}
const SPRING = { type: 'spring', duration: 0.36, bounce: 0 } as const

/** The shop's colour, with the text that reads on it. */
export function shopColor(value?: string | null) {
  const color = /^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : '#1a1a19'
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return { background: color, color: 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff' }
}

/** Public shop. `preview`: same page, drawn small in the settings, where nothing can be ordered. */
export function Storefront({ shop, products, preview }: { shop: Shop; products: ShopProduct[]; preview?: boolean }) {
  const [cart, setCart] = useState<Record<string, number>>({})
  const [open, setOpen] = useState<ShopProduct | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const accent = shopColor(shop.theme_color)
  const lines = useMemo(() => products.filter((p) => cart[p.id]).map((p) => ({ ...p, quantity: cart[p.id] })), [cart, products])
  const count = lines.reduce((n, l) => n + l.quantity, 0)
  const total = lines.reduce((n, l) => n + l.quantity * Number(l.price), 0)
  const currency = lines[0]?.currency ?? products[0]?.currency
  const set = (id: string, quantity: number) => !preview && setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(999, quantity)) }))

  return (
    <div className={cn('mx-auto w-full max-w-5xl px-4 sm:px-6', preview ? 'pb-6 pt-7' : 'pb-32 pt-10 sm:pt-14')}>
      <header className="mb-8 flex flex-col items-center text-center">
        <Avatar name={shop.name} src={shop.logo_url} size={preview ? 60 : 76} className="rounded-3xl" />
        <h1 className="mt-4 text-[24px] font-semibold leading-tight sm:text-[28px]">{shop.name}</h1>
        {shop.description && <p className="mt-1.5 max-w-md text-[14.5px] leading-relaxed text-muted-foreground">{shop.description}</p>}
      </header>

      {products.length ? (
        <div className={cn('stagger grid grid-cols-2 gap-3', !preview && 'sm:grid-cols-3 sm:gap-4 lg:grid-cols-4')}>
          {products.map((p) => (
            <article key={p.id} className="overflow-hidden rounded-3xl bg-card p-1.5 shadow-card">
              <button type="button" tabIndex={preview ? -1 : undefined} onClick={() => !preview && setOpen(p)} className="group flex aspect-square w-full items-center justify-center overflow-hidden rounded-[19px] bg-muted text-muted-foreground" aria-label={p.name ?? 'Produit'}>
                {p.image_url ? <img src={p.image_url} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" /> : <Icon name="product" size={34} />}
              </button>
              <div className="flex items-end gap-1 px-2 pb-1.5 pt-2.5">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-sans text-[14px] font-medium tracking-normal">{p.name}</h2>
                  <p className="truncate text-[13px] tabular-nums text-muted-foreground">{formatMoney(Number(p.price), p.currency)}</p>
                </div>
                <AddButton quantity={cart[p.id] ?? 0} accent={accent} label={p.name ?? 'produit'} disabled={preview} onAdd={() => set(p.id, (cart[p.id] ?? 0) + 1)} />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="py-16 text-center text-[14.5px] text-muted-foreground">Les produits arrivent bientôt.</p>
      )}

      <AnimatePresence>
        {count > 0 && (
          <motion.div key="cart" initial={{ y: 90 }} animate={{ y: 0 }} exit={{ y: 90 }} transition={SPRING} className="fixed inset-x-0 bottom-0 z-40 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => setCartOpen(true)} style={accent} className="press flex h-14 w-full max-w-md items-center gap-3 rounded-full px-5 text-[15px] font-semibold shadow-float">
              <Icon name="cart" size={22} />
              <span>Voir le panier</span>
              <span className="ml-auto tabular-nums">{formatMoney(total, currency)}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Dialog
        open={Boolean(open)}
        onOpenChange={() => setOpen(null)}
        title={open?.name ?? ''}
        description={open ? formatMoney(Number(open.price), open.currency) : undefined}
        footer={<button type="button" style={accent} onClick={() => { set(open!.id, (cart[open!.id] ?? 0) + 1); setOpen(null) }} className="press h-12 w-full rounded-full text-[15px] font-semibold">Ajouter au panier</button>}
      >
        {open?.image_url && <img src={open.image_url} alt="" className="max-h-96 w-full rounded-2xl bg-muted object-contain" />}
        {open?.description && <p className="mt-4 whitespace-pre-line text-[14.5px] leading-relaxed">{open.description}</p>}
      </Dialog>
      <Cart open={cartOpen} onOpenChange={setCartOpen} shop={shop} lines={lines} total={total} count={count} currency={currency} accent={accent} onQuantity={set} />
    </div>
  )
}

function AddButton({ quantity, accent, label, disabled, onAdd }: { quantity: number; accent: React.CSSProperties; label: string; disabled?: boolean; onAdd: () => void }) {
  return (
    <button type="button" tabIndex={disabled ? -1 : undefined} aria-label={`Ajouter ${label}`} onClick={onAdd} style={accent} className="press relative flex size-9 shrink-0 items-center justify-center rounded-full after:absolute after:-inset-1.5">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={quantity} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={{ duration: 0.14 }} className="text-[14px] font-semibold tabular-nums">
          {quantity || <Plus className="size-[18px]" />}
        </motion.span>
      </AnimatePresence>
    </button>
  )
}

type Line = ShopProduct & { quantity: number }

function Cart({ open, onOpenChange, shop, lines, total, count, currency, accent, onQuantity }: { open: boolean; onOpenChange: (open: boolean) => void; shop: Shop; lines: Line[]; total: number; count: number; currency?: string | null; accent: React.CSSProperties; onQuantity: (id: string, quantity: number) => void }) {
  const [asking, setAsking] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState<'online' | 'whatsapp' | null>(null)
  const ready = name.trim() && phone.replace(/\D/g, '').length >= 8

  const order = async (way: 'online' | 'whatsapp') => {
    setBusy(way)
    try {
      const response = await fetch(way === 'online' ? '/api/checkout' : '/api/checkout/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organization_id: shop.id, items: lines.map((l) => ({ id: l.id, quantity: l.quantity })), customer: { name, phone } }),
      }).catch(() => null)
      const data = await response?.json().catch(() => null)
      if (!response?.ok) throw new Error(data?.error || 'Connexion perdue. Réessayez.')
      if (way === 'online') {
        localStorage.setItem(`shop:${shop.id}`, JSON.stringify({ order: data.order_id, link: data.checkout_url }))
        location.href = data.checkout_url
        return
      }
      const text = [`Bonjour, je souhaite commander :`, '', ...lines.map((l) => `${l.quantity} × ${l.name}`), '', `Total : ${formatMoney(data.total, data.currency)}`, `Commande ${String(data.order_id).slice(0, 8).toUpperCase()}`].join('\n')
      location.href = `https://wa.me/${shop.phone!.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(null)
    }
  }

  return (
    <Sheet
      open={open && count > 0}
      onOpenChange={(o) => { onOpenChange(o); if (!o) setAsking(false) }}
      title={asking ? 'Vos coordonnées' : 'Votre panier'}
      description={plural(count, 'article')}
      footer={
        asking ? (
          <div className="flex w-full flex-col gap-2">
            <button type="button" disabled={!ready || busy !== null} onClick={() => void order('online')} style={accent} className="press h-12 w-full rounded-full text-[15px] font-semibold disabled:opacity-45">{busy === 'online' ? 'Un instant…' : `Payer ${formatMoney(total, currency)}`}</button>
            {shop.phone && <Button variant="ghost" size="lg" disabled={!ready} loading={busy === 'whatsapp'} onClick={() => void order('whatsapp')}><Icon name="chat" tone="green" size={20} />Commander sur WhatsApp</Button>}
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} style={accent} className="press flex h-12 w-full items-center justify-between rounded-full px-5 text-[15px] font-semibold"><span>Commander</span><span className="tabular-nums">{formatMoney(total, currency)}</span></button>
        )
      }
    >
      {asking ? (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (ready) void order('online') }}>
          <Field label="Nom"><Input autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Numéro WhatsApp" hint={`${shop.name} vous écrit ici pour la suite.`}><Input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+237 6 90 00 00 00" /></Field>
          <button type="submit" hidden />
          <button type="button" onClick={() => setAsking(false)} className="press w-fit rounded-full py-1.5 text-[13.5px] text-muted-foreground hover:text-foreground">Revoir le panier</button>
        </form>
      ) : (
        <ul className="divide-y divide-border">
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.li key={l.id} layout exit={{ opacity: 0, height: 0 }} transition={SPRING} className="flex items-center gap-3 overflow-hidden py-3">
                {l.image_url ? <img src={l.image_url} alt="" className="size-14 rounded-2xl bg-muted object-cover" /> : <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><Icon name="product" size={24} /></span>}
                <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-medium">{l.name}</span><span className="block text-[13px] tabular-nums text-muted-foreground">{formatMoney(Number(l.price) * l.quantity, l.currency)}</span></span>
                <span className="flex items-center rounded-full bg-muted">
                  <button type="button" aria-label={`Un ${l.name} de moins`} onClick={() => onQuantity(l.id, l.quantity - 1)} className="press flex size-10 items-center justify-center rounded-full"><Minus className="size-4" /></button>
                  <span className="min-w-5 text-center text-[14px] font-semibold tabular-nums">{l.quantity}</span>
                  <button type="button" aria-label={`Un ${l.name} de plus`} onClick={() => onQuantity(l.id, l.quantity + 1)} className="press flex size-10 items-center justify-center rounded-full"><Plus className="size-4" /></button>
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </Sheet>
  )
}
