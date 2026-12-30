'use client'

import { useState } from 'react'
import { Icon } from '@/components/ui/icon'
import { SearchField } from '@/components/ui/search-field'
import { BLOCKS, GROUPS, type Block } from '@/lib/automations/blocks'

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** What can come next. */
export function Picker({ onPick }: { onPick: (block: Block) => void }) {
  const [query, setQuery] = useState('')
  const q = fold(query.trim())
  const match = (b: Block) => !q || fold(`${b.label} ${b.hint} ${b.words ?? ''}`).includes(q)
  const groups = GROUPS.map((g) => ({ ...g, blocks: BLOCKS.filter((b) => b.group === g.id && match(b)) })).filter((g) => g.blocks.length)

  return (
    <div>
      <SearchField value={query} onChange={setQuery} placeholder="Chercher une étape" className="mb-4 bg-input shadow-none" />
      {groups.map((g) => (
        <section key={g.id} className="mb-4">
          <h3 className="mb-1 px-1 font-sans text-[12.5px] font-medium tracking-normal text-muted-foreground">{g.label}</h3>
          <div className="grid grid-cols-1 gap-0.5">
            {g.blocks.map((b) => (
              <BlockRow key={b.key} block={b} onClick={() => onPick(b)} />
            ))}
          </div>
        </section>
      ))}
      {!groups.length && <p className="py-10 text-center text-[14px] text-muted-foreground">Rien sous ce nom.</p>}
    </div>
  )
}

export function BlockRow({ block, onClick, active }: { block: Block; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="press -mx-2 flex items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-muted aria-pressed:bg-muted">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-background">
        <Icon name={block.icon} tone={block.tone} size={24} />
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] font-medium leading-tight">{block.label}</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">{block.hint}</span>
      </span>
    </button>
  )
}
