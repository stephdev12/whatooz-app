'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Sparkles, Lock, ArrowRight } from 'lucide-react'
import { useOrganization } from '@/hooks/use-organization'
import { cn } from '@/lib/utils'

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
      <div className="absolute inset-0 z-[70] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 text-center shadow-2xl sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#fe5105]/10">
            <Lock className="h-6 w-6 text-[#fe5105]" />
          </div>
          <h2 className="mt-4 text-xl font-bold tracking-tight text-foreground">Votre essai gratuit est terminé</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Vos conversations et vos données sont conservées. Choisissez un forfait pour réactiver vos automatisations, campagnes et agents IA.
          </p>
          <Link
            href={BILLING}
            className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#fe5105] text-[15px] font-semibold text-white shadow-[0_8px_24px_-10px_rgba(254,81,5,0.7)] hover:bg-[#e94a04]"
          >
            Voir les forfaits <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="mt-3 text-xs text-muted-foreground">À partir de 5 000 FCFA / mois · Wave, Orange Money, MTN MoMo, carte</p>
        </div>
      </div>
    )
  }

  if (state.status === 'trialing' && state.daysLeft !== null && !compact) {
    const urgent = state.daysLeft <= 7
    return (
      <Link
        href={BILLING}
        className={cn(
          'flex items-center justify-center gap-2 px-4 py-2 text-center text-xs font-medium transition',
          urgent ? 'bg-[#fe5105] text-white hover:bg-[#e94a04]' : 'bg-[#fe5105]/10 text-[#c2410c] hover:bg-[#fe5105]/15 dark:text-[#ff8a50]'
        )}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">
          Essai gratuit : {state.daysLeft === 0 ? 'dernier jour' : `${state.daysLeft} jour${state.daysLeft > 1 ? 's' : ''} restant${state.daysLeft > 1 ? 's' : ''}`}
        </span>
        <span className="hidden font-semibold underline-offset-2 sm:inline">· Choisir un forfait</span>
      </Link>
    )
  }

  return null
}
