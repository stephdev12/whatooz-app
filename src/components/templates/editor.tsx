'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, MoreHorizontal, Plus, X } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { FileField } from '@/components/ui/file-field'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { List } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { TokenField } from '@/components/ui/token-field'
import { ProductGrid } from '@/components/catalog/product-grid'
import { api } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { KNOWN_VARIABLES } from '@/lib/templates/recipes'
import { categoryOf, LANGUAGES, type CarouselCard, type TemplateButton, type TemplateDefinition, type TemplateHeader, type TemplateRow, type TemplateVariable } from '@/lib/templates/types'
import { validateTemplate } from '@/lib/templates/validator'
import { cn } from '@/lib/utils'
import { slug } from '@/lib/whatsapp/flows/build'
import { templateTitle } from '@/components/inbox/template-picker'
import { closeBody, openBody, usedIn } from './body'
import { TemplateButtons } from './buttons'
import { useCreateTemplate } from './create'
import { reasonOf, StateChip } from './state'
import { TryTemplate } from './try'

type Draft = Omit<TemplateDefinition, 'body'> & { text: string; variables: TemplateVariable[] }

const openDraft = (row: TemplateRow): Draft => {
  const { body, ...rest } = (row.definition_json?.body ? row.definition_json : { ...fromMeta(row), type: 'STANDARD' }) as TemplateDefinition
  return { ...rest, name: row.name, language: row.language, category: row.category, ...openBody(body) }
}
/** A template made in Meta's own tool has no definition here: it is rebuilt from what Meta describes. */
function fromMeta(row: TemplateRow): Partial<TemplateDefinition> {
  const parts: any[] = Array.isArray(row.compiled_payload) ? row.compiled_payload : ((row.compiled_payload as any)?.components ?? [])
  const find = (type: string) => parts.find((c) => c.type?.toUpperCase() === type)
  const button = (b: any): TemplateButton =>
    b.type === 'URL' ? { type: 'URL', text: b.text, url: b.url, ...(b.example && { variables: [{ id: 'link', position: 1, example: [b.example].flat(2)[0] }] }) }
    : b.type === 'PHONE_NUMBER' ? { type: 'PHONE_NUMBER', text: b.text, phoneNumber: b.phone_number }
    : b.type === 'FLOW' ? { type: 'FLOW', text: b.text, flow: { flowId: String(b.flow_id ?? ''), screen: b.navigate_screen } }
    : b.type === 'COPY_CODE' ? { type: 'COPY_CODE', example: [b.example].flat()[0] ?? '' }
    : { type: 'QUICK_REPLY', text: b.text }
  const header = find('HEADER')
  const body = find('BODY')
  const examples: string[] = body?.example?.body_text?.[0] ?? []
  const cards = find('CAROUSEL')?.cards as any[] | undefined
  return {
    header: !header ? { type: 'NONE' } : header.format === 'TEXT' ? { type: 'TEXT', text: header.text, variables: (header.example?.header_text ?? []).map((example: string, i: number) => ({ id: `t${i}`, position: i + 1, example })) } : ({ type: header.format } as TemplateHeader),
    body: { text: body?.text ?? '', variables: examples.map((example, i) => ({ id: `info_${i + 1}`, position: i + 1, example })) },
    footer: find('FOOTER') && { text: find('FOOTER').text },
    buttons: (find('BUTTONS')?.buttons ?? []).map(button),
    ...(cards?.[0]?.components.some((c: any) => c.format?.toUpperCase() === 'PRODUCT') ? { carousel: { type: 'PRODUCT', cards: [], products: [] } } : cards && { carousel: { type: 'MEDIA', cards: cards.map((c) => { const p = (t: string) => c.components.find((x: any) => x.type?.toUpperCase() === t); return { media: { type: p('HEADER')?.format ?? 'IMAGE' }, body: p('BODY')?.text ?? '', buttons: (p('BUTTONS')?.buttons ?? []).map(button) } as CarouselCard }) } }),
  }
}
const closeDraft = ({ text, variables, ...rest }: Draft): TemplateDefinition => ({ ...rest, category: categoryOf(rest), type: rest.carousel?.type === 'PRODUCT' ? 'PRODUCT_CAROUSEL' : rest.carousel?.cards.length ? 'MEDIA_CAROUSEL' : 'STANDARD', body: closeBody(text, variables) })

export function TemplateEditor({ template, organizationId, canEdit: allowed }: { template: TemplateRow; organizationId: string; canEdit: boolean }) {
  const router = useRouter()
  const [row, setRow] = useState(template)
  const [draft, setDraft] = useState<Draft>(() => openDraft(template))
  const [title, setTitle] = useState(template.definition_json?.title || templateTitle(template.name))
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [trying, setTrying] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [active, setActive] = useState<{ card: number | null; button: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const { create } = useCreateTemplate(organizationId)
  const canEdit = allowed && row.status !== 'PENDING'
  const known = Boolean(row.meta_template_id)

  const change = (next: Partial<Draft>) => {
    setProblem(null)
    setDraft((d) => ({ ...d, ...next }))
  }

  // ── Saving ──
  const latest = useRef(draft)
  latest.current = draft
  const saved = useRef(draft)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const save = useCallback(async () => {
    const now = latest.current
    if (!canEdit || now === saved.current) return
    saved.current = now
    setSaving('busy')
    const work = queue.current.catch(() => {}).then(() => api(`/api/templates/${template.id}`, organizationId, { method: 'PATCH', body: closeDraft(now) }))
    queue.current = work
    try {
      setRow(await work)
      setSaving('saved')
    } catch (e: any) {
      saved.current = {} as Draft
      setSaving('failed')
      notify.failed('Modifications non enregistrées', e.message)
      throw e
    }
  }, [canEdit, organizationId, template.id])
  useEffect(() => {
    const timer = setTimeout(() => void save().catch(() => {}), 700)
    return () => clearTimeout(timer)
  }, [draft, save])
  useEffect(() => {
    const flush = () => {
      if (!canEdit || latest.current === saved.current) return
      saved.current = latest.current
      void fetch(`/api/templates/${template.id}`, { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json', 'x-organization-id': organizationId }, body: JSON.stringify(closeDraft(latest.current)) })
    }
    addEventListener('pagehide', flush)
    return () => {
      removeEventListener('pagehide', flush)
      flush()
    }
  }, [canEdit, organizationId, template.id])

  // Meta answers within minutes: the page finds out by itself
  useEffect(() => {
    if (row.status !== 'PENDING' || !allowed) return
    const look = async () => {
      if (document.hidden) return
      await api('/api/templates/sync', organizationId, { body: { organization_id: organizationId } }).catch(() => {})
      const now: TemplateRow | null = await api(`/api/templates/${template.id}`, organizationId).catch(() => null)
      if (!now || now.status === 'PENDING') return
      setRow(now)
      if (now.status === 'APPROVED') notify.done('Modèle approuvé', 'Il est prêt à être envoyé.')
    }
    const timer = setInterval(() => void look(), 30_000)
    return () => clearInterval(timer)
  }, [allowed, organizationId, row.status, template.id])

  // ── Variables ──
  const used = usedIn(draft.text)
  const own = draft.variables.filter((v) => used.includes(v.id) && !KNOWN_VARIABLES.some((k) => k.source === v.id))
  const freeId = useMemo(() => {
    const n = Math.max(0, ...draft.variables.map((v) => Number(v.id.match(/^info_(\d+)$/)?.[1]) || 0)) + 1
    return `info_${n}`
  }, [draft.variables])
  const write = (text: string) => {
    const missing = usedIn(text).filter((id) => !draft.variables.some((v) => v.id === id))
    const added = missing.map((id): TemplateVariable => {
      const k = KNOWN_VARIABLES.find((x) => x.source === id)
      return k ? { id, ...k } : { id, label: 'Information', example: '' }
    })
    change({ text, ...(added.length && { variables: [...draft.variables, ...added] }) })
  }
  const setVariable = (id: string, next: Partial<TemplateVariable>) => change({ variables: draft.variables.map((v) => (v.id === id ? { ...v, ...next } : v)) })

  // ── Carousel ──
  const cards = draft.carousel?.cards ?? []
  const setCards = (next: CarouselCard[]) => change({ carousel: next.length ? { type: 'MEDIA', cards: next } : undefined })
  const products = draft.carousel?.type === 'PRODUCT' ? (draft.carousel.products ?? []) : null
  const plain = !cards.length && !products
  const category = categoryOf(draft)
  const newCard = (like?: CarouselCard): CarouselCard => ({ media: { type: 'IMAGE' }, body: '', buttons: (like?.buttons ?? []).map((b) => ({ ...b })) })

  const send = async () => {
    const check = validateTemplate(closeDraft(draft))
    if (!check.valid) {
      const { path, message } = check.errors[0]
      const [zone, at] = path.split('.')
      setProblem(path)
      if (zone === 'buttons' && at) setActive({ card: null, button: Number(at) })
      document.getElementById(`t-${zone}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return notify.failed('Presque prêt', message)
    }
    setBusy(true)
    try {
      await save()
      const next: TemplateRow = await api(`/api/templates/${template.id}/submit`, organizationId, { method: 'POST' })
      setRow(next)
      play('success')
      notify.done(next.status === 'APPROVED' ? 'Modèle approuvé' : 'Envoyé à Meta', next.status === 'APPROVED' ? undefined : 'La réponse arrive en général en quelques minutes.')
    } catch (e: any) {
      notify.failed('Non envoyé', e.message)
    } finally {
      setBusy(false)
    }
  }
  const destroy = async () => {
    setBusy(true)
    try {
      saved.current = latest.current
      await api(`/api/templates/${template.id}`, organizationId, { method: 'DELETE' })
      router.push('/dashboard/templates')
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(false)
    }
  }

  const header = draft.header ?? { type: 'NONE' as const }
  const note = saving === 'busy' ? 'Enregistrement…' : saving === 'failed' ? 'Non enregistré' : saving === 'saved' ? 'Enregistré' : ''
  const wrong = (zone: string) => problem?.split('.')[0] === zone
  const toSend = row.status !== 'APPROVED' || row.definition_json?.pending

  return (
    <div className="flex h-full flex-col">
      <header className="z-30 flex h-16 shrink-0 items-center gap-2 px-3 lg:px-4">
        <Link href="/dashboard/templates" aria-label="Retour aux modèles" className="press flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/70 hover:text-foreground">
          <ChevronLeft className="size-5" />
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            value={title}
            readOnly={!canEdit || known}
            aria-label="Nom du modèle"
            title={known ? 'Le nom ne change plus une fois envoyé à Meta' : undefined}
            maxLength={60}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={() => {
              const name = slug(title)
              if (!name) return setTitle(draft.title || templateTitle(draft.name))
              if (title.trim() !== draft.title) change({ name, title: title.trim() })
            }}
            className="min-w-0 max-w-full truncate rounded-lg bg-transparent px-2 py-1 font-heading text-[16px] font-semibold tracking-tight outline-none [field-sizing:content] read-only:cursor-default hover:not-read-only:bg-secondary/60 focus:not-read-only:bg-card"
          />
          <StateChip template={row} className="max-sm:hidden" />
          <span role="status" className={cn('hidden text-[12.5px] sm:block', saving === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{note}</span>
        </div>
        {row.status === 'APPROVED' && !row.definition_json?.pending && <Link href={`/dashboard/campaigns/new?modele=${row.name}`} className={buttonClass('default')}>Diffuser</Link>}
        {canEdit && toSend && <Button loading={busy} onClick={() => void send()}>Faire approuver</Button>}
        {allowed && (
          <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus"><MoreHorizontal className="size-5" /></Button>}>
            {row.status === 'APPROVED' && <MenuItem onClick={() => setTrying(true)}><Icon name="phone" size={18} />Envoyer un essai</MenuItem>}
            {products && canEdit && !known && <MenuItem onClick={() => change({ carousel: undefined })}><Icon name="layers" size={18} />Retirer les produits</MenuItem>}
            <MenuItem onClick={() => { const { name: _, title: __, language, pending: ___, ...copy } = closeDraft(draft); void create('copy', `${title} copie`, copy, language) }}><Icon name="copy" size={18} />Dupliquer</MenuItem>
            <MenuSeparator />
            <MenuItem danger onClick={() => setDeleting(true)}><Icon name="trash" size={18} />Supprimer</MenuItem>
          </Menu>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div className="mx-auto w-full max-w-[560px] px-4 pb-32 pt-2 sm:px-6">
          {row.status === 'PENDING' && (
            <p className="mb-6 flex animate-in-up items-center gap-3 rounded-2xl bg-card px-4 py-3 text-[14px] shadow-card"><Icon name="hourglass" tone="blue" size={22} />Meta examine ce modèle. C’est en général l’affaire de quelques minutes.</p>
          )}
          {(row.status === 'REJECTED' || row.status === 'PAUSED' || row.status === 'DISABLED') && (
            <p className="mb-6 flex animate-in-up items-center gap-3 rounded-2xl bg-card px-4 py-3 text-[14px] shadow-card"><Icon name="warning" tone="rose" size={22} />{row.status === 'REJECTED' ? reasonOf(row.rejection_reason) : 'Trop de clients ont ignoré ou signalé ce message. Rendez-le plus utile puis renvoyez-le.'}</p>
          )}

          <fieldset disabled={!canEdit} className="contents">
            {/* The message, as the customer will see it */}
            <div className="mx-auto w-full max-w-[340px]">
              <div className="overflow-hidden rounded-[22px] rounded-br-lg bg-card shadow-card">
                {plain && (
                  <div id="t-header" className={cn('p-1.5 pb-0', wrong('header') && 'rounded-t-[22px] shadow-[inset_0_0_0_2px_var(--destructive)]')}>
                    {header.type === 'NONE' ? (
                      canEdit && (
                        <Menu
                          align="start"
                          trigger={
                            <button type="button" className="press flex h-10 w-full items-center gap-2 rounded-2xl px-2.5 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                              <Icon name="image" size={19} />
                              Ajouter une image ou un titre
                            </button>
                          }
                        >
                          <MenuItem onClick={() => change({ header: { type: 'IMAGE' } })}><Icon name="image" size={19} />Image</MenuItem>
                          <MenuItem onClick={() => change({ header: { type: 'VIDEO' } })}><Icon name="video" size={19} />Vidéo</MenuItem>
                          <MenuItem onClick={() => change({ header: { type: 'DOCUMENT' } })}><Icon name="file" size={19} />Document</MenuItem>
                          <MenuItem onClick={() => change({ header: { type: 'TEXT', text: '' } })}><Icon name="title" size={19} />Titre</MenuItem>
                          <MenuSeparator />
                          <MenuItem onClick={() => change({ carousel: { type: 'MEDIA', cards: [newCard(), newCard()] } })}><Icon name="layers" size={19} />Images à défiler</MenuItem>
                          <MenuItem onClick={() => { change({ carousel: { type: 'PRODUCT', cards: [], products: [] } }); setChoosing(true) }}><Icon name="product" size={19} />Produits à défiler</MenuItem>
                        </Menu>
                      )
                    ) : (
                      <div className="relative">
                        {header.type === 'TEXT' ? (
                          <input autoFocus={!header.text} value={header.text} maxLength={60} aria-label="Titre du message" placeholder="Titre" onChange={(e) => change({ header: { ...header, text: e.target.value } })} className="h-9 w-full bg-transparent pl-2.5 pr-9 pt-1 text-[15px] font-semibold outline-none placeholder:text-muted-foreground/60" />
                        ) : header.type === 'LOCATION' ? (
                          <p className="flex h-24 items-center justify-center gap-2 rounded-2xl bg-input text-[14px] text-muted-foreground"><Icon name="location" size={22} />Position</p>
                        ) : (
                          <FileField kind={header.type.toLowerCase() as 'image'} value={header.mediaUrl} onChange={(mediaUrl, mediaFilename) => change({ header: mediaUrl ? { type: header.type, mediaUrl, mediaFilename } : { type: 'NONE' } })} />
                        )}
                        {canEdit && !('mediaUrl' in header && header.mediaUrl) && (
                          <button type="button" aria-label="Retirer" onClick={() => change({ header: { type: 'NONE' } })} className="press absolute right-1 top-1 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary">
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div id="t-body" className={cn(wrong('body') && 'shadow-[inset_0_0_0_2px_var(--destructive)]')}>
                  <TokenField
                    label="Message"
                    rows={3}
                    value={draft.text}
                    onChange={write}
                    readOnly={!canEdit}
                    placeholder="Écrivez votre message"
                    tokens={[...KNOWN_VARIABLES.map((k) => ({ path: k.source, label: k.label })), ...own.map((v) => ({ path: v.id, label: v.label ?? v.id })), { path: freeId, label: own.some((v) => v.id === freeId) ? '' : 'Autre information' }].filter((t) => t.label)}
                    labelOf={(id) => draft.variables.find((v) => v.id === id)?.label || 'Information'}
                    fieldClassName="rounded-none bg-transparent pl-4 text-[14.5px] leading-[1.5] shadow-none ring-0 focus:bg-transparent focus:ring-0 focus:shadow-none"
                  />
                </div>
                {plain && (
                  <>
                    {(canEdit || draft.footer?.text) && (
                      <input id="t-footer" value={draft.footer?.text ?? ''} maxLength={60} aria-label="Bas de message" placeholder="Bas de message, facultatif" onChange={(e) => change({ footer: e.target.value ? { text: e.target.value } : undefined })} className="block h-9 w-full bg-transparent px-4 pb-2 text-[12.5px] text-muted-foreground outline-none placeholder:text-muted-foreground/55" />
                    )}
                    <div id="t-buttons">
                      <TemplateButtons buttons={draft.buttons ?? []} canEdit={canEdit} active={active?.card === null ? active.button : null} onActivate={(button) => setActive(button === null ? null : { card: null, button })} onChange={(buttons) => change({ buttons })} invalid={wrong('buttons') ? Number(problem?.split('.')[1]) : null} />
                    </div>
                  </>
                )}
              </div>
            </div>

            {cards.length > 0 && (
              <div id="t-cards" className="no-scrollbar relative left-1/2 mt-3 flex w-screen -translate-x-1/2 snap-x gap-3 overflow-x-auto px-[max(16px,calc(50vw-280px))] pb-4">
                {cards.map((c, i) => (
                  <div key={i} className={cn('w-[232px] shrink-0 snap-center overflow-hidden rounded-[22px] bg-card shadow-card', problem === `cards.${i}` && 'shadow-[0_0_0_2px_var(--destructive)]')}>
                    <div className="relative p-1.5 pb-0">
                      <FileField kind={c.media.type.toLowerCase() as 'image'} value={c.media.mediaUrl} onChange={(mediaUrl, mediaFilename) => setCards(cards.map((x, j) => (j === i ? { ...x, media: { type: x.media.type, ...(mediaUrl && { mediaUrl, mediaFilename }) } } : x)))} className="[&>button:first-of-type]:h-36" />
                      {canEdit && cards.length > 1 && !c.media.mediaUrl && (
                        <button type="button" aria-label={`Retirer la carte ${i + 1}`} onClick={() => setCards(cards.filter((_, j) => j !== i))} className="press absolute right-2.5 top-2.5 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"><X className="size-3.5" /></button>
                      )}
                    </div>
                    <textarea rows={2} value={c.body ?? ''} maxLength={160} aria-label={`Texte de la carte ${i + 1}`} placeholder="Nom, prix…" onChange={(e) => setCards(cards.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} className="block w-full resize-none bg-transparent px-3.5 py-2.5 text-[14px] leading-snug outline-none [field-sizing:content] placeholder:text-muted-foreground/60" />
                    <TemplateButtons
                      buttons={c.buttons}
                      types={['QUICK_REPLY', 'URL', 'PHONE_NUMBER']}
                      limit={2}
                      longest={25}
                      canEdit={canEdit}
                      active={active?.card === i ? active.button : null}
                      onActivate={(button) => setActive(button === null ? null : { card: i, button })}
                      onChange={(buttons) =>
                        // Meta wants the same buttons on every card: their number and kind follow, the words are free
                        setCards(cards.map((x, j) => {
                          if (j === i) return { ...x, buttons }
                          if (buttons.length > c.buttons.length) return { ...x, buttons: [...x.buttons, { ...buttons[buttons.length - 1] }] }
                          if (buttons.length < c.buttons.length) { const gone = c.buttons.findIndex((b, n) => b !== buttons[n]); return { ...x, buttons: x.buttons.filter((_, n) => n !== gone) } }
                          // Words not written yet on the others are filled in along
                          return { ...x, buttons: x.buttons.map((b, n) => (b.type !== 'COPY_CODE' && buttons[n].type !== 'COPY_CODE' && b.text === (c.buttons[n] as any).text ? { ...b, text: (buttons[n] as any).text } : b)) }
                        }))
                      }
                    />
                  </div>
                ))}
                {canEdit && cards.length < 10 && (
                  <button type="button" onClick={() => { play('drop'); setCards([...cards, newCard(cards[0])]) }} className="press flex w-28 shrink-0 flex-col items-center justify-center gap-1.5 rounded-[22px] border-2 border-dashed border-foreground/12 text-[13px] font-medium text-muted-foreground hover:text-foreground"><Plus className="size-5" />Carte</button>
                )}
              </div>
            )}

            {products && (
              <div id="t-products" className="no-scrollbar relative left-1/2 mt-3 flex w-screen -translate-x-1/2 snap-x gap-3 overflow-x-auto px-[max(16px,calc(50vw-280px))] pb-4">
                {products.map((p) => (
                  <div key={p.retailerId} className="w-40 shrink-0 snap-center overflow-hidden rounded-[22px] bg-card shadow-card">
                    <div className="p-1.5 pb-0">
                      {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-36 w-full rounded-2xl object-cover" /> : <span className="flex h-36 items-center justify-center rounded-2xl bg-muted"><Icon name="product" tone="gray" size={28} /></span>}
                    </div>
                    <p className="truncate px-3.5 pt-2 text-[14px] font-medium">{p.name}</p>
                    <p className="px-3.5 pb-2.5 text-[13px] text-muted-foreground">{p.price}</p>
                    <p className="border-t py-2.5 text-center text-[13.5px] font-medium text-[var(--tone-blue)]">Voir</p>
                  </div>
                ))}
                {canEdit && (
                  <button type="button" onClick={() => setChoosing(true)} className={cn('press flex min-h-44 shrink-0 flex-col items-center justify-center gap-1.5 rounded-[22px] border-2 border-dashed border-foreground/12 text-[13px] font-medium text-muted-foreground hover:text-foreground', products.length ? 'w-28' : 'w-full max-w-[340px]', wrong('products') && 'border-destructive text-destructive')}>
                    <Icon name={products.length ? 'edit' : 'product'} size={24} />
                    {products.length ? 'Modifier' : 'Choisir les produits'}
                  </button>
                )}
              </div>
            )}

            {own.length > 0 && (
              <div id="t-variables" className="mt-8">
                <List title="Vos informations" footer="À préciser au moment d’envoyer. L’exemple aide Meta à comprendre le message." className={cn('mb-0', wrong('variables') && '[&>div]:shadow-[0_0_0_2px_var(--destructive)]')}>
                  {own.map((v) => (
                    <div key={v.id} className="flex items-center gap-2 px-3 py-2">
                      <Input aria-label="Nom de l’information" placeholder="Nom" value={v.label ?? ''} maxLength={40} onChange={(e) => setVariable(v.id, { label: e.target.value })} className="bg-transparent font-medium ring-0 hover:bg-muted" />
                      <Input aria-label={`Exemple pour ${v.label}`} placeholder="Exemple" value={v.example} maxLength={60} onChange={(e) => setVariable(v.id, { example: e.target.value })} />
                    </div>
                  ))}
                </List>
              </div>
            )}

            <List className="mt-8" footer={!plain ? `Meta accepte les ${products ? 'produits' : 'images'} à défiler seulement dans une promotion.` : category === 'UTILITY' ? 'Suivi : commande, livraison, rendez-vous, compte. Meta refuse une promotion envoyée ainsi.' : 'Promotion : offres, nouveautés, relances.'}>
              <div className="flex min-h-14 items-center gap-3 px-4 py-2 max-sm:flex-wrap">
                <span className="flex-1 text-[14.5px] font-medium">Usage</span>
                <Segmented
                  label="Usage"
                  options={!plain ? [{ value: 'MARKETING', label: 'Promotion' }] : [{ value: 'MARKETING', label: 'Promotion' }, { value: 'UTILITY', label: 'Suivi' }]}
                  value={category === 'UTILITY' ? 'UTILITY' : 'MARKETING'}
                  onChange={(category) => canEdit && !(known && row.status === 'APPROVED') && change({ category })}
                  className={cn(known && row.status === 'APPROVED' && 'opacity-60')}
                />
              </div>
              <div className="flex min-h-14 items-center gap-3 px-4 py-2">
                <span className="flex-1 text-[14.5px] font-medium">Langue</span>
                <Select aria-label="Langue" disabled={known} value={draft.language} onValueChange={(language) => change({ language })} className="w-48">
                  {!LANGUAGES.some(([v]) => v === draft.language) && <option value={draft.language}>{draft.language}</option>}
                  {LANGUAGES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </Select>
              </div>
            </List>
          </fieldset>
        </div>
      </div>
      <TryTemplate template={row} organizationId={organizationId} open={trying} onOpenChange={setTrying} />
      <Dialog open={choosing} onOpenChange={setChoosing} title="Produits à défiler" description="De deux à dix. Vous pourrez les changer sans nouvelle approbation." footer={<Button onClick={() => setChoosing(false)}>Terminé</Button>}>
        <ProductGrid
          organizationId={organizationId}
          max={10}
          ids={(products ?? []).map((p) => p.retailerId)}
          onChange={(_, list) => change({ carousel: { type: 'PRODUCT', cards: [], products: list.map((p) => ({ retailerId: p.retailer_id, catalogId: p.catalogId ?? '', name: p.name ?? '', ...(p.image_url && { imageUrl: p.image_url }), ...(p.price != null && { price: formatMoney(Number(p.price), p.currency) }) })) } })}
        />
      </Dialog>
      <Confirm open={deleting} onOpenChange={setDeleting} title={`Supprimer « ${title} » ?`} description={known ? 'Il disparaît aussi chez Meta, qui bloque ce nom pendant 30 jours. Les diffusions et automatisations qui l’utilisent ne partiront plus.' : 'Ce brouillon sera perdu.'} action="Supprimer" loading={busy} onConfirm={() => void destroy()} />
    </div>
  )
}
