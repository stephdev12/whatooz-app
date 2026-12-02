'use client'

import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { BLOCKS, CATEGORIES } from './node-catalog'
import { useBuilderUI } from './builder-context'

/** Desktop palette: drag a block onto the canvas, or click to add it. */
export function Sidebar() {
  const [search, setSearch] = useState('')
  const { addBlock } = useBuilderUI()

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return BLOCKS.filter((b) => !q || `${b.label} ${b.description} ${b.keywords ?? ''}`.toLowerCase().includes(q))
  }, [search])

  const onDragStart = (event: React.DragEvent, nodeType: string, label: string, subType?: string) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify({ nodeType, label, subType }))
    event.dataTransfer.effectAllowed = 'move'
  }

  return (
    <aside className="relative z-10 flex h-full w-72 select-none flex-col border-r border-border bg-card">
      <div className="space-y-2 border-b border-border p-4">
        <h2 className="text-sm font-semibold text-foreground">Étapes</h2>
        <p className="text-xs text-muted-foreground">Glissez sur le canevas ou cliquez pour ajouter</p>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher…"
            className="h-9 w-full rounded-lg border border-border bg-muted/50 pl-8 pr-3 text-xs text-foreground outline-none focus:ring-1 focus:ring-[#fe5105]"
          />
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-3">
        {CATEGORIES.map((cat) => {
          const items = filtered.filter((b) => b.category === cat.id)
          if (!items.length) return null
          return (
            <div key={cat.id} className="space-y-1">
              <div className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{cat.label}</div>
              {items.map((b) => (
                <div
                  key={b.key}
                  draggable
                  onDragStart={(e) => onDragStart(e, b.nodeType, b.label, b.subType)}
                  onClick={() => addBlock?.(b)}
                  className="group flex cursor-grab items-center gap-2.5 rounded-xl border border-transparent p-2 transition hover:border-border hover:bg-background active:cursor-grabbing"
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background"
                    style={{ boxShadow: `inset 0 0 14px -8px ${b.accent}` }}
                  >
                    {b.icon(20)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-foreground">{b.label}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{b.description}</span>
                  </span>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
