'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import type { VisualComponent, VisualScreen } from '@/lib/whatsapp/flows/validator'
import { filesOf, isPicker } from '@/lib/whatsapp/flows/parser'
import { Icon } from '@/components/ui/icon'
import { bodyOf, footerOf, isText } from './kinds'

type Answers = Record<string, string | string[] | boolean>

/** Fill it in as a customer would. Nothing is saved. */
export function FormPreview({ screens, open, onOpenChange }: { screens: VisualScreen[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [page, setPage] = useState(0)
  const [answers, setAnswers] = useState<Answers>({})
  const [sent, setSent] = useState(false)
  const again = () => {
    setPage(0)
    setAnswers({})
    setSent(false)
  }
  const screen = screens[Math.min(page, screens.length - 1)]
  const last = page >= screens.length - 1
  const ready = screen && bodyOf(screen).every((c) => isText(c) || !c.required || !c.name || (Array.isArray(answers[c.name]) ? (answers[c.name] as string[]).length : answers[c.name]))
  const set = (name: string, value: Answers[string]) => setAnswers((a) => ({ ...a, [name]: value }))

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setTimeout(again, 250)
      }}
      title={sent ? 'Réponses reçues' : screen?.title || 'Aperçu'}
      className="sm:h-[640px]"
      footer={
        sent ? (
          <Button variant="secondary" className="w-full" onClick={again}>Recommencer</Button>
        ) : (
          <div className="flex w-full gap-2">
            {page > 0 && <Button size="lg" variant="secondary" onClick={() => setPage(page - 1)}>Retour</Button>}
            <Button
              size="lg"
              className="flex-1 bg-whatsapp text-white hover:bg-whatsapp/90"
              disabled={!ready}
              onClick={() => {
                play(last ? 'send' : 'on')
                if (last) setSent(true)
                else setPage(page + 1)
              }}
            >
              {(screen && footerOf(screen)?.label) || (last ? 'Envoyer' : 'Continuer')}
            </Button>
          </div>
        )
      }
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={sent ? 'sent' : page} initial={{ opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -28 }} transition={{ type: 'spring', duration: 0.35, bounce: 0 }} className="space-y-5">
          {sent
            ? screens.flatMap(bodyOf).filter((c) => c.name && !isText(c)).map((c) => (
                <div key={c.id}>
                  <p className="text-[13px] text-muted-foreground">{c.label}</p>
                  <p className="text-[15px]">{read(answers[c.name!])}</p>
                </div>
              ))
            : screen && bodyOf(screen).map((c) => <Live key={c.id} c={c} value={answers[c.name ?? '']} onChange={(v) => set(c.name!, v)} />)}
        </motion.div>
      </AnimatePresence>
    </Dialog>
  )
}
const read = (v?: Answers[string]) => (v === true ? 'Oui' : Array.isArray(v) ? v.join(', ') || '…' : v || '…')

function Live({ c, value, onChange }: { c: VisualComponent; value?: Answers[string]; onChange: (v: Answers[string]) => void }) {
  if (c.type === 'TextHeading') return <p className="font-heading text-[19px] font-semibold tracking-tight">{c.label}</p>
  if (isText(c)) return <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-muted-foreground">{c.label}</p>
  if (c.type === 'OptIn')
    return (
      <button type="button" role="checkbox" aria-checked={value === true} onClick={() => onChange(value !== true)} className="flex items-start gap-3 text-left text-[14.5px] leading-snug">
        <Mark on={value === true} square />
        {c.label}
      </button>
    )
  const choose = (id: string) => {
    if (c.type !== 'CheckboxGroup') return onChange(id)
    const now = Array.isArray(value) ? value : []
    onChange(now.includes(id) ? now.filter((x) => x !== id) : [...now, id])
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[14.5px] font-medium">
        {c.label}
        {!c.required && <span className="ml-1.5 font-normal text-muted-foreground">facultatif</span>}
      </p>
      {c.type === 'RadioButtons' || c.type === 'CheckboxGroup' ? (
        <div className="overflow-hidden rounded-2xl bg-input">
          {c.options?.filter((o) => o.title).map((o) => {
            const on = Array.isArray(value) ? value.includes(o.title) : value === o.title
            return (
              <button key={o.title} type="button" role={c.type === 'RadioButtons' ? 'radio' : 'checkbox'} aria-checked={on} onClick={() => choose(o.title)} className="flex min-h-12 w-full items-center gap-3 border-b px-3.5 text-left text-[14.5px] last:border-0">
                <span className="flex-1">{o.title}</span>
                <Mark on={on} square={c.type === 'CheckboxGroup'} />
              </button>
            )
          })}
        </div>
      ) : c.type === 'Dropdown' ? (
        <Select aria-label={c.label} value={String(value ?? '')} onValueChange={onChange}>
          <option value="" disabled>Choisir</option>
          {c.options?.filter((o) => o.title).map((o) => <option key={o.title}>{o.title}</option>)}
        </Select>
      ) : isPicker(c) ? (
        <label className="press flex min-h-16 cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-input px-4 py-3 text-center text-[14px] focus-within:ring-2 focus-within:ring-ring">
          <Icon name={c.type === 'PhotoPicker' ? 'camera' : 'file'} size={20} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{Array.isArray(value) && value.length ? value.join(', ') : c.type === 'PhotoPicker' ? 'Prendre ou choisir une photo' : 'Choisir un document'}</span>
          <input type="file" aria-label={c.label} className="sr-only" accept={c.type === 'PhotoPicker' ? 'image/*' : undefined} multiple={filesOf(c) > 1} onChange={(e) => onChange([...(e.target.files ?? [])].slice(0, filesOf(c)).map((f) => f.name))} />
        </label>
      ) : c.type === 'TextArea' ? (
        <Textarea aria-label={c.label} rows={3} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input aria-label={c.label} type={c.type === 'DatePicker' ? 'date' : c.input_type === 'phone' ? 'tel' : (c.input_type ?? 'text')} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
      {c.helper_text && <p className="text-[12.5px] text-muted-foreground">{c.helper_text}</p>}
    </div>
  )
}
const Mark = ({ on, square }: { on: boolean; square?: boolean }) => (
  <span className={cn('flex size-5 shrink-0 items-center justify-center border-[1.5px] transition-colors duration-150', square ? 'rounded-md' : 'rounded-full', on ? 'border-whatsapp bg-whatsapp text-white' : 'border-foreground/25')}>
    {on && <Check className="size-3 animate-pop" strokeWidth={3.5} />}
  </span>
)
