'use client'

import { useMemo } from 'react'
import { Plus } from 'lucide-react'
import { Icon } from '@/components/ui/icon'
import { blockOf, exitsOf, missingOf, titleOf } from '@/lib/automations/blocks'
import { cn } from '@/lib/utils'
import { useBuilder, type Spot } from './context'

/** On a phone, the path reads from top to bottom. */
export function Outline() {
  const { nodes, edges } = useBuilder()
  const trigger = nodes.find((n) => n.type === 'triggerNode')
  // A step reached by two paths is drawn once; the other path says where it goes
  const joins = useMemo(() => {
    const seen = new Set<string>()
    const again = new Set<string>()
    const walk = (id: string) => {
      seen.add(id)
      const node = nodes.find((n) => n.id === id)
      const order = (node && exitsOf(node)?.map(([exit]) => exit)) ?? []
      const out = edges.filter((e) => e.source === id).sort((a, b) => order.indexOf(a.sourceHandle ?? '') - order.indexOf(b.sourceHandle ?? ''))
      for (const e of out) {
        if (seen.has(e.target)) again.add(e.id)
        else walk(e.target)
      }
    }
    if (trigger) walk(trigger.id)
    return again
  }, [nodes, edges, trigger])
  return <div className="mx-auto h-full max-w-md overflow-y-auto px-4 pb-32 pt-4">{trigger && <Path id={trigger.id} joins={joins} />}</div>
}

function Path({ id, joins, edge }: { id: string; joins: Set<string>; edge?: string }) {
  const { nodes, edges, selected, states, canEdit, select } = useBuilder()
  const node = nodes.find((n) => n.id === id)
  if (!node) return null
  if (edge && joins.has(edge)) return <p className="px-2 py-2 text-[13px] text-muted-foreground">Rejoint « {titleOf(node)} »</p>
  const block = blockOf(node)
  const exits = exitsOf(node)
  const missing = missingOf(node)
  const state = states[id]
  const next = (exit: string | null) => edges.filter((e) => e.source === id && (exit === null || (e.sourceHandle ?? null) === exit))

  return (
    <>
      <button
        type="button"
        onClick={() => select(id)}
        className={cn(
          'press flex w-full items-center gap-3 rounded-[20px] bg-card p-3 text-left shadow-card ring-1 ring-transparent transition-shadow',
          selected === id && 'ring-2 ring-brand',
          state === 'running' && 'ring-2 ring-brand/70',
          state === 'done' && 'ring-2 ring-success',
          state === 'failed' && 'ring-2 ring-destructive'
        )}
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-background">
          <Icon name={block?.icon ?? 'help'} tone={block?.tone ?? 'gray'} size={26} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-medium">{titleOf(node)}</span>
          {(missing || block?.summary) && <span className={cn('block truncate text-[13px]', missing ? 'text-warning' : 'text-muted-foreground')}>{missing || block!.summary!(node.data as any)}</span>}
        </span>
        {missing && <span className="size-2.5 rounded-full bg-[var(--tone-amber)]" />}
      </button>
      {exits ? (
        exits.map(([exit, label], i) => (
          <div key={exit} className={cn('ml-8 border-l-[1.5px] border-foreground/12 pl-4 pt-3', i === exits.length - 1 && 'pb-1')}>
            <p className="mb-2 text-[12.5px] font-medium text-muted-foreground">{label}</p>
            {next(exit).length ? next(exit).map((e) => <Path key={e.id} id={e.target} joins={joins} edge={e.id} />) : canEdit && <Add spot={{ source: id, exit }} />}
          </div>
        ))
      ) : (
        <>
          {next(null).map((e) => (
            <div key={e.id}>
              <Joint spot={{ edge: e.id }} />
              <Path id={e.target} joins={joins} edge={e.id} />
            </div>
          ))}
          {!next(null).length && canEdit && <div className="ml-8 border-l-[1.5px] border-foreground/12 pb-1 pl-4 pt-3"><Add spot={{ source: id, exit: null }} /></div>}
        </>
      )}
    </>
  )
}

function Joint({ spot }: { spot: Spot }) {
  const { canEdit, addAt } = useBuilder()
  return (
    <div className="relative ml-8 h-9 border-l-[1.5px] border-foreground/12">
      {canEdit && (
        <button type="button" aria-label="Ajouter une étape ici" onClick={() => addAt(spot)} className="press absolute left-0 top-1/2 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-card text-muted-foreground shadow-card ring-1 ring-border after:absolute after:-inset-2">
          <Plus className="size-3.5" />
        </button>
      )}
    </div>
  )
}

function Add({ spot }: { spot: Spot }) {
  const { addAt } = useBuilder()
  return (
    <button type="button" onClick={() => addAt(spot)} className="press flex h-11 w-full items-center gap-2 rounded-2xl border-[1.5px] border-dashed border-foreground/15 px-3.5 text-[13.5px] font-medium text-muted-foreground active:bg-card">
      <Plus className="size-4" />
      Ajouter une étape
    </button>
  )
}
