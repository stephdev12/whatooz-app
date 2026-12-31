'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Card, Chip, Empty, List, Page, Row, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { Segmented } from '@/components/ui/segmented'
import { useAuth } from '@/hooks/use-auth'
import { isPlatformAdmin } from '@/lib/admin'
import { api } from '@/lib/api'
import { formatCompact, formatDay, formatMoney, formatPhone, formatWhen, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

type State = 'paid' | 'trial' | 'ended'
interface Space {
  id: string
  name: string
  logo_url: string | null
  created_at: string
  owner_name: string | null
  owner_email: string | null
  members: number
  numbers: number
  sales: number
  sales_30d: number
  paid_orders: number
  last_message_at: string | null
  state: State
  plan: string
  until: string | null
  monthly: number
}
interface Todo {
  type: 'withdrawal' | 'review' | 'plan'
  id: string
  title: string
  detail: string
  amount: number
  currency: string
}
type View = 'todo' | State | 'all'
const STATES: Record<State, { label: string; tone: 'green' | 'amber' | 'gray' }> = { paid: { label: 'Payant', tone: 'green' }, trial: { label: 'Essai', tone: 'amber' }, ended: { label: 'Terminé', tone: 'gray' } }
const METHODS: Record<string, string> = { MTN: 'MTN MoMo', Orange: 'Orange Money' }

const gap = (paid: unknown, due: number, currency: string) => (paid == null ? 'Montant non confirmé par SasPay' : `Reçu au lieu de ${formatMoney(due, currency)}`)

export default function AdminPage() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const allowed = isPlatformAdmin(user?.email)
  const [spaces, setSpaces] = useState<Space[] | null>(null)
  const [todos, setTodos] = useState<Todo[]>([])
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<View>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Space | null>(null)
  const [asking, setAsking] = useState<{ todo: Todo; accept: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [overview, money] = await Promise.all([api('/api/admin/overview'), api('/api/admin/money')])
      setSpaces(overview.spaces)
      setTodos([
        ...money.withdrawals.map((w: any) => ({ type: 'withdrawal', id: w.id, title: w.organizations?.name ?? 'Espace supprimé', detail: `Retrait vers ${METHODS[w.method] ?? w.method ?? 'mobile money'} ${formatPhone(w.destination_phone)}, ${formatWhen(w.created_at)}`, amount: Number(w.amount), currency: w.currency })),
        ...money.reviews.map((r: any) => ({ type: 'review', id: r.id, title: r.organizations?.name ?? 'Espace supprimé', detail: `${gap(r.metadata?.paid_amount, Number(r.orders?.total_amount ?? r.amount), r.currency)}, ${formatWhen(r.created_at)}`, amount: Number(r.metadata?.paid_amount ?? r.amount), currency: r.currency })),
        ...money.plans.map((p: any) => ({ type: 'plan', id: p.id, title: p.organizations?.name ?? 'Espace supprimé', detail: `Forfait ${p.plans?.name ?? ''}. ${gap(p.paid_amount, Number(p.amount), 'XOF')}, ${formatWhen(p.created_at)}`, amount: Number(p.paid_amount ?? p.amount), currency: 'XOF' })),
      ])
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    if (loading) return
    if (allowed) void load()
    else router.replace('/dashboard')
  }, [loading, allowed, load, router])

  const settle = async () => {
    if (!asking) return
    setBusy(true)
    try {
      await api('/api/admin/money', undefined, { body: { type: asking.todo.type, id: asking.todo.id, accept: asking.accept } })
      play(asking.accept ? 'success' : 'off')
      setTodos((all) => all.filter((t) => t.id !== asking.todo.id))
      setAsking(null)
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (loading || !allowed) return null
  const all = spaces ?? []
  const count = (s: State) => all.filter((x) => x.state === s).length
  const sum = (key: 'monthly' | 'sales' | 'sales_30d') => all.reduce((n, s) => n + Number(s[key]), 0)
  const q = query.trim().toLowerCase()
  const shown = all.filter((s) => (view === 'all' || s.state === view) && (!q || [s.name, s.owner_name, s.owner_email].some((v) => v?.toLowerCase().includes(q))))
  const withdrawal = asking?.todo.type === 'withdrawal'
  const plan = asking?.todo.type === 'plan'

  return (
    <Page title="Administration" back="/dashboard/settings">
      {failed ? (
        <Empty icon="warning" title="Chiffres indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !spaces ? (
        <SkeletonList rows={6} />
      ) : (
        <>
          <div className="stagger mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Revenu mensuel', value: `${formatCompact(sum('monthly'))} FCFA`, detail: plural(count('paid'), 'espace payant', 'espaces payants') },
              { label: 'Ventes, 30 jours', value: `${formatCompact(sum('sales_30d'))} FCFA`, detail: `${formatCompact(sum('sales'))} FCFA en tout` },
              { label: 'Espaces', value: String(all.length), detail: `${count('trial')} en essai` },
              { label: 'À traiter', value: String(todos.length), detail: todos.length ? `${formatCompact(todos.reduce((n, t) => n + t.amount, 0))} FCFA` : 'Rien en attente' },
            ].map((f) => (
              <Card key={f.label} className="rounded-3xl p-5">
                <p className="text-[13px] text-muted-foreground">{f.label}</p>
                <p className="mt-2 whitespace-nowrap text-[20px] font-semibold leading-none tracking-tight tabular-nums sm:text-[24px]">{f.value}</p>
                <p className="mt-2 text-[13px] text-muted-foreground">{f.detail}</p>
              </Card>
            ))}
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Segmented<View> label="Espaces" value={view} onChange={setView} options={[{ value: 'all', label: 'Tous' }, { value: 'paid', label: 'Payants' }, { value: 'trial', label: 'Essais' }, { value: 'ended', label: 'Terminés' }, { value: 'todo', label: 'À traiter', count: todos.length }]} />
            {view !== 'todo' && <SearchField value={query} onChange={setQuery} placeholder="Espace, nom, e-mail" className="ml-auto w-full sm:w-72" />}
          </div>

          {view === 'todo' ? (
            todos.length ? (
              <List footer="Envoyez l’argent d’abord, puis marquez le retrait comme payé. Un refus rend la somme au solde.">
                {todos.map((t) => (
                  <Row key={t.id} icon={t.type === 'withdrawal' ? 'wallet' : 'warning'} tone={t.type === 'withdrawal' ? 'blue' : 'amber'} title={t.title} detail={t.detail} className="max-sm:flex-wrap max-sm:gap-y-1.5">
                    <span className="flex items-center gap-1 max-sm:w-full max-sm:pl-[37px]">
                      <span className="mr-1 text-[14.5px] font-semibold tabular-nums max-sm:mr-auto">{formatMoney(t.amount, t.currency)}</span>
                      <Button size="sm" variant="ghost" onClick={() => setAsking({ todo: t, accept: false })}>{t.type === 'withdrawal' ? 'Refuser' : 'Classer'}</Button>
                      <Button size="sm" variant="secondary" onClick={() => setAsking({ todo: t, accept: true })}>{t.type === 'withdrawal' ? 'Payé' : t.type === 'plan' ? 'Activer' : 'Créditer'}</Button>
                    </span>
                  </Row>
                ))}
              </List>
            ) : (
              <Empty icon="success" tone="green" title="Tout est traité">Les retraits demandés et les paiements au mauvais montant arrivent ici.</Empty>
            )
          ) : shown.length ? (
            <List>
              {shown.map((s) => (
                <Row key={s.id} lead={<Avatar name={s.name} src={s.logo_url} size={40} />} title={s.name} detail={s.owner_email ?? undefined} onClick={() => setOpen(s)}>
                  <span className="text-[14px] tabular-nums text-muted-foreground max-sm:hidden">{Number(s.sales) ? formatMoney(Number(s.sales), 'XAF') : ''}</span>
                  <Chip tone={STATES[s.state].tone}>{s.state === 'paid' ? s.plan : STATES[s.state].label}</Chip>
                </Row>
              ))}
            </List>
          ) : (
            <Empty icon="search" title="Aucun espace" />
          )}
        </>
      )}

      <Dialog open={Boolean(open)} onOpenChange={() => setOpen(null)} title={open?.name ?? ''} description={open ? [open.owner_name, open.owner_email].filter(Boolean).join(', ') : undefined}>
        {open && (
          <dl className="divide-y text-[14.5px]">
            {[
              ['Forfait', open.state === 'ended' ? 'Aucun, essai ou forfait terminé' : `${open.plan}${open.state === 'trial' ? ', essai' : ''}${open.until ? `, jusqu’au ${formatDay(open.until)}` : ''}`],
              ['Ventes', `${formatMoney(Number(open.sales), 'XAF')}, ${plural(open.paid_orders, 'commande payée', 'commandes payées')}`],
              ['Équipe', plural(open.members, 'personne')],
              ['Numéros WhatsApp', String(open.numbers)],
              ['Dernier message', open.last_message_at ? formatWhen(open.last_message_at) : 'Aucun'],
              ['Créé', formatDay(open.created_at)],
            ].map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
          </dl>
        )}
      </Dialog>
      <Confirm
        open={Boolean(asking)}
        onOpenChange={() => setAsking(null)}
        title={!asking ? '' : withdrawal ? (asking.accept ? 'Retrait payé ?' : 'Refuser le retrait ?') : asking.accept ? (plan ? 'Activer le forfait ?' : 'Créditer la boutique ?') : 'Classer sans créditer ?'}
        description={!asking ? '' : `${asking.todo.title}, ${formatMoney(asking.todo.amount, asking.todo.currency)}. ${withdrawal ? (asking.accept ? 'Confirmez seulement si l’argent est déjà envoyé.' : 'La somme revient dans le solde de la boutique.') : plan ? (asking.accept ? 'Le forfait est ajouté pour 30 jours.' : 'Le forfait n’est pas ajouté. Pensez à rembourser.') : asking.accept ? 'La commande passe en payée, frais déduits.' : 'La commande redevient à payer. Pensez à rembourser le client.'}`}
        action={!asking ? '' : withdrawal ? (asking.accept ? 'Marquer payé' : 'Refuser') : asking.accept ? (plan ? 'Activer' : 'Créditer') : 'Classer'}
        danger={Boolean(asking && !asking.accept)}
        loading={busy}
        onConfirm={() => void settle()}
      />
    </Page>
  )
}
