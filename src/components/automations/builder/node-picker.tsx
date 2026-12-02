'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BLOCKS, CATEGORIES, type BlockCategory, type BlockDef } from './node-catalog'

interface NodePickerProps {
  open: boolean
  onClose: () => void
  onPick: (block: BlockDef) => void
  /** Hide triggers when adding after an existing step */
  allowTriggers: boolean
}

export function NodePicker({ open, onClose, onPick, allowTriggers }: NodePickerProps) {
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<BlockCategory | 'all'>('all')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCat(allowTriggers ? 'triggers' : 'all')
    const t = setTimeout(() => inputRef.current?.focus(), 80)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, allowTriggers, onClose])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return BLOCKS.filter((b) => allowTriggers || b.category !== 'triggers')
      .filter((b) => (q ? true : cat === 'all' || b.category === cat))
      .filter((b) => !q || `${b.label} ${b.description} ${b.keywords ?? ''}`.toLowerCase().includes(q))
  }, [query, cat, allowTriggers])

  if (!open) return null
  const cats = CATEGORIES.filter((c) => allowTriggers || c.id !== 'triggers')

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-border bg-background shadow-2xl animate-in slide-in-from-bottom-8 duration-200 sm:max-h-[70vh] sm:max-w-lg sm:rounded-3xl">
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-muted sm:hidden" />
        <div className="flex items-center gap-2 border-b border-border p-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une étape (message, sheets, paiement…)"
              className="h-11 w-full rounded-xl bg-muted/60 pl-9 pr-3 text-[15px] text-foreground outline-none ring-[#fe5105]/30 placeholder:text-muted-foreground focus:ring-2"
            />
          </div>
          <button onClick={onClose} aria-label="Fermer" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!query && (
          <div className="flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2.5 [scrollbar-width:none]">
            {[{ id: 'all' as const, label: 'Tout' }, ...cats].map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                className={cn(
                  'h-8 shrink-0 rounded-full px-3 text-xs font-semibold transition',
                  cat === c.id ? 'bg-[#fe5105] text-white' : 'bg-muted text-muted-foreground hover:text-foreground'
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        <ul className="flex-1 overflow-y-auto px-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
          {list.map((b) => (
            <li key={b.key}>
              <button
                onClick={() => onPick(b)}
                className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition hover:bg-muted active:scale-[0.99]"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card"
                  style={{ boxShadow: `inset 0 0 18px -8px ${b.accent}` }}
                >
                  {b.icon(24)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">{b.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{b.description}</span>
                </span>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Aucune étape trouvée</li>}
        </ul>
      </div>
    </div>
  )
}
