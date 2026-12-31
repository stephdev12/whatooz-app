'use client'

import { useEffect, useState } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/page'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'

interface Storefront {
  id: string
  label: string | null
  phone: string | null
  visible: boolean
  cart: boolean
}

/** What customers see of the catalog in WhatsApp, for each number. */
export function StorefrontDialog({ organizationId, open, onOpenChange }: { organizationId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [numbers, setNumbers] = useState<Storefront[] | null>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    if (!open) return
    setFailed('')
    void api('/api/whatsapp/catalog/storefront', organizationId).then((d) => setNumbers(d.numbers)).catch((e) => setFailed(e.message))
  }, [open, organizationId])

  const change = async (n: Storefront, patch: Partial<Pick<Storefront, 'visible' | 'cart'>>) => {
    const put = (next: Storefront) => setNumbers((all) => all?.map((x) => (x.id === n.id ? next : x)) ?? null)
    put({ ...n, ...patch })
    try {
      await api('/api/whatsapp/catalog/storefront', organizationId, { method: 'PATCH', body: { numberId: n.id, ...patch } })
    } catch (e: any) {
      put(n)
      notify.failed('Réglage refusé', e.message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Vitrine WhatsApp" description="Ce que vos clients voient dans la discussion.">
      {failed ? (
        <p className="text-[14px] text-muted-foreground">{failed}</p>
      ) : !numbers ? (
        <Skeleton className="h-32 rounded-2xl" />
      ) : !numbers.length ? (
        <p className="text-[14px] text-muted-foreground">Reliez d’abord un numéro WhatsApp.</p>
      ) : (
        <div className="space-y-5">
          {numbers.map((n) => (
            <section key={n.id}>
              {numbers.length > 1 && <h3 className="mb-2 text-[13px] text-muted-foreground">{n.label || formatPhone(n.phone ?? '')}</h3>}
              <div className="divide-y rounded-2xl bg-muted px-4">
                <Choice label="Icône boutique" hint="Sur votre profil et en haut de la discussion. Sans elle, les liens vers le catalogue ne s’ouvrent pas." checked={n.visible} onChange={(visible) => void change(n, { visible })} />
                <Choice label="Panier" hint="Le client choisit ses articles et envoie sa commande." checked={n.cart} onChange={(cart) => void change(n, { cart })} />
              </div>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  )
}

const Choice = ({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) => (
  <div className="flex items-center gap-4 py-3.5">
    <span className="min-w-0 flex-1">
      <span className="block text-[14.5px] font-medium">{label}</span>
      <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{hint}</span>
    </span>
    <Switch ariaLabel={label} checked={checked} onCheckedChange={onChange} />
  </div>
)
