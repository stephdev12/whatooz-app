'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { fieldClass, Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { TokenField } from '@/components/ui/token-field'
import { duration, TOKENS, tokenLabel } from '@/lib/automations/blocks'
import { cn } from '@/lib/utils'
import { useBuilder } from './context'

/** Text that can hold what is known at this step. */
export function Words({ value, onChange, label, rows, placeholder }: { value?: string; onChange: (v: string) => void; label: string; rows?: number; placeholder?: string }) {
  const { tokens } = useBuilder()
  return <TokenField value={value ?? ''} onChange={onChange} tokens={tokens} labelOf={tokenLabel} label={label} rows={rows} placeholder={placeholder} />
}

const UNITS = [
  { value: '1', label: 'Minutes', limit: 59 },
  { value: '60', label: 'Heures', limit: 23 },
  { value: '1440', label: 'Jours', limit: 30 },
]
const unitOf = (m: number) => (m >= 1440 && m % 1440 === 0 ? 1440 : m >= 60 && m % 60 === 0 ? 60 : 1)

export function Duration({ value, onChange, presets = [10, 60, 1440, 4320] }: { value: number; onChange: (minutes: number) => void; presets?: number[] }) {
  const [unit, setUnit] = useState(unitOf(value))
  const [draft, setDraft] = useState<string | null>(null)
  const set = (amount: number, u: number) => onChange(Math.min(43200, Math.max(0, Math.round(amount * u))))
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input
          inputMode="numeric"
          aria-label="Durée"
          value={draft ?? String(Math.round((value / unit) * 10) / 10)}
          onChange={(e) => {
            const text = e.target.value.replace(/\D/g, '').slice(0, 4)
            setDraft(text)
            set(Number(text), unit)
          }}
          onBlur={() => setDraft(null)}
          className="w-20 text-center tabular-nums"
        />
        <Segmented
          label="Unité"
          options={UNITS}
          value={String(unit)}
          onChange={(u) => {
            const amount = Math.max(1, Math.round(value / unit))
            setUnit(Number(u))
            set(amount, Number(u))
          }}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((m) => (
          <Pick key={m} active={m === value} onClick={() => { setUnit(unitOf(m)); setDraft(null); onChange(m) }}>
            {duration(m)}
          </Pick>
        ))}
      </div>
    </div>
  )
}

export function Pick({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn('press h-8 rounded-full px-3 text-[13px] font-medium max-lg:h-9', active ? 'bg-foreground text-background' : 'bg-secondary/70 text-muted-foreground hover:text-foreground')}>
      {children}
    </button>
  )
}

/** Several words typed one after the other. */
export function WordList({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const [draft, setDraft] = useState('')
  const words = value.split(',').map((w) => w.trim()).filter(Boolean)
  const add = (text: string) => {
    const more = text.split(',').map((w) => w.trim()).filter((w) => w && !words.some((x) => x.toLowerCase() === w.toLowerCase()))
    if (more.length) onChange([...words, ...more].join(', '))
    setDraft('')
  }
  return (
    <label className={cn(fieldClass, 'flex min-h-11 cursor-text flex-wrap items-center gap-1.5 px-2 py-1.5 focus-within:bg-card focus-within:ring-2 focus-within:ring-ring')}>
      {words.map((w) => (
        <span key={w} className="inline-flex animate-pop items-center gap-1 rounded-full bg-accent py-1 pl-2.5 pr-1 text-[13px] font-medium text-accent-foreground">
          {w}
          <button type="button" aria-label={`Retirer ${w}`} onClick={(e) => { e.preventDefault(); onChange(words.filter((x) => x !== w).join(', ')) }} className="press flex size-5 items-center justify-center rounded-full opacity-60 hover:opacity-100">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        placeholder={words.length ? 'Ajouter' : placeholder}
        aria-label="Ajouter un mot"
        onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add(draft)
          } else if (e.key === 'Backspace' && !draft && words.length) onChange(words.slice(0, -1).join(', '))
        }}
        onBlur={() => add(draft)}
        className="min-w-20 flex-1 bg-transparent px-1.5 py-1 outline-none placeholder:text-muted-foreground/70"
      />
    </label>
  )
}

export { TOKENS }
