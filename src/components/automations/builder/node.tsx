'use client'

import { memo } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Check, Plus, X } from 'lucide-react'
import { Icon } from '@/components/ui/icon'
import { blockOf, exitsOf, heightOf, missingOf, TILE, titleOf } from '@/lib/automations/blocks'
import { cn } from '@/lib/utils'
import { useBuilder } from './context'
import { exitPoint, openExits } from './graph'
import type { BuilderNode } from './types'

const dot = '!size-2.5 !min-w-0 !min-h-0 !border-2 !border-background !bg-[color-mix(in_oklab,var(--foreground)_32%,var(--background))]'

/** One step: a large icon, its name, and a "+" where the path stops. */
export const StepNode = memo(function StepNode({ id, type, data }: NodeProps<BuilderNode>) {
  const { edges, selected, states, spot, canEdit, select, addAt } = useBuilder()
  const node = { id, type, data, position: { x: 0, y: 0 } } as BuilderNode
  const block = blockOf(node)
  const exits = exitsOf(node)
  const missing = missingOf(node)
  const summary = block?.summary?.(data as any)
  const state = states[id]
  const active = selected === id || (spot && 'source' in spot && spot.source === id)

  return (
    <div className="relative" style={{ width: TILE, height: heightOf(node) }}>
      {type !== 'triggerNode' && <Handle type="target" position={Position.Left} style={{ top: TILE / 2 }} className={dot} isConnectable={canEdit} />}
      <button
        type="button"
        onClick={() => select(id)}
        aria-label={`${titleOf(node)}${missing ? `, ${missing}` : ''}`}
        className={cn(
          'press flex size-full animate-pop items-center justify-center bg-card shadow-[0_1px_2px_rgb(0_0_0/0.05),0_6px_16px_-8px_rgb(0_0_0/0.16)] ring-1 ring-border transition-[box-shadow,transform] duration-200',
          type === 'triggerNode' ? 'rounded-l-[32px] rounded-r-[20px]' : 'rounded-[20px]',
          active && 'ring-2 ring-brand',
          state === 'running' && 'ring-2 ring-brand/70',
          state === 'done' && 'ring-2 ring-success',
          state === 'failed' && 'ring-2 ring-destructive'
        )}
      >
        <Icon name={block?.icon ?? 'help'} tone={block?.tone ?? 'gray'} size={32} />
      </button>
      {state === 'running' && <span aria-hidden className="pointer-events-none absolute -inset-1.5 animate-ping rounded-[24px] ring-2 ring-brand/40 [animation-duration:1s]" />}
      {(state === 'done' || state === 'failed') && (
        <span className={cn('absolute -right-1.5 -top-1.5 flex size-5 animate-pop items-center justify-center rounded-full border-2 border-background text-white', state === 'done' ? 'bg-success' : 'bg-destructive')}>
          {state === 'done' ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
        </span>
      )}
      {missing && !state && <span className="absolute -right-0.5 -top-0.5 size-3.5 animate-pop rounded-full border-2 border-background bg-[var(--tone-amber)]" />}

      <div className="pointer-events-none absolute left-1/2 top-full mt-2.5 w-[152px] -translate-x-1/2 text-center">
        <p className="truncate text-[13px] font-semibold leading-tight">{titleOf(node)}</p>
        {(missing || summary) && <p className={cn('mt-0.5 line-clamp-2 text-[12px] leading-snug', missing ? 'text-warning' : 'text-muted-foreground')}>{missing || summary}</p>}
      </div>

      {(exits ?? ([[null, null]] as [string | null, string | null][])).map(([exit]) => (
        <Handle key={exit ?? 'out'} id={exit ?? undefined} type="source" position={Position.Right} isConnectable={canEdit} className={dot} style={{ top: TILE / 2 + exitPoint(node, exit) }} />
      ))}

      {canEdit &&
        openExits(node, edges).map(([exit, label]) => {
          const waiting = spot && 'source' in spot && spot.source === id && (spot.exit ?? null) === exit
          return (
            <span key={exit ?? 'out'} className="absolute left-full flex h-7 -translate-y-1/2 items-center" style={{ top: TILE / 2 + exitPoint(node, exit) }}>
              <span className="h-px w-6 bg-foreground/25" />
              <button
                type="button"
                aria-label={label ? `Ajouter après « ${label} »` : 'Ajouter une étape'}
                onClick={() => addAt({ source: id, exit })}
                className={cn(
                  'nodrag nopan press relative flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-card text-[12px] font-medium text-muted-foreground shadow-card ring-1 ring-border after:absolute after:-inset-1.5 hover:text-foreground hover:ring-foreground/25',
                  label ? 'pl-1.5 pr-2.5' : 'w-7 justify-center',
                  waiting && 'bg-brand text-white ring-brand hover:text-white'
                )}
              >
                <Plus className="size-4" />
                {label && <span className="max-w-[120px] truncate">{label}</span>}
              </button>
            </span>
          )
        })}
    </div>
  )
})
