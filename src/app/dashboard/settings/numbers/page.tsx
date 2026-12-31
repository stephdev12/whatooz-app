'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { MoreHorizontal } from 'lucide-react'
import { LinkPanel, numbersChanged, useLinkNumber, type Line } from '@/components/settings/link-whatsapp'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Chip, Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'

const nameOf = (n: Line) => n.phone_label || n.verified_name || 'WhatsApp'
/** What Meta thinks of the messages sent: only worth a word when it drops */
const QUALITY: Record<string, { tone: 'amber' | 'red'; label: string }> = { YELLOW: { tone: 'amber', label: 'Qualité moyenne' }, RED: { tone: 'red', label: 'Qualité faible' } }
/** Why Meta cut the link, in words */
const CUT: Record<string, string> = {
  ACCOUNT_DISCONNECTED: 'Déconnecté depuis WhatsApp Business',
  CHANGE_NUMBER: 'Le numéro a changé dans WhatsApp Business',
  PRIMARY_INACTIVITY: 'WhatsApp Business n’a pas été ouvert depuis trop longtemps',
  COMPANION_INACTIVITY: 'WhatsApp Business n’a pas été ouvert depuis trop longtemps',
  USER_RE_REGISTERED: 'WhatsApp Business a été réinstallé',
  DISABLED_UPDATE: 'Compte suspendu par Meta',
  ACCOUNT_DELETED: 'Compte WhatsApp Business supprimé',
}
/** Meta sends nothing when there is no past: after a day, stop waiting */
const arriving = (n: Line) => (n.history_state === 'requested' || n.history_state === 'syncing') && Date.now() - Date.parse(n.updated_at) < 86_400_000

export default function NumbersPage() {
  const { activeOrganization } = useOrganization()
  const { isAdmin } = usePermissions()
  const organizationId = activeOrganization?.id
  const [data, setData] = useState<{ numbers: Line[]; max: number; plan: string } | null>(null)
  const [failed, setFailed] = useState(false)
  const [renaming, setRenaming] = useState<Line | null>(null)
  const [removing, setRemoving] = useState<Line | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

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

  const link = useLinkNumber({ organizationId, organizationName: activeOrganization?.name, onChange: load })

  // Past conversations arrive in the background
  const busyLine = Boolean(data?.numbers.some(arriving))
  useEffect(() => {
    if (!busyLine) return
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), 5000)
    return () => clearInterval(timer)
  }, [busyLine, load])

  const change = async (n: Line, method: 'PATCH' | 'DELETE', body?: unknown) => {
    setBusy(n.id)
    try {
      await api(`/api/whatsapp/numbers/${n.id}`, organizationId, { method, body })
      play(method === 'DELETE' ? 'off' : 'on')
      numbersChanged()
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
  return (
    <Page title="Numéros WhatsApp" back="/dashboard/settings" width="narrow" actions={isAdmin && data && data.numbers.length > 0 && !full && <Button loading={link.busy} onClick={() => void link.start()}>Relier un numéro</Button>}>
      {failed ? (
        <Empty icon="warning" title="Numéros indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !data ? (
        <SkeletonList rows={2} />
      ) : !data.numbers.length ? (
        isAdmin && !full ? (
          <LinkPanel link={link} />
        ) : (
          <Empty icon="phoneAdd" tone="green" title="Aucun numéro relié" action={isAdmin && <Link href="/dashboard/settings/billing" className={buttonClass()}>Voir les forfaits</Link>}>
            {isAdmin ? 'Choisissez un forfait pour relier un numéro.' : 'Demandez à un administrateur de relier WhatsApp.'}
          </Empty>
        )
      ) : (
        <List footer={busyLine ? 'Gardez WhatsApp Business ouvert sur votre téléphone pendant la reprise.' : full ? <>Le forfait {data.plan} comprend {data.max} numéro{data.max > 1 ? 's' : ''}. <Link href="/dashboard/settings/billing" className="font-medium text-foreground underline underline-offset-2">Voir les forfaits</Link></> : undefined}>
          {data.numbers.map((n) => {
            const quality = QUALITY[n.quality_rating ?? '']
            return (
              <div key={n.id} className="relative flex min-h-[72px] items-center gap-3.5 px-4 py-3">
                <Icon name="phone" tone={n.connected ? 'green' : 'amber'} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{nameOf(n)}</span>
                  <span className="block truncate text-[13px] tabular-nums text-muted-foreground">{formatPhone(n.display_phone_number)}</span>
                  {arriving(n) && (
                    <span className="mt-2 block" role="status">
                      <span className="block h-1 overflow-hidden rounded-full bg-muted"><span className={cn('block h-full rounded-full bg-success transition-[width] duration-700 ease-out', !n.history_progress && 'animate-pulse')} style={{ width: `${Math.max(6, n.history_progress ?? 0)}%` }} /></span>
                      <span className="mt-1.5 block text-[12.5px] text-muted-foreground">Vos anciennes conversations arrivent{n.history_progress ? `, ${n.history_progress} %` : ''}</span>
                    </span>
                  )}
                  {!n.connected && n.disconnect_reason && <span className="mt-0.5 block text-[13px] text-warning">{CUT[n.disconnect_reason] ?? 'Liaison coupée par Meta'}</span>}
                </span>
                {!n.connected ? (isAdmin && n.disconnect_reason ? <Button size="sm" variant="secondary" loading={link.busy} onClick={() => void link.start()}>Relier</Button> : <Chip tone="amber">À vérifier</Chip>) : quality ? <Chip tone={quality.tone}>{quality.label}</Chip> : n.is_default && data.numbers.length > 1 && <Chip>Principal</Chip>}
                {isAdmin && (
                  <Menu trigger={<Button variant="ghost" size="icon-sm" loading={busy === n.id} aria-label={`Options de ${nameOf(n)}`}><MoreHorizontal className="size-5" /></Button>}>
                    <MenuItem onClick={() => void link.verify(n)}><Icon name="test" size={18} />Vérifier</MenuItem>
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
      {isAdmin && data && !full && !link.blocked && (
        <p className="mt-4 text-center text-[13px] text-muted-foreground"><button type="button" onClick={link.openByHand} className="press rounded-full px-3 py-2 hover:text-foreground">J’ai déjà un jeton d’accès Meta</button></p>
      )}

      {link.dialogs}
      <Rename number={renaming} busy={busy !== null} onClose={() => setRenaming(null)} onSave={async (label) => { if (await change(renaming!, 'PATCH', { label })) setRenaming(null) }} />
      <Confirm open={Boolean(removing)} onOpenChange={() => setRemoving(null)} title={`Retirer ${removing ? formatPhone(removing.display_phone_number) : ''} ?`} description="Whatooz n’enverra et ne recevra plus rien avec ce numéro. Vos conversations restent ici, et WhatsApp continue de marcher sur votre téléphone." action="Retirer" loading={busy !== null} onConfirm={async () => { if (await change(removing!, 'DELETE')) setRemoving(null) }} />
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
