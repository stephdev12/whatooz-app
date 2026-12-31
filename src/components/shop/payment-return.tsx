'use client'

import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'

type State = 'pending' | 'paid' | 'failed' | 'review'
const SAY: Record<State, { icon: 'hourglass' | 'success' | 'warning'; tone: 'amber' | 'green'; title: string; text: (shop: string) => string }> = {
  pending: { icon: 'hourglass', tone: 'amber', title: 'Nous attendons votre paiement', text: () => 'Validez-le sur votre téléphone si ce n’est pas fait. Cette page se met à jour toute seule.' },
  paid: { icon: 'success', tone: 'green', title: 'Paiement reçu, merci', text: (shop) => `${shop} prépare votre commande et vous écrit sur WhatsApp.` },
  failed: { icon: 'warning', tone: 'amber', title: 'Le paiement n’est pas passé', text: () => 'Rien n’a été débité par la boutique. Vous pouvez réessayer.' },
  review: { icon: 'hourglass', tone: 'amber', title: 'Paiement en vérification', text: (shop) => `Le montant reçu ne correspond pas à la commande. ${shop} revient vers vous.` },
}

/** Back from the payment page: says what really happened, as the server knows it. */
export function PaymentReturn({ shopId, shopName }: { shopId: string; shopName: string }) {
  const [sale, setSale] = useState<{ order: string; link: string } | null>(null)
  const [state, setState] = useState<State>('pending')

  useEffect(() => {
    if (!new URLSearchParams(location.search).has('paiement')) return
    try {
      const saved = JSON.parse(localStorage.getItem(`shop:${shopId}`) ?? 'null')
      if (saved?.order) setSale(saved)
    } catch {
      // Private browsing: the shop simply shows
    }
  }, [shopId])
  useEffect(() => {
    if (!sale || state !== 'pending') return
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const ask = async () => {
      const r = await fetch(`/api/checkout/status?order=${sale.order}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (r && r.state !== 'pending') return setState(r.state)
      if (++tries < 40) timer = setTimeout(ask, 4000)
    }
    void ask()
    return () => clearTimeout(timer)
  }, [sale, state])
  if (!sale) return null

  const say = SAY[state]
  const close = () => {
    if (state === 'paid') localStorage.removeItem(`shop:${shopId}`)
    history.replaceState(null, '', location.pathname)
    setSale(null)
    setState('pending')
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 p-5 backdrop-blur-md" role="status">
      <motion.div key={state} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', duration: 0.4, bounce: 0.15 }} className="flex w-full max-w-sm flex-col items-center rounded-3xl bg-card p-7 text-center shadow-float">
        <Icon name={say.icon} tone={say.tone} size={56} />
        <h2 className="mt-4 text-[20px] font-semibold">{say.title}</h2>
        <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{say.text(shopName)}</p>
        <div className="mt-6 flex w-full flex-col gap-2">
          {(state === 'pending' || state === 'failed') && <Button size="lg" onClick={() => { location.href = sale.link }}>Reprendre le paiement</Button>}
          <Button size="lg" variant={state === 'paid' ? 'default' : 'ghost'} onClick={close}>Retour à la boutique</Button>
        </div>
      </motion.div>
    </div>
  )
}
