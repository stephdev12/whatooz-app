'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, Sparkles, Lock, ShieldCheck, ChevronDown, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { PLANS_CONFIG, PUBLIC_PLAN_CODES, TRIAL_DAYS, type PlanCode, type PlanDefinition } from '@/lib/plans'
import { cn } from '@/lib/utils'

type Status = {
  locked: boolean
  status: 'trialing' | 'active' | 'expired' | 'canceled'
  planCode: PlanCode
  planName: string
  trialEndsAt?: string | null
  currentPeriodEnd?: string | null
  daysLeft: number | null
}

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''

const num = (n: number) => (n >= 9999 ? 'Illimité' : n.toLocaleString('fr-FR'))

/** Comparison rows: [label, value getter] */
const ROWS: Array<[string, (p: PlanDefinition) => string | boolean]> = [
  ['Numéros WhatsApp', (p) => num(p.limits.whatsappNumbers)],
  ['Utilisateurs', (p) => num(p.limits.users)],
  ['Agents IA', (p) => num(p.limits.aiAgents)],
  ['Automatisations actives', (p) => num(p.limits.activeAutomations)],
  ['Boîte de réception partagée', (p) => p.features.inbox],
  ['Catalogue, commandes & paiements', (p) => p.features.catalogAndOrders],
  ['Templates & Flows WhatsApp', (p) => p.features.metaTemplatesAndFlows],
  ['Campagnes de diffusion', (p) => (p.features.campaigns === 'advanced' ? 'Avancées' : p.features.campaigns === 'basic' ? 'Simples' : false)],
  ['Campagnes programmées', (p) => p.features.scheduledCampaigns],
  ['Google Sheets, Telegram, API', (p) => (p.features.externalIntegrations === 'multiple' ? 'Illimitées' : p.features.externalIntegrations === 'single' ? '1 intégration' : false)],
  ['IA avec outils & connexions', (p) => p.features.aiToolsAndConnections],
  ['Routage multi-modèles IA', (p) => p.features.multiModelRouting],
  ['Statistiques avancées', (p) => p.features.advancedAnalytics],
  ['Support prioritaire', (p) => p.features.prioritySupport],
  ['Account manager & SLA', (p) => p.features.dedicatedManagerSla],
]

export default function BillingPage() {
  const { activeOrganization } = useOrganization()
  const { isAdmin } = usePermissions()
  const [status, setStatus] = useState<Status | null>(null)
  const [processing, setProcessing] = useState<PlanCode | null>(null)
  const [showCompare, setShowCompare] = useState(false)

  const load = useCallback(async () => {
    if (!activeOrganization) return
    const headers = { 'x-organization-id': activeOrganization.id }
    // Back from SasPay: confirm the payment server-side right away
    if (new URLSearchParams(window.location.search).get('status') === 'success') {
      const r = await fetch('/api/billing/reconcile', { method: 'POST', headers }).then((x) => x.json()).catch(() => null)
      window.history.replaceState(null, '', window.location.pathname)
      if (r?.paid) toast.success('Paiement confirmé, votre forfait est actif !')
      else if (r?.pending) toast.info('Paiement en cours de confirmation…')
    }
    const s = await fetch('/api/billing/status', { headers, cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
    setStatus(s)
  }, [activeOrganization])

  useEffect(() => {
    load()
  }, [load])

  async function choose(code: PlanCode) {
    if (code === 'enterprise') {
      window.open('https://wa.me/?text=' + encodeURIComponent('Bonjour, je souhaite un devis Whatooz Enterprise.'), '_blank')
      return
    }
    setProcessing(code)
    try {
      const res = await fetch('/api/checkout/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-organization-id': activeOrganization!.id },
        body: JSON.stringify({ planId: code }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Paiement indisponible pour le moment')
      window.location.href = data.checkout_url
    } catch (e: any) {
      toast.error(e.message)
      setProcessing(null)
    }
  }

  const plans = PUBLIC_PLAN_CODES.map((c) => PLANS_CONFIG[c])
  const current = status?.status === 'active' ? status.planCode : null

  return (
    <div className="mx-auto w-full max-w-6xl">
      {/* Status */}
      <div className="rounded-3xl border border-border bg-card p-5 sm:p-6">
        {!status ? (
          <div className="h-12 animate-pulse rounded-xl bg-muted/60" />
        ) : status.locked ? (
          <StatusLine icon={<Lock className="h-5 w-5 text-[#fe5105]" />} title="Essai terminé" text="Choisissez un forfait pour réactiver vos automatisations. Vos données sont conservées." />
        ) : status.status === 'trialing' ? (
          <StatusLine
            icon={<Sparkles className="h-5 w-5 text-[#fe5105]" />}
            title={`Essai gratuit · ${status.daysLeft ?? 0} jour${(status.daysLeft ?? 0) > 1 ? 's' : ''} restant${(status.daysLeft ?? 0) > 1 ? 's' : ''}`}
            text={`Toutes les fonctionnalités Growth jusqu’au ${fmtDate(status.trialEndsAt)}. Aucun prélèvement automatique.`}
            progress={Math.min(100, Math.max(0, 100 - ((status.daysLeft ?? 0) / TRIAL_DAYS) * 100))}
          />
        ) : (
          <StatusLine
            icon={<ShieldCheck className="h-5 w-5 text-emerald-500" />}
            title={`Forfait ${status.planName}`}
            text={`Actif jusqu’au ${fmtDate(status.currentPeriodEnd)}. Renouvelez à tout moment : les jours restants sont conservés.`}
          />
        )}
      </div>

      <div className="mt-8 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Des forfaits simples, en FCFA</h1>
        <p className="mt-2 text-sm text-muted-foreground">Paiement mensuel par Wave, Orange Money, MTN MoMo ou carte. Sans engagement.</p>
      </div>

      {/* Plans */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {plans.map((p) => {
          const isCurrent = current === p.code
          return (
            <div
              key={p.code}
              className={cn(
                'relative flex flex-col rounded-3xl border bg-card p-5 sm:p-6',
                p.popular ? 'border-[#fe5105] shadow-[0_20px_50px_-30px_rgba(254,81,5,0.6)]' : 'border-border'
              )}
            >
              {p.popular && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#fe5105] px-3 py-1 text-[11px] font-semibold text-white">
                  Le plus choisi
                </span>
              )}
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-foreground">{p.name}</h3>
                {isCurrent && <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Actuel</span>}
              </div>
              <p className="mt-1 min-h-[40px] text-xs leading-relaxed text-muted-foreground">{p.tagline}</p>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold tracking-tight text-foreground">{p.priceDisplay}</span>
                {typeof p.priceFcfa === 'number' && <span className="text-sm text-muted-foreground">{p.period}</span>}
              </div>
              <button
                onClick={() => choose(p.code)}
                disabled={!isAdmin || processing !== null}
                className={cn(
                  'mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition active:scale-[0.98] disabled:opacity-60',
                  p.popular ? 'bg-[#fe5105] text-white hover:bg-[#e94a04]' : 'border border-border bg-background text-foreground hover:bg-muted'
                )}
              >
                {processing === p.code && <Loader2 className="h-4 w-4 animate-spin" />}
                {p.code === 'enterprise' ? (
                  <><MessageCircle className="h-4 w-4" /> Demander un devis</>
                ) : isCurrent ? 'Renouveler' : 'Choisir ' + p.name}
              </button>
              <ul className="mt-5 space-y-2.5">
                {p.highlights.slice(0, 7).map((h) => (
                  <li key={h} className="flex gap-2 text-[13px] leading-snug text-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    {h}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      {!isAdmin && <p className="mt-4 text-center text-xs text-muted-foreground">Seuls les administrateurs peuvent changer de forfait.</p>}

      {/* Comparison */}
      <button
        onClick={() => setShowCompare((v) => !v)}
        className="mx-auto mt-8 flex items-center gap-1.5 text-sm font-semibold text-foreground"
      >
        Comparer toutes les fonctionnalités
        <ChevronDown className={cn('h-4 w-4 transition', showCompare && 'rotate-180')} />
      </button>
      {showCompare && (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="sticky left-0 bg-muted/50 px-4 py-3 text-xs font-semibold text-muted-foreground">Fonctionnalité</th>
                {plans.map((p) => (
                  <th key={p.code} className="px-4 py-3 text-center text-xs font-semibold text-foreground">{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([label, get]) => (
                <tr key={label} className="border-t border-border">
                  <td className="sticky left-0 bg-card px-4 py-3 text-xs text-foreground">{label}</td>
                  {plans.map((p) => {
                    const v = get(p)
                    return (
                      <td key={p.code} className="px-4 py-3 text-center text-xs">
                        {v === true ? <Check className="mx-auto h-4 w-4 text-emerald-500" /> : v === false ? <span className="text-muted-foreground">—</span> : <span className="font-medium text-foreground">{v}</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function StatusLine({ icon, title, text, progress }: { icon: React.ReactNode; title: string; text: string; progress?: number }) {
  return (
    <div className="flex items-start gap-4">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-muted">{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-foreground">{title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
        {progress !== undefined && (
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-[#fe5105]" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
    </div>
  )
}
