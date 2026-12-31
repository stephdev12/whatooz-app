'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Card, Chip, Page, Skeleton } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatDay, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { INCLUDED, PLANS_CONFIG, PUBLIC_PLAN_CODES, TRIAL_DAYS, type PlanCode } from '@/lib/plans'

interface Status {
  locked: boolean
  status: 'trialing' | 'active' | 'expired' | 'canceled'
  planCode: PlanCode
  planName: string
  trialEndsAt?: string | null
  currentPeriodEnd?: string | null
  daysLeft: number | null
}

export default function BillingPage() {
  const { activeOrganization } = useOrganization()
  const { isAdmin } = usePermissions()
  const id = activeOrganization?.id
  const [status, setStatus] = useState<Status | null>(null)
  const [paying, setPaying] = useState<PlanCode | null>(null)

  const load = useCallback(() => (id ? api('/api/billing/status', id).then(setStatus, () => {}) : undefined), [id])
  useEffect(() => void load(), [load])

  // Back from the payment page: the server asks the provider, a few times if it takes a moment
  useEffect(() => {
    if (!id || new URLSearchParams(location.search).get('status') !== 'success') return
    history.replaceState(null, '', location.pathname)
    let live = true
    void (async () => {
      for (let i = 0; i < 8 && live; i++) {
        const r = await api('/api/billing/reconcile', id, { method: 'POST' }).catch(() => null)
        if (r?.paid) {
          notify.done('Paiement reçu', 'Votre forfait est actif.')
          return load()
        }
        if (r?.review) return void notify.info('Paiement en vérification', 'Nous vérifions le montant reçu, puis votre forfait est activé.')
        if (i === 0 && r?.pending) notify.info('Paiement en cours', 'Validez-le sur votre téléphone si ce n’est pas fait.')
        if (!r?.pending) return
        await new Promise((next) => setTimeout(next, 5000))
      }
    })()
    return () => {
      live = false
    }
  }, [id, load])

  const choose = async (code: PlanCode) => {
    setPaying(code)
    try {
      location.href = (await api('/api/checkout/subscription', id, { body: { planId: code } })).checkout_url
    } catch (e: any) {
      notify.failed(e.message)
      setPaying(null)
    }
  }
  const current = status?.status === 'active' ? status.planCode : null
  const days = status?.daysLeft ?? 0
  const priced = PUBLIC_PLAN_CODES.map((c) => PLANS_CONFIG[c]).filter((p) => p.priceFcfa !== 'custom')

  return (
    <Page title="Forfait" back="/dashboard/settings">
      {!status ? (
        <Skeleton className="mb-7 h-24 rounded-3xl" />
      ) : (
        <Card className="mb-7 rounded-3xl p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <Icon name="plan" tone={status.locked ? 'amber' : status.status === 'active' ? 'green' : 'orange'} size={34} />
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-semibold">{status.locked ? 'Votre essai est terminé' : status.status === 'trialing' ? 'Essai gratuit' : `Forfait ${status.planName}`}</p>
              <p className="mt-0.5 text-[13.5px] text-muted-foreground">
                {status.locked ? 'Vos données sont gardées. Choisissez un forfait pour reprendre.' : status.status === 'trialing' ? `Tout Growth, jusqu’au ${status.trialEndsAt ? formatDay(status.trialEndsAt) : ''}. Rien n’est prélevé ensuite.` : status.currentPeriodEnd ? `Jusqu’au ${formatDay(status.currentPeriodEnd)}. Renouvelez quand vous voulez, les jours restants s’ajoutent.` : 'Sans date de fin.'}
              </p>
            </div>
            {status.status === 'trialing' && <p className="shrink-0 text-right text-[13px] text-muted-foreground"><span className="block text-[26px] font-semibold leading-none tabular-nums text-foreground">{days}</span>{plural(days, 'jour').replace(/^\S+\s/, '')}</p>}
          </div>
          {status.status === 'trialing' && <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="grow-x h-full rounded-full bg-brand" style={{ width: `${Math.max(2, (days / TRIAL_DAYS) * 100)}%` }} /></div>}
        </Card>
      )}

      <div className="stagger grid gap-3 lg:grid-cols-3">
        {priced.map((p) => {
          const mine = current === p.code
          return (
            <Card key={p.code} className="flex flex-col rounded-3xl p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold">{p.name}</h2>
                {mine ? <Chip tone="green">Le vôtre</Chip> : p.popular && <Chip tone="brand">Conseillé</Chip>}
              </div>
              <p className="mt-1 text-[13.5px] text-muted-foreground">{p.tagline}</p>
              <p className="mt-5 text-[30px] font-semibold leading-none tracking-tight tabular-nums">{p.priceDisplay}</p>
              <p className="mt-1.5 text-[13px] text-muted-foreground">{p.period}</p>
              <ul className="mb-6 mt-5 flex flex-1 flex-col gap-2 text-[14px]">
                {p.highlights.map((h) => <li key={h} className="flex items-start gap-2.5"><Check className="mt-[3px] size-4 shrink-0 text-muted-foreground" />{h}</li>)}
              </ul>
              {isAdmin && <Button size="lg" variant={(current ? mine : p.popular) ? 'default' : 'secondary'} loading={paying === p.code} disabled={paying !== null} onClick={() => void choose(p.code)}>{mine ? 'Renouveler' : `Choisir ${p.name}`}</Button>}
            </Card>
          )
        })}
      </div>
      <Card className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-3xl p-6">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[16px] font-semibold">{PLANS_CONFIG.enterprise.name}</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">{PLANS_CONFIG.enterprise.tagline}</p>
        </div>
        <a href="mailto:contact@onlice.com?subject=Whatooz%20Enterprise" className={buttonClass('secondary', 'lg')}>Nous écrire</a>
      </Card>

      <section className="mt-9 px-1">
        <h2 className="text-[14px] font-semibold">Dans tous les forfaits</h2>
        <ul className="mt-3 grid gap-x-6 gap-y-2 text-[14px] text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
          {INCLUDED.map((i) => <li key={i} className="flex items-center gap-2.5"><Check className="size-4 shrink-0" />{i}</li>)}
        </ul>
        <p className="mt-6 text-[13px] text-muted-foreground">Paiement mois par mois, par mobile money ou carte. Sans engagement{isAdmin ? '.' : ', par un administrateur de l’espace.'}</p>
      </section>
    </Page>
  )
}
