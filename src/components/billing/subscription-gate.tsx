'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { buttonClass } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { useOrganization } from '@/hooks/use-organization'

type State = {
  locked: boolean
  status: 'trialing' | 'active' | 'expired' | 'canceled'
  planName: string
  daysLeft: number | null
}

const BILLING = '/dashboard/settings/billing'

/** Trial countdown banner + paywall when the trial ended without a paid plan. */
export function SubscriptionGate({ compact = false }: { compact?: boolean }) {
  const { activeOrganization } = useOrganization()
  const pathname = usePathname()
  const [state, setState] = useState<State | null>(null)

  useEffect(() => {
    if (!activeOrganization) return
    let cancelled = false
    fetch('/api/billing/status', { headers: { 'x-organization-id': activeOrganization.id }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => !cancelled && setState(s))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activeOrganization, pathname])

  if (!state) return null
  const onBillingPages = pathname?.startsWith('/dashboard/settings')

  if (state.locked && !onBillingPages) {
    return (
      <div className="absolute inset-0 z-[45] flex items-center justify-center bg-background/80 p-5 backdrop-blur-md">
        <div className="w-full max-w-sm animate-pop rounded-3xl bg-popover p-7 text-center shadow-float">
          <Icon name="plan" tone="amber" size={44} className="mx-auto" />
          <h2 className="mt-4 text-[20px] font-semibold">Votre essai est terminé</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
            Vos conversations sont conservées. Choisissez un forfait pour relancer vos envois et vos automatisations.
          </p>
          <Link href={BILLING} className={buttonClass('default', 'lg', 'mt-6 w-full')}>
            Voir les forfaits
          </Link>
          <p className="mt-3 text-[12.5px] text-muted-foreground">Dès 5 000 FCFA par mois</p>
        </div>
      </div>
    )
  }

  if (state.status === 'trialing' && state.daysLeft !== null && !compact) {
    const days = state.daysLeft
    return (
      <Link href={BILLING} className="flex items-center justify-center gap-2 px-4 pt-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
        <Icon name="plan" tone="amber" size={17} />
        <span>
          Essai gratuit, <span className="font-semibold text-foreground">{days === 0 ? 'dernier jour' : `encore ${days} jour${days > 1 ? 's' : ''}`}</span>
        </span>
      </Link>
    )
  }

  return null
}
