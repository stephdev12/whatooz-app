'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, ChevronLeft } from 'lucide-react'
import { bodyOf, templateTitle, type ReadyTemplate } from '@/components/inbox/template-picker'
import { TemplateStarts } from '@/components/templates/create'
import { TemplateMessage } from '@/components/templates/message'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Empty } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { Select } from '@/components/ui/select'
import { api } from '@/lib/api'
import { formatNumber, formatPhone, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { defaultFilling, missingFields, templateFields, type Filling, type Person } from '@/lib/templates/fill'
import { cn } from '@/lib/utils'
import { Audience, type Target } from './audience'
import { FillField } from './fields'
import { scheduleText, whenText, type Campaign, type TagOption } from './shared'
import { Step } from './step'
import { local, Schedule, type When } from './when'

type Place = 'message' | 'target' | 'when'
interface Props {
  organization: { id: string; name: string }
  templates: ReadyTemplate[]
  tags: TagOption[]
  numbers: { phone_number_id: string; display_phone_number: string | null; verified_name: string | null; is_default: boolean }[]
  /** A campaign to change, or to start from */
  from?: Campaign
  copy?: boolean
  templateName?: string
  contacts?: string[]
}

const TEST_KEY = 'whatooz-essai'

/** What to say, to whom, when. The message is always in sight. */
export function Composer({ organization, templates, tags, numbers, from, copy, templateName, contacts }: Props) {
  const router = useRouter()
  const organizationId = organization.id
  const id = from && !copy ? from.id : null
  const sent = from?.message_payload
  const wanted = sent?.templateName ?? templateName

  const [picked, setPicked] = useState<ReadyTemplate | null>(() => templates.find((t) => t.name === wanted && (!sent?.templateLanguage || t.language === sent.templateLanguage)) ?? null)
  const [filling, setFilling] = useState<Filling>(() => ({ ...defaultFilling(picked?.components), ...sent?.templateVariablesMapping }))
  const [name, setName] = useState(from ? (copy ? `${from.name} (copie)` : from.name) : '')
  const [target, setTarget] = useState<Target>(() => {
    const ids = from?.target_contacts ?? contacts ?? []
    return { type: ids.length ? 'contacts' : from?.target_type === 'tags' ? 'tags' : 'all', tags: from?.target_tags ?? [], contacts: ids }
  })
  const [when, setWhen] = useState<When>(() => {
    const weekly = sent?.scheduling
    const at = from?.scheduled_at && !copy ? local(new Date(from.scheduled_at)) : ''
    return { mode: weekly ? 'weekly' : at ? 'later' : 'now', at, days: weekly?.days ?? ['monday'], times: weekly?.times?.length ? weekly.times : ['09:00'] }
  })
  const [number, setNumber] = useState(sent?.phoneNumberId ?? numbers.find((n) => n.is_default)?.phone_number_id ?? numbers[0]?.phone_number_id)
  const [place, setPlace] = useState<Place | null>(picked ? (from ? null : 'target') : 'message')
  const [query, setQuery] = useState('')
  const [tried, setTried] = useState(false)
  const [asking, setAsking] = useState(false)
  const [testing, setTesting] = useState(false)
  const [busy, setBusy] = useState<'send' | 'draft' | null>(null)

  const fields = useMemo(() => templateFields(picked?.components), [picked])
  const missing = picked ? missingFields(picked.components, filling) : []

  // ── How many people, and one of them for the preview ──
  const [audience, setAudience] = useState<{ count: number; sample: Person | null } | null>(null)
  const audienceKey = JSON.stringify([target.type, target.type === 'tags' ? target.tags : target.type === 'contacts' ? target.contacts : 0])
  useEffect(() => {
    let live = true
    setAudience(null)
    const timer = setTimeout(() => {
      api('/api/whatsapp/campaigns/audience', organizationId, { body: { target_type: target.type, target_tags: target.type === 'tags' ? target.tags : [], target_contacts: target.type === 'contacts' ? target.contacts : [] } }).then(
        (r) => live && setAudience(r),
        () => live && setAudience({ count: 0, sample: null })
      )
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey, organizationId])

  const pick = (t: ReadyTemplate) => {
    play('on')
    setPicked(t)
    setTried(false)
    // What was typed for a blank of the same place stays
    setFilling(defaultFilling(t.components))
    if (!templateFields(t.components).length) setPlace('target')
  }
  const title = name.trim() || (picked ? templateTitle(picked) : '')
  const weeklyReady = when.days.length > 0 && when.times.some(Boolean)
  const laterAt = when.mode === 'later' && when.at.length >= 16 ? new Date(when.at) : null

  const problem = (): [Place, string] | null => {
    if (!picked) return ['message', 'Choisissez un message.']
    if (missing.length) return ['message', `À compléter : ${missing.map((f) => f.label.toLowerCase()).join(', ')}.`]
    if (audience && !audience.count) return ['target', target.type === 'tags' && !target.tags.length ? 'Choisissez une étiquette.' : target.type === 'contacts' && !target.contacts.length ? 'Choisissez au moins une personne.' : 'Personne ne recevrait ce message.']
    if (when.mode === 'later' && (!laterAt || Number.isNaN(+laterAt))) return ['when', 'Choisissez une date et une heure.']
    if (when.mode === 'later' && +laterAt! < Date.now()) return ['when', 'Cette heure est déjà passée.']
    if (when.mode === 'weekly' && !weeklyReady) return ['when', 'Choisissez au moins un jour et une heure.']
    return null
  }
  const ask = () => {
    const wrong = problem()
    if (wrong) {
      setTried(true)
      setPlace(wrong[0])
      return notify.failed('Presque prêt', wrong[1])
    }
    setAsking(true)
  }
  const submit = async (draft: boolean) => {
    if (!picked) return
    setBusy(draft ? 'draft' : 'send')
    try {
      const saved = await api(id ? `/api/whatsapp/campaigns/${id}` : '/api/whatsapp/campaigns', organizationId, {
        method: id ? 'PATCH' : 'POST',
        body: {
          organizationId,
          name: title,
          draft,
          target_type: target.type,
          target_tags: target.type === 'tags' ? target.tags : [],
          target_contacts: target.type === 'contacts' ? target.contacts : [],
          message_payload: {
            templateName: picked.name,
            templateLanguage: picked.language,
            templateVariablesMapping: filling,
            phoneNumberId: number,
            ...(when.mode === 'weekly' && { scheduling: { mode: 'recurring', days: when.days, times: when.times.filter(Boolean), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }),
          },
          scheduled_at: laterAt && !Number.isNaN(+laterAt) ? laterAt.toISOString() : null,
        },
      })
      if (draft) notify.done('Gardée en brouillon')
      else if (when.mode === 'now') play('send')
      else notify.done('Diffusion programmée', when.mode === 'weekly' ? scheduleText(when) : whenText(laterAt!))
      router.push(when.mode === 'now' && !draft ? `/dashboard/campaigns?voir=${saved.id}` : '/dashboard/campaigns')
    } catch (e: any) {
      notify.failed(draft ? 'Non enregistrée' : 'Non envoyée', e.message)
      setBusy(null)
      setAsking(false)
    }
  }

  if (!templates.length)
    return (
      <div className="flex h-full flex-col">
        <Bar title="Nouvelle diffusion" />
        <div className="mx-auto w-full max-w-4xl overflow-y-auto px-4 pb-16">
          <Empty icon="template" tone="violet" title="Il faut d’abord un modèle approuvé" className="py-10">WhatsApp n’accepte que des messages relus par Meta pour écrire à plusieurs clients. Choisissez un départ, la réponse arrive en général en quelques minutes.</Empty>
          <TemplateStarts organizationId={organizationId} />
        </div>
      </div>
    )

  const people = audience ? plural(audience.count, 'personne') : '…'
  const whenAnswer = when.mode === 'now' ? 'Maintenant' : when.mode === 'later' ? (laterAt && !Number.isNaN(+laterAt) ? whenText(laterAt) : '') : weeklyReady ? scheduleText(when) : ''
  const shown = templates.filter((t) => `${templateTitle(t)} ${bodyOf(t.components)}`.toLowerCase().includes(query.trim().toLowerCase()))
  const next = (to: Place | null) => <Button variant="secondary" className="mt-5" onClick={() => setPlace(to)}>Continuer</Button>

  return (
    <div className="flex h-full flex-col">
      <Bar title={<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} aria-label="Nom de la diffusion" placeholder={title || 'Nouvelle diffusion'} className="min-w-0 max-w-full truncate rounded-lg bg-transparent px-2 py-1 font-heading text-[16px] font-semibold tracking-tight outline-none [field-sizing:content] placeholder:text-foreground hover:bg-secondary/60 focus:bg-card focus:placeholder:text-muted-foreground" />}>
        {picked && <Button variant="ghost" loading={busy === 'draft'} onClick={() => void submit(true)} className="max-sm:hidden">Garder en brouillon</Button>}
        <Button onClick={ask}>{when.mode === 'now' ? 'Envoyer' : 'Programmer'}</Button>
      </Bar>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 pb-32 pt-2 sm:px-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="stagger min-w-0 space-y-3">
            <Step icon="chat" tone="violet" title="Message" answer={picked && templateTitle(picked)} open={place === 'message'} onOpen={() => setPlace(place === 'message' ? null : 'message')}>
              {templates.length > 6 && <SearchField value={query} onChange={setQuery} className="mb-3 bg-input shadow-none" />}
              <div role="radiogroup" aria-label="Modèle" className="-mx-1 grid max-h-[340px] gap-2 overflow-y-auto overscroll-contain p-1 sm:grid-cols-2">
                {shown.map((t) => {
                  const on = picked?.id === t.id
                  return (
                    <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => pick(t)} className={cn('press relative rounded-2xl bg-input p-3.5 text-left ring-inset transition-shadow', on ? 'bg-card ring-2 ring-foreground' : 'hover:ring-1 hover:ring-foreground/15')}>
                      <span className="block truncate pr-6 text-[14px] font-medium">{templateTitle(t)}</span>
                      <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground">{bodyOf(t.components).replace(/\{\{\s*[\w-]+\s*\}\}/g, '…')}</span>
                      {on && <span className="absolute right-3 top-3 flex size-5 animate-pop items-center justify-center rounded-full bg-foreground text-background"><Check className="size-3" strokeWidth={3} /></span>}
                    </button>
                  )
                })}
              </div>
              {picked && fields.length > 0 && (
                <div key={picked.id} className="mt-5 grid animate-in-up gap-4 sm:grid-cols-2">
                  {fields.map((f) => <FillField key={f.key} field={f} value={filling[f.key]} missing={tried && missing.some((m) => m.key === f.key)} onChange={(v) => setFilling((x) => ({ ...x, [f.key]: v }))} />)}
                </div>
              )}
              {picked && <div className="mt-6 flex justify-center lg:hidden"><TemplateMessage components={picked.components} filling={filling} person={audience?.sample ?? undefined} organization={organization.name} className="w-full max-w-[300px]" /></div>}
              {picked && next('target')}
            </Step>

            <Step icon="contacts" tone="green" title="Destinataires" answer={people} open={place === 'target'} onOpen={() => setPlace(place === 'target' ? null : 'target')}>
              <Audience organizationId={organizationId} tags={tags} value={target} onChange={setTarget} />
              <p role="status" className="mt-4 text-[14px]">
                <span className="font-semibold tabular-nums">{people}</span>
                <span className="text-muted-foreground"> {audience?.count === 1 ? 'recevra' : 'recevront'} ce message, sans compter les désabonnés.</span>
              </p>
              {next('when')}
            </Step>

            <Step icon="calendar" tone="amber" title="Envoi" answer={whenAnswer} open={place === 'when'} onOpen={() => setPlace(place === 'when' ? null : 'when')}>
              <Schedule value={when} onChange={setWhen} />
              {numbers.length > 1 && (
                <Field label="Depuis le numéro" className="mt-5 max-w-sm">
                  <Select value={number} onValueChange={setNumber}>
                    {numbers.map((n) => <option key={n.phone_number_id} value={n.phone_number_id}>{[n.verified_name, formatPhone(n.display_phone_number)].filter(Boolean).join(' · ')}</option>)}
                  </Select>
                </Field>
              )}
            </Step>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-2">
              {picked ? (
                <>
                  <TemplateMessage key={picked.id} components={picked.components} filling={filling} person={audience?.sample ?? undefined} organization={organization.name} className="animate-in-up" />
                  <div className="mt-4 flex items-center justify-between gap-3 px-1 text-[13px] text-muted-foreground">
                    <span className="truncate">{audience?.sample?.name && `Vu par ${audience.sample.name}`}</span>
                    <button type="button" onClick={() => (missing.length ? ask() : setTesting(true))} className="press -mr-2 flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-medium text-foreground hover:bg-secondary/70"><Icon name="phone" size={16} />M’envoyer un essai</button>
                  </div>
                </>
              ) : (
                <div className="flex h-60 items-center justify-center rounded-3xl border-2 border-dashed border-foreground/10 text-[14px] text-muted-foreground">Votre message</div>
              )}
            </div>
          </aside>
        </div>
      </div>

      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={when.mode === 'now' ? `Envoyer à ${people} ?` : 'Programmer cette diffusion ?'}
        description={when.mode === 'now' ? 'L’envoi commence tout de suite et ne peut pas être rappelé.' : `${whenAnswer}, à ${people}. Vous pourrez la modifier ou l’arrêter avant.`}
        className="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAsking(false)}>Pas encore</Button>
            <Button loading={busy === 'send'} onClick={() => void submit(false)}>{when.mode === 'now' ? `Envoyer${audience ? ` à ${formatNumber(audience.count)}` : ''}` : 'Programmer'}</Button>
          </>
        }
      >
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">Meta facture ces messages sur votre compte WhatsApp, selon le pays de chaque client.</p>
      </Dialog>
      {picked && <TestSend open={testing} onOpenChange={setTesting} organizationId={organizationId} template={picked} filling={filling} phoneNumberId={number} />}
    </div>
  )
}

function Bar({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="z-30 flex h-16 shrink-0 items-center gap-2 px-3 lg:px-4">
      <Link href="/dashboard/campaigns" aria-label="Retour aux diffusions" className="press flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/70 hover:text-foreground"><ChevronLeft className="size-5" /></Link>
      <div className="min-w-0 flex-1">{typeof title === 'string' ? <h1 className="px-2 text-[16px] font-semibold tracking-tight">{title}</h1> : title}</div>
      {children}
    </header>
  )
}

function TestSend({ open, onOpenChange, organizationId, template, filling, phoneNumberId }: { open: boolean; onOpenChange: (open: boolean) => void; organizationId: string; template: ReadyTemplate; filling: Filling; phoneNumberId?: string }) {
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setTo(localStorage.getItem(TEST_KEY) ?? '')
  }, [open])
  const send = async () => {
    setBusy(true)
    try {
      await api('/api/whatsapp/send', organizationId, { body: { to, phoneNumberId, type: 'template', templateName: template.name, languageCode: template.language, variables: filling } })
      localStorage.setItem(TEST_KEY, to)
      notify.done('Essai envoyé', 'Regardez votre WhatsApp.')
      onOpenChange(false)
    } catch (e: any) {
      notify.failed('Essai non envoyé', e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="M’envoyer un essai" description="Vous recevez exactement ce que vos clients recevront." className="max-w-sm" footer={<Button loading={busy} disabled={to.replace(/\D/g, '').length < 8} onClick={() => void send()}>Envoyer</Button>}>
      <Input autoFocus type="tel" aria-label="Votre numéro WhatsApp" placeholder="+237 6 90 00 00 00" value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && to.replace(/\D/g, '').length >= 8 && void send()} />
    </Dialog>
  )
}
