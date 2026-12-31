'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion'
import { ChevronLeft, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { Chip, List, Row } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { slug } from '@/lib/whatsapp/flows/build'
import { formFields } from '@/lib/whatsapp/flows/fields'
import { FlowJsonSerializer, inOrder } from '@/lib/whatsapp/flows/parser'
import { needsCode, readCode, writeCode } from '@/lib/whatsapp/flows/code'
import { FlowValidator, type VisualComponent, type VisualScreen } from '@/lib/whatsapp/flows/validator'
import { Answers, type Answer } from './answers'
import { bodyOf, chain, footerOf, isText, KINDS, newPage, newQuestion, type Kind } from './kinds'
import { CodeEditor, CodeForm } from './code'
import { FormPreview } from './preview'
import { Editable, Question } from './question'

export interface Form {
  id: string
  name: string
  status: string
  flow_json: any
}
interface Draft {
  screens: VisualScreen[]
  message: string
  button: string
  /** Kept as written when the pages cannot say it all */
  code: any | null
}

const open = (form: Form): Draft => {
  const screens = FlowJsonSerializer.deserialize(form.flow_json)
  const ordered = inOrder(screens)
  const meta = form.flow_json?._ui_meta ?? {}
  const all = [...ordered, ...screens.filter((s) => !ordered.includes(s))]
  return { screens: chain(all.length ? all : [newPage()]), message: meta.body_text ?? '', button: meta.flow_cta ?? '', code: needsCode(form.flow_json) ? readCode(writeCode(form.flow_json)) : null }
}
/** A question is known by its first wording, whatever it becomes later. */
const withNames = (screens: VisualScreen[]): VisualScreen[] => {
  const taken = new Set(screens.flatMap((s) => s.components).filter((c) => !c.unnamed).map((c) => c.name))
  return screens.map((s) => ({
    ...s,
    components: s.components.map((c) => {
      if (!c.unnamed || !c.label?.trim()) return c
      const base = slug(c.label) || 'question'
      let name = base
      for (let n = 2; taken.has(name); n++) name = `${base}_${n}`
      taken.add(name)
      const { unnamed: _, ...rest } = c
      return { ...rest, name } as VisualComponent
    }),
  }))
}

export function FormEditor({ form, answers, organizationId, canEdit }: { form: Form; answers: Answer[]; organizationId: string; canEdit: boolean }) {
  const router = useRouter()
  const [draft, setDraft] = useState<Draft>(() => open(form))
  const [name, setName] = useState(form.name)
  const [status, setStatus] = useState(form.status)
  const [pending, setPending] = useState(Boolean(form.flow_json?._ui_meta?.pending))
  const [tab, setTab] = useState<'form' | 'answers'>(answers.length && form.status === 'PUBLISHED' ? 'answers' : 'form')
  const [active, setActive] = useState<string | null>(null)
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle')
  const [busy, setBusy] = useState(false)
  const [trying, setTrying] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [online, setOnline] = useState(false)
  const { screens } = draft
  const [coding, setCoding] = useState(false)

  // ── Saving: one request at a time, the last state wins ──
  const latest = useRef(draft)
  latest.current = draft
  const saved = useRef(draft)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const patch = useCallback(
    (body: Record<string, unknown>) => {
      const work = queue.current.catch(() => {}).then(() => api('/api/whatsapp/flows', organizationId, { method: 'PATCH', body: { flowId: form.id, ...body } }))
      queue.current = work
      return work
    },
    [form.id, organizationId]
  )
  const content = (d: Draft) => ({ flowJson: d.code ?? FlowJsonSerializer.serialize(d.screens), bodyText: d.message, flowCta: d.button })
  const save = useCallback(async () => {
    const now = latest.current
    if (!canEdit || now === saved.current) return
    saved.current = now
    setSaving('busy')
    try {
      await patch({ ...content(now), draft: true })
      setPending(true)
      setSaving('saved')
    } catch (e: any) {
      saved.current = {} as Draft
      setSaving('failed')
      notify.failed('Modifications non enregistrées', e.message)
    }
  }, [canEdit, patch])
  useEffect(() => {
    const timer = setTimeout(() => void save(), 700)
    return () => clearTimeout(timer)
  }, [draft, save])
  useEffect(() => {
    const flush = () => {
      if (!canEdit || latest.current === saved.current) return
      saved.current = latest.current
      void fetch('/api/whatsapp/flows', { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json', 'x-organization-id': organizationId }, body: JSON.stringify({ flowId: form.id, ...content(latest.current), draft: true }) })
    }
    addEventListener('pagehide', flush)
    return () => {
      removeEventListener('pagehide', flush)
      flush()
    }
  }, [canEdit, form.id, organizationId])

  // ── Changing it ─────────────────────────────────────────
  const past = useRef<Draft[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const change = (next: VisualScreen[], keep = true) => {
    if (keep) {
      past.current = [...past.current.slice(-29), latest.current]
      setCanUndo(true)
    }
    setDraft((d) => ({ ...d, screens: chain(next) }))
  }
  const undo = () => {
    const before = past.current.pop()
    setCanUndo(past.current.length > 0)
    if (before) setDraft(before)
  }
  const setPage = (i: number, next: Partial<VisualScreen>, keep = false) => change(screens.map((s, j) => (j === i ? { ...s, ...next } : s)), keep)
  const setBody = (i: number, body: VisualComponent[], keep = false) => setPage(i, { components: [...body, ...screens[i].components.filter((c) => c.type === 'Footer')] }, keep)
  const add = (i: number, kind: Kind) => {
    const c = newQuestion(kind)
    play('drop')
    setBody(i, [...bodyOf(screens[i]), c], true)
    setActive(c.id)
  }
  const activate = (id: string | null) => {
    if (id === active) return
    setActive(id)
    // Leaving a question gives it its name
    if (canEdit && screens.some((s) => s.components.some((c) => c.unnamed && c.label?.trim() && c.id !== id))) change(withNames(screens), false)
  }
  const removePage = (i: number) => {
    play('off')
    change(screens.filter((_, j) => j !== i))
  }

  const publish = async () => {
    const named = withNames(screens)
    const check = draft.code ? { isValid: true, errors: [], componentId: undefined } : FlowValidator.validate(named, '6.0')
    if (!check.isValid) {
      setTab('form')
      setActive(check.componentId ?? null)
      if (check.componentId) document.getElementById(check.componentId)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return notify.failed('Presque prêt', check.errors[0])
    }
    setBusy(true)
    const now = { ...latest.current, screens: named }
    setDraft(now)
    latest.current = saved.current = now
    try {
      const { flow, warning } = await patch({ ...content(now), publish: true })
      setStatus(flow.status)
      setPending(Boolean(flow.flow_json?._ui_meta?.pending))
      if (warning) notify.failed('Pas encore en ligne', warning)
      else {
        play('success')
        setOnline(true)
      }
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  /** Code the pages can show goes back to the pages; the rest stays code. */
  const applyCode = (json: any) => {
    past.current = [...past.current.slice(-29), latest.current]
    setCanUndo(true)
    const next = open({ ...form, flow_json: json })
    setDraft((d) => ({ ...d, screens: next.screens, code: next.code }))
  }
  const tryAtMeta = async () => {
    // Opened at once: browsers block a window that comes after the wait
    const page = window.open('', '_blank')
    try {
      await save()
      const { url } = await api(`/api/whatsapp/flows/${form.id}/preview`, organizationId, { method: 'POST' })
      if (page) page.location.href = url
      else notify.info('Aperçu prêt', undefined, { label: 'Ouvrir', onClick: () => window.open(url, '_blank') })
    } catch (e: any) {
      page?.close()
      notify.failed('Aperçu indisponible', e.message)
    }
  }
  const destroy = async () => {
    setBusy(true)
    try {
      saved.current = latest.current
      await api('/api/whatsapp/flows', organizationId, { method: 'DELETE', body: { flowId: form.id } })
      router.push('/dashboard/flows')
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(false)
    }
  }

  const live = status === 'PUBLISHED'
  const note = saving === 'busy' ? 'Enregistrement…' : saving === 'failed' ? 'Non enregistré' : saving === 'saved' ? 'Enregistré' : ''

  return (
    <div className="flex h-full flex-col">
      <header className="z-30 flex h-16 shrink-0 items-center gap-2 px-3 lg:px-4">
        <Link href="/dashboard/flows" aria-label="Retour aux formulaires" className="press flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/70 hover:text-foreground">
          <ChevronLeft className="size-5" />
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            value={name}
            readOnly={!canEdit}
            aria-label="Nom du formulaire"
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={() => {
              const next = name.trim()
              if (!next) return setName(form.name)
              if (next !== form.name) patch({ name: next }).then(() => (form.name = next), (e) => notify.failed(e.message))
            }}
            className="min-w-0 max-w-full truncate rounded-lg bg-transparent px-2 py-1 font-heading text-[16px] font-semibold tracking-tight outline-none [field-sizing:content] hover:bg-secondary/60 focus:bg-card"
          />
          {live && !pending && <Chip tone="green" className="max-sm:hidden">En ligne</Chip>}
          <span role="status" className={cn('hidden text-[12.5px] sm:block', saving === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{note}</span>
        </div>
        {canEdit && <Button variant="ghost" size="icon" aria-label="Annuler la dernière modification" title="Annuler" className="max-sm:hidden" disabled={!canUndo} onClick={undo}><Icon name="undo" size={19} /></Button>}
        <Button variant="secondary" className="max-sm:hidden" onClick={() => (draft.code ? void tryAtMeta() : setTrying(true))}><Icon name="play" size={17} />Essayer</Button>
        {canEdit && (!live || pending) && <Button loading={busy} onClick={() => void publish()}>Publier</Button>}
        <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus" ><MoreHorizontal className="size-5" /></Button>}>
          <span className="sm:hidden">
            <MenuItem onClick={() => (draft.code ? void tryAtMeta() : setTrying(true))}><Icon name="play" size={18} />Essayer</MenuItem>
            {canEdit && <MenuItem disabled={!canUndo} onClick={undo}><Icon name="undo" size={18} />Annuler la modification</MenuItem>}
          </span>
          {canEdit && !draft.code && <MenuItem onClick={() => void tryAtMeta()}><Icon name="eye" size={18} />Aperçu chez Meta</MenuItem>}
          <MenuItem onClick={() => setCoding(true)}><Icon name="code" size={18} />Code</MenuItem>
          {canEdit && <MenuItem danger onClick={() => setDeleting(true)}><Icon name="trash" size={18} />Supprimer</MenuItem>}
        </Menu>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" onClick={(e) => e.target === e.currentTarget && activate(null)}>
        <div className="mx-auto w-full max-w-[560px] px-4 pb-32 pt-1 sm:px-6" onClick={(e) => e.target === e.currentTarget && activate(null)}>
          <Segmented className="mx-auto mb-6" label="Vue" options={[{ value: 'form', label: 'Formulaire' }, { value: 'answers', label: 'Réponses', count: answers.length }]} value={tab} onChange={setTab} />
          {tab === 'answers' ? (
            <Answers name={name} fields={formFields(draft.code ?? { _whatooz_visual_state: screens })} answers={answers} online={live} organizationId={organizationId} />
          ) : (
            <div onClick={(e) => e.target === e.currentTarget && activate(null)}>
              {/* What the customer receives first */}
              <section aria-label="Message envoyé" className="mx-auto w-full max-w-[330px]" onFocusCapture={() => activate(null)}>
                <div className="rounded-[20px] rounded-tl-md bg-card shadow-card">
                  <Editable value={draft.message} readOnly={!canEdit} multiline label="Message" placeholder="Votre message" maxLength={1024} onChange={(message) => setDraft((d) => ({ ...d, message }))} className="px-4 pb-3 pt-3.5 text-[14.5px] leading-relaxed" />
                  <div className="flex items-center justify-center gap-2 border-t px-4 text-[var(--tone-blue)]">
                    <Icon name="form" size={17} />
                    <input value={draft.button} readOnly={!canEdit} aria-label="Bouton du message" placeholder="Répondre" maxLength={20} onChange={(e) => setDraft((d) => ({ ...d, button: e.target.value }))} className="h-11 min-w-0 bg-transparent text-[14.5px] font-medium outline-none [field-sizing:content] placeholder:text-current placeholder:opacity-60" />
                  </div>
                </div>
              </section>

              {draft.code && (
                <>
                  <Join />
                  <CodeForm json={draft.code} formId={form.id} organizationId={organizationId} canEdit={canEdit} onOpen={() => setCoding(true)} />
                </>
              )}
              {!draft.code && screens.map((s, i) => (
                <div key={s.id}>
                  <Join />
                  <PageCard index={i} count={screens.length}>
                    <div className={cn('flex items-center gap-2 border-b px-5 py-3.5', canEdit && screens.length > 1 && 'pl-12')}>
                      <input value={s.title} readOnly={!canEdit} aria-label={`Titre de la page ${i + 1}`} placeholder={screens.length > 1 ? `Titre de la page ${i + 1}` : 'Titre'} maxLength={30} onFocus={() => activate(null)} onChange={(e) => setPage(i, { title: e.target.value })} className="min-w-0 flex-1 bg-transparent text-center font-heading text-[16px] font-semibold tracking-tight outline-none placeholder:text-muted-foreground/60" />
                      {canEdit && screens.length > 1 && (
                        <Menu trigger={<Button variant="ghost" size="icon-sm" aria-label={`Actions de la page ${i + 1}`} className="-mr-2"><MoreHorizontal className="size-4" /></Button>}>
                          {i > 0 && <MenuItem onClick={() => change(swap(screens, i, i - 1))}>Monter la page</MenuItem>}
                          {i < screens.length - 1 && <MenuItem onClick={() => change(swap(screens, i, i + 1))}>Descendre la page</MenuItem>}
                          <MenuSeparator />
                          <MenuItem danger onClick={() => removePage(i)}><Icon name="trash" size={18} />Supprimer la page</MenuItem>
                        </Menu>
                      )}
                    </div>
                    <Reorder.Group as="div" axis="y" values={bodyOf(s)} onReorder={(body) => setBody(i, body)} className="px-2 pt-2 lg:px-3">
                      <AnimatePresence initial={false}>
                        {bodyOf(s).map((c) => (
                          <Item
                            key={c.id}
                            value={c}
                            onDragStart={() => {
                              past.current = [...past.current.slice(-29), latest.current]
                              setCanUndo(true)
                            }}
                          >
                            {(drag) => (
                              <Question
                                c={c}
                                drag={drag}
                                active={canEdit && active === c.id}
                                canEdit={canEdit}
                                onActivate={() => activate(c.id)}
                                onChange={(next) => setBody(i, bodyOf(s).map((x) => (x.id === c.id ? { ...x, ...next } : x)), !('label' in next || 'helper_text' in next || 'options' in next))}
                                onRemove={() => {
                                  play('off')
                                  setBody(i, bodyOf(s).filter((x) => x.id !== c.id), true)
                                }}
                                onCopy={() => {
                                  const twin = { ...c, id: `c_${crypto.randomUUID().slice(0, 8)}`, ...(!isText(c) && { name: `question_${crypto.randomUUID().slice(0, 8)}`, unnamed: true }) }
                                  setBody(i, bodyOf(s).flatMap((x) => (x.id === c.id ? [x, twin] : [x])), true)
                                  setActive(twin.id)
                                }}
                                pages={screens.map((x, index) => ({ index, title: x.title })).filter((x) => x.index !== i)}
                                onMove={(to) => change(screens.map((x, j) => (j === i ? { ...x, components: x.components.filter((y) => y.id !== c.id) } : j === to ? { ...x, components: [...bodyOf(x), c, ...x.components.filter((y) => y.type === 'Footer')] } : x)))}
                              />
                            )}
                          </Item>
                        ))}
                      </AnimatePresence>
                    </Reorder.Group>
                    {canEdit && (
                      <div className="px-3 pb-1 lg:px-4">
                        <Menu align="start" className="max-h-[min(420px,var(--available-height))] overflow-y-auto" trigger={<button type="button" className="press flex h-12 w-full items-center gap-2.5 rounded-[18px] px-3 text-[14.5px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"><Icon name="add" size={21} />Ajouter</button>}>
                          <MenuLabel>Une question</MenuLabel>
                          {KINDS.filter((k) => !['title', 'text'].includes(k.key)).map((k) => <MenuItem key={k.key} onClick={() => add(i, k)}><Icon name={k.icon} size={19} />{k.label}</MenuItem>)}
                          <MenuSeparator />
                          {KINDS.filter((k) => ['title', 'text'].includes(k.key)).map((k) => <MenuItem key={k.key} onClick={() => add(i, k)}><Icon name={k.icon} size={19} />{k.label}</MenuItem>)}
                        </Menu>
                      </div>
                    )}
                    <div className="p-4 pt-3">
                      <input
                        value={footerOf(s)?.label ?? ''}
                        readOnly={!canEdit}
                        aria-label={`Bouton de la page ${i + 1}`}
                        placeholder={i === screens.length - 1 ? 'Envoyer' : 'Continuer'}
                        maxLength={35}
                        onFocus={() => activate(null)}
                        onChange={(e) => setPage(i, { components: [...bodyOf(s), { ...(footerOf(s) ?? { id: `footer_${s.id}`, type: 'Footer' }), label: e.target.value }] })}
                        className="h-11 w-full rounded-full bg-whatsapp text-center text-[14.5px] font-semibold text-white outline-none placeholder:text-white focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-card"
                      />
                    </div>
                  </PageCard>
                </div>
              ))}
              {canEdit && !draft.code && screens.length < 10 && (
                <>
                  <Join />
                  <button type="button" onClick={() => { play('drop'); change([...screens, newPage()]) }} className="press mx-auto flex h-11 items-center gap-2 rounded-full bg-card px-5 text-[14px] font-medium shadow-card hover:shadow-[0_6px_20px_-10px_rgb(0_0_0/0.25)]">
                    <Icon name="add" size={19} />
                    Ajouter une page
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <CodeEditor open={coding} onOpenChange={setCoding} canEdit={canEdit} code={coding ? writeCode(draft.code ?? FlowJsonSerializer.serialize(withNames(screens))) : ''} onApply={applyCode} />
      <FormPreview screens={screens} open={trying} onOpenChange={setTrying} />
      <Dialog open={online} onOpenChange={setOnline} title="Formulaire en ligne" description="Vos clients peuvent y répondre dans WhatsApp.">
        <List className="mb-0 [&>div]:bg-secondary/50 [&>div]:shadow-none">
          <Row icon="chat" tone="blue" title="L’envoyer à un client" href="/dashboard/inbox" />
          <Row icon="automation" tone="amber" title="L’envoyer automatiquement" href="/dashboard/automations?nouvelle=1" />
        </List>
      </Dialog>
      <Confirm open={deleting} onOpenChange={setDeleting} title={`Supprimer « ${name} » ?`} description="Les réponses déjà reçues restent dans vos conversations. Les automatisations qui l’envoient s’arrêteront à cette étape." action="Supprimer" loading={busy} onConfirm={() => void destroy()} />
    </div>
  )
}

const swap = <T,>(list: T[], a: number, b: number) => list.map((x, i) => (i === a ? list[b] : i === b ? list[a] : x))
const Join = () => <span aria-hidden className="mx-auto my-2 block h-6 w-0.5 rounded-full bg-border" />
/** A page, as it opens on the customer's phone */
const PageCard = ({ index, count, children }: { index: number; count: number; children: React.ReactNode }) => (
  <motion.section layout="position" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', duration: 0.35, bounce: 0 }} aria-label={count > 1 ? `Page ${index + 1}` : 'Formulaire'} className="rounded-3xl bg-card shadow-card">
    {children}
  </motion.section>
)
function Item({ value, onDragStart, children }: { value: VisualComponent; onDragStart: () => void; children: (drag: ReturnType<typeof useDragControls>) => React.ReactNode }) {
  const drag = useDragControls()
  return (
    <Reorder.Item as="div" id={value.id} value={value} dragListener={false} dragControls={drag} onDragStart={onDragStart} onDragEnd={() => play('drop')} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ type: 'spring', duration: 0.32, bounce: 0 }} whileDrag={{ scale: 1.01, zIndex: 10 }} className="relative">
      {children(drag)}
    </Reorder.Item>
  )
}
