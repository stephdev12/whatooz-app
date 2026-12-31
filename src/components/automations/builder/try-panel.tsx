'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { fieldClass, Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { api } from '@/lib/api'
import { blockOf } from '@/lib/automations/blocks'
import type { Memory, Shown, simulate } from '@/lib/automations/simulate'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import type { FormField } from '@/lib/whatsapp/flows/fields'
import { matchesKeywords } from '@/lib/whatsapp/inbound/parse'
import { useBuilder, type StepState } from './context'
import { clean } from './graph'

type Result = Awaited<ReturnType<typeof simulate>>
type Line = { from: 'customer' | 'business' | 'note' | 'error'; text: string; button?: string; choices?: string[] }

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
const START: Memory = { contact: { name: 'Awa Ndiaye', phone: '221770000000', tags: [] }, variables: {} }
const ORDER = { id: 'essai', total: 15000, total_amount: 15000, currency: 'XAF' }

/** Be the customer: nothing is sent for real. The path lights up on the drawing. */
export function TryPanel({ onStates }: { onStates: (states: Record<string, StepState>) => void }) {
  const { organizationId, nodes, edges, forms } = useBuilder()
  const [lines, setLines] = useState<Line[]>([])
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [wait, setWait] = useState<Result['wait']>(null)
  const [form, setForm] = useState<FormField[] | null>(null)
  const [over, setOver] = useState(false)
  const memory = useRef<Memory>(START)
  const states = useRef<Record<string, StepState>>({})
  const alive = useRef(true)
  const bottom = useRef<HTMLDivElement>(null)

  const trigger = nodes.find((n) => n.type === 'triggerNode')
  const type = (trigger?.data as any)?.triggerType ?? 'keyword'
  const words = ((trigger?.data as any)?.triggerValue ?? '') as string
  const spoken = type === 'keyword' || type === 'first_message' || type === 'api_request'

  const paint = useCallback(
    (next: Record<string, StepState>) => {
      states.current = next
      onStates(next)
    },
    [onStates]
  )
  const restart = useCallback(() => {
    memory.current = START
    setLines([])
    setWait(null)
    setForm(null)
    setOver(false)
    paint({})
  }, [paint])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      onStates({})
    }
  }, [onStates])
  useEffect(() => {
    void bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [lines, busy, wait])

  const say = (line: Line) => setLines((all) => [...all, line])

  const go = async (input: { text?: string; said?: string; memory?: Partial<Memory>; timedOut?: boolean; answers?: Record<string, unknown> }) => {
    if (busy) return
    const resuming = wait && !over
    if (!resuming) {
      memory.current = { ...START, ...input.memory }
      paint({})
      if (over) setLines([])
    }
    if (input.said) say({ from: 'customer', text: input.said })
    setOver(false)
    setForm(null)
    setText('')
    if (!resuming && type === 'keyword' && !matchesKeywords(input.text ?? '', words)) {
      say({ from: 'note', text: `Aucun des mots attendus (${words}) : elle ne démarre pas.` })
      setOver(true)
      return
    }
    setBusy(true)
    setWait(null)
    try {
      const graph = clean({ nodes, edges })
      const result: Result = await api('/api/whatsapp/automations/test', organizationId, {
        body: {
          ...graph,
          text: input.text ?? '',
          memory: memory.current,
          ...(resuming && { resume: { kind: wait.kind, nodeId: wait.nodeId, nextNodeIds: wait.nextNodeIds, timeoutNodeIds: wait.timeoutNodeIds, saveAs: wait.saveAs, timedOut: input.timedOut, answers: input.answers } }),
        },
      })
      memory.current = result.memory
      let failed = false
      const from = resuming ? wait.nodeId : trigger?.id
      if (from) paint({ ...states.current, [from]: 'done' })
      for (const s of result.steps) {
        if (!alive.current) return
        const node = nodes.find((n) => n.id === s.nodeId)
        const waiting = result.wait?.nodeId === s.nodeId && node?.type === 'waitNode'
        paint({ ...states.current, [s.nodeId]: 'running' })
        await pause(s.shown && s.shown.kind !== 'note' ? 520 : 260)
        if (!alive.current) return
        if (s.status === 'failed') {
          failed = true
          paint({ ...states.current, [s.nodeId]: 'failed' })
          play('error')
          say({ from: 'error', text: s.error ?? 'Cette étape a échoué' })
          continue
        }
        if (!waiting) paint({ ...states.current, [s.nodeId]: 'done' })
        if (s.shown) show(s.shown)
        else if (node?.type === 'delayNode') say({ from: 'note', text: `${blockOf(node)?.summary?.(node.data as any)} plus tard` })
        else if (node?.type === 'conditionNode' && s.result !== undefined) say({ from: 'note', text: `${blockOf(node)?.summary?.(node.data as any)} : ${s.result ? 'oui' : 'non'}` })
      }
      if (result.wait) {
        setWait(result.wait)
        if (result.wait.kind === 'flow_response') setForm(result.steps.findLast((s) => s.shown?.fields)?.shown?.fields ?? [])
      } else {
        setOver(true)
        if (!failed) play('success')
      }
    } catch (e: any) {
      say({ from: 'error', text: e.message })
      play('error')
      setOver(true)
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const show = (s: Shown) => {
    if (s.kind !== 'note') play('receive')
    say({ from: s.kind === 'note' ? 'note' : 'business', text: s.text, button: s.button, choices: s.choices })
  }

  const startForm = type === 'flow_completed' ? (forms.find((f) => f.id === words)?.fields ?? []) : null
  const asking = wait ? wait.kind === 'reply' : spoken
  const send = () => {
    const said = text.trim()
    if (said && asking) void go({ text: said, said })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="-mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-3" aria-live="polite">
        {!lines.length && !busy && (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <Icon name="play" tone="orange" size={40} />
            <p className="mt-3 text-[15px] font-semibold">Prenez la place du client</p>
            <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">Rien n’est envoyé, débité ni enregistré.</p>
            {spoken && (
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {(words.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 4).concat(words.trim() ? [] : ['Bonjour'])).map((w) => (
                  <Button key={w} size="sm" variant="secondary" onClick={() => void go({ text: w, said: w })}>{w}</Button>
                ))}
              </div>
            )}
          </div>
        )}
        {lines.map((l, i) =>
          l.from === 'note' || l.from === 'error' ? (
            <p key={i} className={cn('animate-in-up px-4 py-0.5 text-center text-[12.5px] leading-snug', l.from === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{l.text}</p>
          ) : (
            <div key={i} className={cn('flex', l.from === 'customer' ? 'animate-bubble-out justify-end' : 'animate-bubble-in')}>
              <div className={cn('max-w-[84%] overflow-hidden rounded-2xl text-[14px] leading-snug', l.from === 'customer' ? 'rounded-br-md bg-bubble-out' : 'rounded-bl-md bg-bubble-in')}>
                <p className="whitespace-pre-wrap break-words px-3.5 py-2.5">{l.text}</p>
                {l.choices?.map((c) => (
                  <button key={c} type="button" disabled={i !== lines.length - 1 || !wait || busy} onClick={() => void go({ text: c, said: c })} className="block w-full border-t px-3.5 py-2.5 text-center text-[13.5px] font-medium text-brand transition-colors enabled:hover:bg-foreground/5 disabled:opacity-45">
                    {c}
                  </button>
                ))}
                {l.button && <p className="border-t px-3.5 py-2 text-center text-[13.5px] font-medium text-brand">{l.button}</p>}
              </div>
            </div>
          )
        )}
        {over && !busy && (
          <div className="flex animate-in-up flex-col items-center gap-2.5 py-4">
            <p className="text-[12.5px] text-muted-foreground">Fin du parcours</p>
            <Button size="sm" variant="secondary" onClick={restart}><Icon name="refresh" size={16} />Recommencer</Button>
          </div>
        )}
        <div ref={bottom} />
      </div>

      {!busy && !over && wait && wait.timeoutNodeIds.length > 0 && (
        <Button variant="ghost" size="sm" className="mb-2 self-center" onClick={() => void go({ timedOut: true })}>Ne pas répondre</Button>
      )}
      {!busy && !over && (form || (!wait && startForm)) ? (
        <Answers fields={form ?? startForm!} onSend={(answers, said) => void go(form ? { answers, said, text: said } : { memory: { flowResponse: answers, variables: answers }, said, text: said })} />
      ) : !wait && !over && !spoken && !startForm ? (
        <Button size="lg" loading={busy} onClick={() => void go({ memory: { order: ORDER, variables: { amount: 15000, order_id: 'essai' } } })}>
          {type === 'order_created' ? 'Commander pour 15 000 FCFA' : type === 'payment_failed' ? 'Échouer un paiement de 15 000 FCFA' : 'Payer 15 000 FCFA'}
        </Button>
      ) : over ? null : (
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} disabled={!asking || busy} aria-label="Votre message de client" placeholder={asking ? 'Écrire comme le client' : ''} className={cn(fieldClass, 'h-11 rounded-full pl-4 pr-12')} />
          <button type="submit" aria-label="Envoyer" disabled={!text.trim() || !asking || busy} className="press absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-25">
            <ArrowUp className="size-4" />
          </button>
        </form>
      )}
    </div>
  )
}

function Answers({ fields, onSend }: { fields: FormField[]; onSend: (answers: Record<string, unknown>, said: string) => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const set = (name: string, value: string) => setAnswers((a) => ({ ...a, [name]: value }))
  return (
    <form
      className="max-h-[50%] space-y-2 overflow-y-auto rounded-2xl bg-muted p-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSend(answers, fields.length ? fields.map((f) => `${f.label} : ${f.options.find((o) => o.id === answers[f.name])?.title ?? (answers[f.name] || '…')}`).join('\n') : 'Formulaire rempli')
      }}
    >
      {fields.map((f) =>
        f.options.length ? (
          <Select key={f.name} aria-label={f.label} value={answers[f.name] ?? ''} onValueChange={(v) => set(f.name, v)} className="[&>select]:bg-card">
            <option value="" disabled>{f.label}</option>
            {f.options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </Select>
        ) : (
          <Input key={f.name} aria-label={f.label} type={f.type === 'DatePicker' ? 'date' : 'text'} placeholder={f.label} value={answers[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)} className="bg-card" />
        )
      )}
      <Button type="submit" className="w-full">Envoyer le formulaire</Button>
    </form>
  )
}
