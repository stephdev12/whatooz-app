'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { MoreHorizontal } from 'lucide-react'
import { useMetaSignup } from '@/components/settings/use-meta-signup'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Chip, Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

interface Line {
  id: string
  display_phone_number: string | null
  verified_name: string | null
  phone_label: string | null
  quality_rating: string | null
  is_default: boolean
  connected: boolean
}
const nameOf = (n: Line) => n.phone_label || n.verified_name || 'WhatsApp'
/** What Meta thinks of the messages sent: only worth a word when it drops */
const QUALITY: Record<string, { tone: 'amber' | 'red'; label: string }> = { YELLOW: { tone: 'amber', label: 'Qualité moyenne' }, RED: { tone: 'red', label: 'Qualité faible' } }

export default function NumbersPage() {
  const { activeOrganization } = useOrganization()
  const { isAdmin } = usePermissions()
  const organizationId = activeOrganization?.id
  const [data, setData] = useState<{ numbers: Line[]; max: number; plan: string } | null>(null)
  const [failed, setFailed] = useState(false)
  const [linking, setLinking] = useState(false)
  const [byHand, setByHand] = useState(false)
  const [renaming, setRenaming] = useState<Line | null>(null)
  const [removing, setRemoving] = useState<Line | null>(null)
  const [returned, setReturned] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const meta = useMetaSignup()

  const load = useCallback(async () => {
    if (!organizationId) return
    setFailed(false)
    try {
      setData(await api('/api/whatsapp/numbers', organizationId))
    } catch {
      setFailed(true)
    }
  }, [organizationId])
  useEffect(() => void load(), [load])

  // Back from Meta's page: linked only once the person says so
  useEffect(() => {
    const from = new URLSearchParams(location.search)
    if (from.get('code')) setReturned(from.get('code'))
    if (from.get('refus')) notify.info('Liaison annulée')
    if (from.size) history.replaceState(null, '', location.pathname)
  }, [])

  const link = async (body: Record<string, unknown>) => {
    setLinking(true)
    try {
      const { number } = await api('/api/whatsapp/numbers', organizationId, { body })
      if (number.connected) notify.done('Numéro relié', formatPhone(number.display_phone_number))
      else notify.info('Numéro relié', 'Meta n’envoie pas encore les messages reçus : touchez « Vérifier » dans une minute.')
      await load()
      return true
    } catch (e: any) {
      notify.failed(e.message)
      return false
    } finally {
      setLinking(false)
    }
  }
  const withMeta = async () => {
    setLinking(true)
    const answer = await meta.start()
    setLinking(false)
    if (answer) await link({ ...answer })
  }
  const change = async (n: Line, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => {
    setBusy(n.id)
    try {
      await api(`/api/whatsapp/numbers/${n.id}`, organizationId, { method, body })
      if (method === 'POST') notify.done('Tout fonctionne', formatPhone(n.display_phone_number))
      else play(method === 'DELETE' ? 'off' : 'on')
      return true
    } catch (e: any) {
      notify.failed(e.message)
      return false
    } finally {
      await load()
      setBusy(null)
    }
  }

  const full = Boolean(data && data.numbers.length >= data.max)
  const add = (
    <Button loading={linking || (meta.state === 'loading' && !data?.numbers.length)} onClick={() => (meta.state === 'ready' ? void withMeta() : setByHand(true))}>
      Relier un numéro
    </Button>
  )
  return (
    <Page title="Numéros WhatsApp" back="/dashboard/settings" width="narrow" actions={isAdmin && data && data.numbers.length > 0 && !full && add}>
      {failed ? (
        <Empty icon="warning" title="Numéros indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !data ? (
        <SkeletonList rows={2} />
      ) : !data.numbers.length ? (
        <Empty icon="phoneAdd" tone="green" title="Reliez votre WhatsApp Business" action={isAdmin && (full ? <Link href="/dashboard/settings/billing" className={buttonClass()}>Voir les forfaits</Link> : add)}>
          {full ? 'Choisissez un forfait pour relier un numéro.' : 'Une fenêtre Meta s’ouvre : choisissez votre compte, votre numéro, et c’est prêt. Vous gardez l’application sur votre téléphone.'}
        </Empty>
      ) : (
        <List footer={full ? <>Le forfait {data.plan} comprend {data.max} numéro{data.max > 1 ? 's' : ''}. <Link href="/dashboard/settings/billing" className="font-medium text-foreground underline underline-offset-2">Voir les forfaits</Link></> : undefined}>
          {data.numbers.map((n) => {
            const quality = QUALITY[n.quality_rating ?? '']
            return (
              <div key={n.id} className="flex min-h-[72px] items-center gap-3.5 px-4 py-3">
                <Icon name="phone" tone={n.connected ? 'green' : 'amber'} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{nameOf(n)}</span>
                  <span className="block truncate text-[13px] tabular-nums text-muted-foreground">{formatPhone(n.display_phone_number)}</span>
                </span>
                {!n.connected ? <Chip tone="amber">À vérifier</Chip> : quality ? <Chip tone={quality.tone}>{quality.label}</Chip> : n.is_default && data.numbers.length > 1 && <Chip>Principal</Chip>}
                {isAdmin && (
                  <Menu trigger={<Button variant="ghost" size="icon-sm" loading={busy === n.id} aria-label={`Options de ${nameOf(n)}`}><MoreHorizontal className="size-5" /></Button>}>
                    <MenuItem onClick={() => void change(n, 'POST')}><Icon name="test" size={18} />Vérifier</MenuItem>
                    <MenuItem onClick={() => setRenaming(n)}><Icon name="edit" size={18} />Renommer</MenuItem>
                    {!n.is_default && <MenuItem onClick={() => void change(n, 'PATCH', { main: true })}><Icon name="star" size={18} />Définir comme principal</MenuItem>}
                    <MenuSeparator />
                    <MenuItem danger onClick={() => setRemoving(n)}><Icon name="trash" size={18} />Retirer</MenuItem>
                  </Menu>
                )}
              </div>
            )
          })}
        </List>
      )}
      {isAdmin && data && !full && meta.state !== 'blocked' && (
        <p className="text-center text-[13px] text-muted-foreground"><button type="button" onClick={() => setByHand(true)} className="press rounded-full px-3 py-2 hover:text-foreground">J’ai déjà un jeton d’accès Meta</button></p>
      )}

      <ByHand open={byHand} blocked={meta.state === 'blocked'} busy={linking} onOpenChange={setByHand} onSubmit={async (v) => { if (await link(v)) setByHand(false) }} />
      <Rename number={renaming} busy={busy !== null} onClose={() => setRenaming(null)} onSave={async (label) => { if (await change(renaming!, 'PATCH', { label })) setRenaming(null) }} />
      <Confirm open={Boolean(removing)} onOpenChange={() => setRemoving(null)} title={`Retirer ${removing ? formatPhone(removing.display_phone_number) : ''} ?`} description="Whatooz n’enverra et ne recevra plus rien avec ce numéro. Vos conversations restent ici, et WhatsApp continue de marcher sur votre téléphone." action="Retirer" loading={busy !== null} onConfirm={async () => { if (await change(removing!, 'DELETE')) setRemoving(null) }} />
      <Dialog open={Boolean(returned)} onOpenChange={() => setReturned(null)} title={`Relier ce numéro à ${activeOrganization?.name} ?`} description="Vous revenez de Meta. Confirmez pour terminer." className="max-w-sm" footer={<><Button variant="secondary" onClick={() => setReturned(null)}>Annuler</Button><Button loading={linking} onClick={async () => { await link({ code: returned, returned: true }); setReturned(null) }}>Relier</Button></>} />
    </Page>
  )
}

function Rename({ number, busy, onClose, onSave }: { number: Line | null; busy: boolean; onClose: () => void; onSave: (label: string) => Promise<void> }) {
  const [label, setLabel] = useState('')
  useEffect(() => {
    if (number) setLabel(nameOf(number))
  }, [number])
  return (
    <Dialog open={Boolean(number)} onOpenChange={onClose} title="Renommer" description="Visible seulement par votre équipe." className="max-w-sm" footer={<Button form="rename-number" type="submit" loading={busy} disabled={!label.trim()}>Enregistrer</Button>}>
      <form id="rename-number" onSubmit={(e) => { e.preventDefault(); void onSave(label) }}><Input autoFocus aria-label="Nom" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ventes" /></form>
    </Dialog>
  )
}

function ByHand({ open, blocked, busy, onOpenChange, onSubmit }: { open: boolean; blocked: boolean; busy: boolean; onOpenChange: (open: boolean) => void; onSubmit: (value: { phoneNumberId: string; wabaId: string; accessToken: string }) => Promise<void> }) {
  const [value, setValue] = useState({ phoneNumberId: '', wabaId: '', accessToken: '' })
  useEffect(() => {
    if (!open) setValue({ phoneNumberId: '', wabaId: '', accessToken: '' })
  }, [open])
  const field = (key: keyof typeof value) => ({ value: value[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValue((v) => ({ ...v, [key]: e.target.value.trim() })), autoComplete: 'off', spellCheck: false })
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Relier avec un jeton"
      description={blocked ? 'La fenêtre de Meta est bloquée, souvent par un bloqueur de publicités. Désactivez-le et rechargez la page, ou recopiez ces informations.' : 'Dans Meta for Developers, rubrique WhatsApp, Configuration de l’API.'}
      footer={<Button form="link-number" type="submit" loading={busy} disabled={Object.values(value).some((v) => !v)}>Relier</Button>}
    >
      <form id="link-number" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void onSubmit(value) }}>
        <Field label="Identifiant du numéro de téléphone"><Input inputMode="numeric" {...field('phoneNumberId')} /></Field>
        <Field label="Identifiant du compte WhatsApp Business"><Input inputMode="numeric" {...field('wabaId')} /></Field>
        <Field label="Jeton d’accès permanent" hint="Chiffré avant d’être gardé. Personne ne pourra le relire ici."><Input type="password" {...field('accessToken')} /></Field>
      </form>
    </Dialog>
  )
}
