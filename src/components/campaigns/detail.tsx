'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal } from 'lucide-react'
import { templateTitle } from '@/components/inbox/template-picker'
import { TemplateMessage } from '@/components/templates/message'
import { Button } from '@/components/ui/button'
import { Confirm, Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Skeleton } from '@/components/ui/page'
import { api } from '@/lib/api'
import { formatNumber, formatPhone, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { audienceText, scheduleText, share, whenText, type Campaign, type TagOption } from './shared'

interface Failure { error: string | null; name?: string | null; phone?: string | null }

/** One campaign: where it stands, what customers did with it, and what can still be changed. */
export function CampaignDetail({ campaign, organization, tags, componentsFor, canEdit, onClose, onChange }: {
  campaign: Campaign | null
  organization: { id: string; name: string }
  tags: TagOption[]
  componentsFor: (name?: string, language?: string) => any[] | undefined
  canEdit: boolean
  onClose: () => void
  onChange: (campaign: Campaign | null, id: string) => void
}) {
  const router = useRouter()
  // Kept while the sheet slides away
  const [last, setLast] = useState(campaign)
  if (campaign && campaign !== last) setLast(campaign)
  const c = campaign ?? last
  const [failures, setFailures] = useState<Failure[] | null>(null)
  const [asking, setAsking] = useState<'send' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const id = campaign?.id
  const running = campaign?.status === 'sending'

  const refresh = useCallback(async () => {
    if (!id) return
    const data = await api(`/api/whatsapp/campaigns/${id}`, organization.id).catch(() => null)
    if (!data) return
    setFailures(data.failures)
    onChange(data.campaign, id)
    return data.campaign as Campaign
  }, [id, onChange, organization.id])
  useEffect(() => {
    setFailures(null)
    void refresh()
  }, [refresh])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().then((now) => now?.status === 'completed' && play('success'))
    }, 2000)
    return () => clearInterval(timer)
  }, [refresh, running])

  const act = async (work: () => Promise<unknown>, done?: () => void) => {
    setBusy(true)
    try {
      await work()
      setAsking(null)
      done?.()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const sendNow = () => act(() => api(`/api/whatsapp/campaigns/${id}/dispatch`, organization.id, { method: 'POST' }), () => { play('send'); if (campaign) onChange({ ...campaign, status: 'sending', stats: {} }, campaign.id) })
  const stop = () => act(() => api(`/api/whatsapp/campaigns/${id}`, organization.id, { method: 'PATCH', body: { stop: true } }), () => { play('off'); void refresh(); notify.info('Programmation arrêtée', 'La diffusion est gardée en brouillon.') })
  const remove = () => act(() => api(`/api/whatsapp/campaigns/${id}`, organization.id, { method: 'DELETE' }), () => { onClose(); if (id) onChange(null, id) })

  if (!c) return null
  const s = c.stats ?? {}
  const { sent = 0, delivered = 0, read = 0, failed = 0, total } = s
  const components = componentsFor(c.message_payload?.templateName, c.message_payload?.templateLanguage)
  const waiting = c.status === 'draft' || c.status === 'scheduled' || c.status === 'paused'
  const weekly = c.message_payload?.scheduling
  const reasons = [...(failures ?? []).reduce((m, f) => m.set(f.error || 'Raison inconnue', [...(m.get(f.error || 'Raison inconnue') ?? []), f]), new Map<string, Failure[]>())]

  return (
    <>
      <Sheet
        open={Boolean(campaign)}
        onOpenChange={(open) => !open && onClose()}
        title={c.name}
        description={c.status === 'draft' ? 'Brouillon' : c.status === 'sending' ? 'Envoi en cours' : c.status === 'scheduled' ? (c.next_at ? whenText(c.next_at) : 'Programmée') : `Envoyée ${whenText(c.run_started_at ?? c.updated_at).toLowerCase()}`}
        footer={
          canEdit && (
            <>
              <Menu align="start" trigger={<Button variant="ghost" size="icon" aria-label="Plus" className="mr-auto"><MoreHorizontal className="size-5" /></Button>}>
                <MenuItem onClick={() => router.push(`/dashboard/campaigns/new?copie=${c.id}`)}><Icon name="copy" size={18} />Dupliquer</MenuItem>
                {c.status === 'scheduled' && <MenuItem onClick={() => void stop()}><Icon name="pause" size={18} />Arrêter la programmation</MenuItem>}
                {waiting && <MenuItem onClick={() => setAsking('send')}><Icon name="send" size={18} />Envoyer maintenant</MenuItem>}
                {c.status !== 'sending' && <><MenuSeparator /><MenuItem danger onClick={() => setAsking('delete')}><Icon name="trash" size={18} />Supprimer</MenuItem></>}
              </Menu>
              {waiting ? <Button onClick={() => router.push(`/dashboard/campaigns/new?id=${c.id}`)}>Modifier</Button> : c.status === 'sending' ? null : <Button onClick={() => router.push(`/dashboard/campaigns/new?copie=${c.id}`)}>Renvoyer</Button>}
            </>
          )
        }
      >
        {c.status === 'sending' && (
          <div className="mb-6" role="status">
            <div className="mb-2 flex justify-between text-[13.5px]"><span className="font-medium">{total ? `${formatNumber(sent + failed)} sur ${formatNumber(total)}` : 'Préparation…'}</span><span className="tabular-nums text-muted-foreground">{total ? `${share(sent + failed, total)} %` : ''}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full origin-left rounded-full bg-primary transition-transform duration-700 ease-out" style={{ transform: `scaleX(${total ? (sent + failed) / total : 0.02})` }} /></div>
          </div>
        )}
        {(sent > 0 || failed > 0) && (
          <dl className="mb-6 space-y-3.5">
            {([['Envoyés', sent], ['Reçus', delivered], ['Lus', read]] as const).map(([label, n]) => (
              <div key={label}>
                <div className="mb-1.5 flex items-baseline justify-between text-[14px]">
                  <dt>{label}</dt>
                  <dd className="tabular-nums"><span className="font-semibold">{formatNumber(n)}</span>{label !== 'Envoyés' && <span className="ml-2 inline-block w-10 text-right text-[13px] text-muted-foreground">{share(n, sent)} %</span>}</dd>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="grow-x h-full rounded-full bg-[var(--tone-blue)]" style={{ width: `${share(n, sent)}%` }} /></div>
              </div>
            ))}
          </dl>
        )}
        {c.status === 'failed' && !failed && c.error_message && <p className="mb-6 flex gap-3 rounded-2xl bg-muted p-3.5 text-[14px]"><Icon name="warning" tone="rose" size={20} className="shrink-0" />{c.error_message}</p>}
        {failed > 0 && (
          <div className="mb-6 rounded-2xl bg-muted p-3.5">
            <p className="flex items-center gap-2.5 text-[14px] font-medium"><Icon name="warning" tone="amber" size={20} />{plural(failed, 'non envoyé')}</p>
            {!failures ? <Skeleton className="mt-3 h-10" /> : reasons.map(([reason, people]) => (
              <details key={reason} className="group mt-2.5 text-[13.5px]">
                <summary className="cursor-pointer list-none leading-snug [&::-webkit-details-marker]:hidden">{reason} <span className="whitespace-nowrap text-muted-foreground underline underline-offset-2">{plural(people.length, 'personne')}</span></summary>
                <p className="mt-1.5 leading-relaxed text-muted-foreground">{people.slice(0, 40).map((p) => p.name || formatPhone(p.phone)).join(', ')}{people.length > 40 && '…'}</p>
              </details>
            ))}
          </div>
        )}
        <dl className="mb-6 divide-y divide-border text-[14px] [&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:py-2.5 [&_dd]:text-right [&_dt]:text-muted-foreground">
          <div><dt>Destinataires</dt><dd>{audienceText(c, tags)}</dd></div>
          {weekly && <div><dt>Répétition</dt><dd>{scheduleText(weekly)}</dd></div>}
          <div><dt>Modèle</dt><dd>{templateTitle(c.message_payload?.templateName ?? '')}</dd></div>
        </dl>
        {components && <TemplateMessage components={components} filling={c.message_payload?.templateVariablesMapping} organization={organization.name} className="mx-auto max-w-[300px]" />}
      </Sheet>
      <Confirm open={asking === 'send'} onOpenChange={() => setAsking(null)} title="Envoyer maintenant ?" description={`« ${c.name} » part tout de suite et ne peut pas être rappelée.`} action="Envoyer" loading={busy} onConfirm={() => void sendNow()} />
      <Confirm open={asking === 'delete'} onOpenChange={() => setAsking(null)} title={`Supprimer « ${c.name} » ?`} description={waiting ? 'Elle ne partira pas.' : 'Ses chiffres seront perdus. Les messages restent dans vos conversations.'} action="Supprimer" loading={busy} onConfirm={() => void remove()} />
    </>
  )
}
