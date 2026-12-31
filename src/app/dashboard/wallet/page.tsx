'use client'

import { useCallback, useEffect, useState } from 'react'
import { WithdrawDialog } from '@/components/sales/withdraw'
import { nameOf, phoneOf } from '@/components/sales/order'
import { SECTIONS } from '@/components/shell/nav'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Card, Chip, Empty, List, Page, Row, Skeleton, SkeletonList } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { currencyLabel, formatDateTime, formatMoney, formatNumber, formatPhone } from '@/lib/format'
import { createClient } from '@/lib/supabase/client'

interface Movement {
  id: string
  type: string
  amount: number
  direction: 'CREDIT' | 'DEBIT'
  status: string
  reference_type: string | null
  reference_id: string | null
  created_at: string
  metadata: { gross_amount?: number; fee_amount?: number } | null
  /** Customer of the sale, or number of the withdrawal */
  who?: string
  why?: string | null
}
interface Wallet {
  id: string
  available_balance: number
  pending_balance: number | null
  currency: string | null
}
type Filter = 'all' | 'CREDIT' | 'DEBIT'
const PAGE = 40

export default function WalletPage() {
  const { activeOrganization } = useOrganization()
  const { isAdmin } = usePermissions()
  const organizationId = activeOrganization?.id
  const [wallet, setWallet] = useState<Wallet | null | undefined>()
  const [items, setItems] = useState<Movement[] | null>(null)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [withdrawing, setWithdrawing] = useState(false)

  const page = useCallback(
    async (walletId: string, from: number): Promise<Movement[]> => {
      const db = createClient()
      let request = db.from('wallet_transactions').select('id, type, amount, direction, status, reference_type, reference_id, created_at, metadata').eq('wallet_id', walletId).order('created_at', { ascending: false }).order('id').range(from, from + PAGE - 1)
      if (filter !== 'all') request = request.eq('direction', filter)
      const { data, error } = await request
      if (error) throw error
      const ids = (type: string) => data.filter((m) => m.reference_type === type && m.reference_id).map((m) => m.reference_id)
      const [orders, withdrawals] = await Promise.all([
        ids('order').length ? db.from('orders').select('id, customer_phone, metadata, contacts(name, phone)').in('id', ids('order')) : { data: [] },
        ids('withdrawal').length ? db.from('withdrawals').select('id, destination_phone, failure_reason').in('id', ids('withdrawal')) : { data: [] },
      ])
      const about = new Map<string, Pick<Movement, 'who' | 'why'>>()
      for (const o of (orders.data ?? []) as any[]) about.set(o.id, { who: nameOf(o) || formatPhone(phoneOf(o)) })
      for (const w of (withdrawals.data ?? []) as any[]) about.set(w.id, { who: formatPhone(w.destination_phone), why: w.failure_reason })
      return data.map((m) => ({ ...m, ...about.get(m.reference_id) }))
    },
    [filter]
  )
  const load = useCallback(async () => {
    if (!organizationId) return
    setFailed(false)
    try {
      const { data, error } = await createClient().from('wallets').select('id, available_balance, pending_balance, currency').eq('organization_id', organizationId).maybeSingle()
      if (error) throw error
      setWallet(data)
      const list = data ? await page(data.id, 0) : []
      setItems(list)
      setMore(list.length === PAGE)
    } catch {
      setFailed(true)
    }
  }, [organizationId, page])
  useEffect(() => void load(), [load])

  const next = async () => {
    const list = await page(wallet!.id, items!.length).catch(() => null)
    if (!list) return
    setItems((all) => [...all!, ...list.filter((m) => !all!.some((x) => x.id === m.id))])
    setMore(list.length === PAGE)
  }

  const balance = Number(wallet?.available_balance ?? 0)
  const pending = Number(wallet?.pending_balance ?? 0)
  return (
    <Page title={SECTIONS.sales.label} tabs={[...SECTIONS.sales.tabs]} tab="wallet">
      {failed ? (
        <Empty icon="warning" title="Solde indisponible" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : (
        <>
          <Card className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-5 rounded-3xl p-6 sm:p-7">
            <div>
              <p className="text-[13.5px] text-muted-foreground">Disponible</p>
              {wallet === undefined ? <Skeleton className="mt-2 h-11 w-52" /> : (
                <p className="mt-1 text-[40px] font-semibold leading-none tracking-tight tabular-nums sm:text-[46px]">
                  {formatNumber(balance)} <span className="text-[18px] font-medium tracking-normal text-muted-foreground">{currencyLabel(wallet?.currency)}</span>
                </p>
              )}
              {pending > 0 && <p className="mt-3 flex items-center gap-1.5 text-[13.5px] text-muted-foreground"><Icon name="hourglass" size={17} />{formatMoney(pending, wallet?.currency)} en cours de retrait</p>}
            </div>
            {isAdmin && wallet !== undefined && <Button disabled={balance < 1000} onClick={() => setWithdrawing(true)} className="max-sm:w-full">Retirer</Button>}
          </Card>

          {!items ? (
            <SkeletonList rows={6} />
          ) : !items.length && filter === 'all' ? (
            <Empty icon="wallet" tone="green" title="Rien encore">Chaque commande payée en ligne arrive ici, moins 2,5 % de frais.</Empty>
          ) : (
            <>
              <div className="mb-3"><Segmented label="Mouvements" options={[{ value: 'all', label: 'Tout' }, { value: 'CREDIT', label: 'Entrées' }, { value: 'DEBIT', label: 'Retraits' }]} value={filter} onChange={(f) => { setFilter(f); setItems(null) }} /></div>
              <List footer="2,5 % de frais sur chaque paiement en ligne.">
                {items.map((m) => <Line key={m.id} movement={m} currency={wallet?.currency} />)}
                {!items.length && <p className="py-14 text-center text-[14px] text-muted-foreground">{filter === 'DEBIT' ? 'Aucun retrait.' : 'Aucune entrée.'}</p>}
              </List>
              {more && <div className="flex justify-center"><Button variant="secondary" onClick={() => void next()}>Afficher la suite</Button></div>}
            </>
          )}
        </>
      )}
      <WithdrawDialog open={withdrawing} onOpenChange={setWithdrawing} organizationId={organizationId} balance={balance} currency={wallet?.currency} onDone={load} />
    </Page>
  )
}

function Line({ movement: m, currency }: { movement: Movement; currency?: string | null }) {
  const credit = m.direction === 'CREDIT'
  const back = m.type === 'REFUND'
  const refused = m.type === 'WITHDRAWAL' && m.status === 'FAILED'
  const title = back ? 'Retrait remboursé' : m.type === 'WITHDRAWAL' ? 'Retrait' : m.who || 'Vente'
  const detail = [
    formatDateTime(m.created_at),
    m.type === 'WITHDRAWAL' && m.who,
    refused && m.why,
    m.metadata?.fee_amount && `frais ${formatMoney(m.metadata.fee_amount, currency)}`,
  ].filter(Boolean).join(' · ')
  return (
    <Row
      icon={back ? 'undo' : credit ? 'receipt' : 'send'}
      tone={back ? 'gray' : credit ? 'green' : 'blue'}
      title={title}
      detail={detail}
      href={m.reference_type === 'order' && m.reference_id ? `/dashboard/orders?id=${m.reference_id}` : undefined}
      chevron={false}
    >
      {m.type === 'WITHDRAWAL' && m.status !== 'COMPLETED' && <Chip tone={refused ? 'red' : 'amber'}>{refused ? 'Refusé' : 'En cours'}</Chip>}
      <span className={`shrink-0 text-[14.5px] font-semibold tabular-nums ${credit ? 'text-success' : refused ? 'text-muted-foreground line-through' : ''}`}>{credit ? '+' : '−'} {formatMoney(Number(m.amount), currency)}</span>
    </Row>
  )
}
