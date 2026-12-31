'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon, type IconName, type Tone } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Card } from '@/components/ui/page'
import { api } from '@/lib/api'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { useMetaSignup } from './use-meta-signup'

export interface Line {
  id: string
  display_phone_number: string | null
  verified_name: string | null
  phone_label: string | null
  quality_rating: string | null
  is_default: boolean
  connected: boolean
  coexists: boolean
  /** Past conversations of the phone: asked, arriving, there, or kept private */
  history_state: 'requested' | 'syncing' | 'done' | 'declined' | 'failed' | null
  history_progress: number | null
  disconnect_reason: string | null
  updated_at: string
}

/** The sidebar shows whether a number is linked: it looks again at once. */
export const numbersChanged = () => window.dispatchEvent(new Event('whatooz:numbers'))

/** Everything needed to link a number: Meta's window, the way back from it, the two-step code, the token by hand. */
export function useLinkNumber({ organizationId, organizationName, onChange, onLinked }: { organizationId?: string; organizationName?: string; onChange?: () => void; onLinked?: (number: Line) => void }) {
  const meta = useMetaSignup()
  const [busy, setBusy] = useState(false)
  const [byHand, setByHand] = useState(false)
  const [returned, setReturned] = useState<string | null>(null)
  const [locked, setLocked] = useState<{ id: string; phone: string | null; why: string } | null>(null)

  // Back from Meta's page: linked only once the person says so
  useEffect(() => {
    const from = new URLSearchParams(location.search)
    if (from.get('code')) setReturned(from.get('code'))
    if (from.get('refus')) notify.info('Liaison annulée')
    if (from.get('code') || from.get('refus')) history.replaceState(null, '', location.pathname)
  }, [])

  const linked = useCallback(
    (number: Line) => {
      if (number.connected) notify.done('Numéro relié', formatPhone(number.display_phone_number))
      else notify.info('Numéro relié', 'Meta n’envoie pas encore les messages reçus : touchez « Vérifier » dans une minute.')
      onLinked?.(number)
    },
    [onLinked]
  )
  const link = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      const { number, needsPin } = await api<{ number: Line; needsPin?: string }>('/api/whatsapp/numbers', organizationId, { body })
      numbersChanged()
      onChange?.()
      if (needsPin) setLocked({ id: number.id, phone: number.display_phone_number, why: needsPin })
      else linked(number)
      return true
    } catch (e: any) {
      notify.failed(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const start = async () => {
    if (meta.state !== 'ready') return setByHand(true)
    setBusy(true)
    const answer = await meta.start()
    setBusy(false)
    if (answer) await link({ ...answer })
  }
  /** Checks a number already here, with its two-step code when Meta wants it */
  const verify = async (number: Pick<Line, 'id' | 'display_phone_number'>, pin?: string) => {
    setBusy(true)
    try {
      const { number: after } = await api<{ number: Line }>(`/api/whatsapp/numbers/${number.id}`, organizationId, { body: { pin } })
      setLocked(null)
      if (pin) linked(after)
      else notify.done('Tout fonctionne', formatPhone(number.display_phone_number))
    } catch (e: any) {
      if (e.data?.needsPin) {
        if (pin) play('error')
        setLocked({ id: number.id, phone: number.display_phone_number, why: e.message })
      } else notify.failed(e.message)
    } finally {
      numbersChanged()
      onChange?.()
      setBusy(false)
    }
  }

  const dialogs = (
    <>
      <ByHand open={byHand} blocked={meta.state === 'blocked'} busy={busy} onOpenChange={setByHand} onSubmit={async (v) => { if (await link(v)) setByHand(false) }} />
      <TwoStep target={locked} busy={busy} onClose={() => setLocked(null)} onSubmit={(pin) => verify({ id: locked!.id, display_phone_number: locked!.phone }, pin)} />
      <Dialog open={Boolean(returned)} onOpenChange={() => setReturned(null)} title={`Relier ce numéro à ${organizationName} ?`} description="Vous revenez de Meta. Confirmez pour terminer." className="max-w-sm" footer={<><Button variant="secondary" onClick={() => setReturned(null)}>Annuler</Button><Button loading={busy} onClick={async () => { await link({ code: returned, returned: true }); setReturned(null) }}>Relier</Button></>} />
    </>
  )
  return { start, verify, busy: busy || meta.state === 'loading', blocked: meta.state === 'blocked', openByHand: () => setByHand(true), dialogs }
}
export type LinkNumber = ReturnType<typeof useLinkNumber>

const STEPS: { icon: IconName; tone: Tone; title: string; detail: string }[] = [
  { icon: 'lock', tone: 'blue', title: 'Connectez-vous à Facebook', detail: 'Avec le compte qui gère votre entreprise.' },
  { icon: 'phone', tone: 'green', title: 'Entrez votre numéro', detail: 'Celui de WhatsApp Business, ou un nouveau.' },
  { icon: 'chat', tone: 'orange', title: 'Recopiez le code reçu', detail: 'Dans WhatsApp Business, ou par SMS. Acceptez le partage de vos anciennes conversations.' },
]

/** First number: what will happen, then Meta's window. */
export function LinkPanel({ link, className }: { link: LinkNumber; className?: string }) {
  return (
    <Card className={cn('animate-in-up p-6 sm:p-8', className)}>
      <ol className="stagger">
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative flex gap-4 pb-6 last:pb-0">
            {i < STEPS.length - 1 && <span aria-hidden className="absolute bottom-1.5 left-[21px] top-12 w-0.5 rounded-full bg-border" />}
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted"><Icon name={s.icon} tone={s.tone} size={23} /></span>
            <span className="min-w-0 pt-0.5">
              <span className="block text-[15px] font-medium">{s.title}</span>
              <span className="mt-0.5 block text-[13.5px] leading-snug text-muted-foreground">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <Button size="lg" className="mt-7 w-full" loading={link.busy} onClick={() => void link.start()}>Continuer avec Meta</Button>
      <p className="mx-auto mt-4 max-w-sm text-center text-[12.5px] leading-relaxed text-muted-foreground">Vous gardez WhatsApp Business sur votre téléphone. Seules ses listes de diffusion passent en lecture seule : vous diffusez depuis Whatooz.</p>
    </Card>
  )
}

function TwoStep({ target, busy, onClose, onSubmit }: { target: { phone: string | null; why: string } | null; busy: boolean; onClose: () => void; onSubmit: (pin: string) => Promise<void> }) {
  const [pin, setPin] = useState('')
  useEffect(() => setPin(''), [target])
  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={onClose}
      title="Code à 6 chiffres"
      description={`${target?.why ?? ''} C’est celui de la vérification en deux étapes de ${formatPhone(target?.phone ?? '')}.`}
      className="max-w-sm"
      footer={<Button form="two-step" type="submit" loading={busy} disabled={pin.length !== 6}>Activer</Button>}
    >
      <form id="two-step" onSubmit={(e) => { e.preventDefault(); void onSubmit(pin) }}>
        <Input autoFocus aria-label="Code à 6 chiffres" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="h-14 text-center text-[24px] font-semibold tabular-nums tracking-[0.3em]" />
        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">Code oublié ? Désactivez la vérification en deux étapes de ce numéro dans WhatsApp Manager, puis touchez « Vérifier ».</p>
      </form>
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
