'use client'

import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from '@xyflow/react'
import { Plus, X } from 'lucide-react'
import { exitsOf } from '@/lib/automations/blocks'
import { cn } from '@/lib/utils'
import { useBuilder } from './context'

/** Link between two steps. The "+" in the middle slips a step in between. */
export function StepEdge({ id, source, target, sourceHandleId, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }: EdgeProps) {
  const { nodes, states, spot, canEdit, addAt, unlink } = useBuilder()
  const from = nodes.find((n) => n.id === source)
  const exits = from ? exitsOf(from) : null
  const rank = exits?.findIndex(([exit]) => exit === sourceHandleId) ?? -1
  const label = exits?.[rank]?.[1]
  const room = targetX - sourceX
  const bend = room > 70 ? // Clear of the names in the next column, and each exit turns a little before the one above it
  (label ? Math.max(sourceX + 108, targetX - 48 - 8 * rank) : sourceX + room / 2) : undefined
  const [path] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 18, centerX: bend })
  const flat = Math.abs(targetY - sourceY) < 44
  const waiting = spot && 'edge' in spot && spot.edge === id
  const passed = states[source] === 'done' && Boolean(states[target])
  const [x, y] = label ? (flat ? [targetX - 24, targetY] : [bend ?? targetX - 24, (sourceY + targetY) / 2]) : [bend ?? (sourceX + targetX) / 2, flat ? (sourceY + targetY) / 2 : (sourceY + targetY) / 2]
  const at = (px: number, py: number) => ({ transform: `translate(${px}px, ${py}px)` })

  return (
    <g className="group">
      <BaseEdge path={path} interactionWidth={28} style={{ stroke: passed ? 'var(--success)' : 'color-mix(in oklab, var(--foreground) 26%, transparent)', strokeWidth: passed ? 2 : 1.5, transition: 'stroke .25s' }} />
      <EdgeLabelRenderer>
        {label && (
          <span className="pointer-events-none absolute left-0 top-0" style={at(sourceX + 12, sourceY)}>
            <span className={cn('block -translate-y-1/2 truncate rounded-full bg-background px-2 text-[12px] font-medium', passed ? 'text-success' : 'text-muted-foreground')} style={{ maxWidth: Math.max(96, (bend ?? targetX) - sourceX - 20) }}>{label}</span>
          </span>
        )}
        {canEdit && (
          <span className="nodrag nopan group/edge pointer-events-auto absolute left-0 top-0" style={at(x, y)}>
            <span className={cn('flex -translate-x-1/2 -translate-y-1/2 items-center rounded-full p-1.5 transition-opacity duration-150', waiting ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 hover:opacity-100 pointer-coarse:opacity-100')}>
              <button type="button" aria-label="Ajouter une étape ici" onClick={() => addAt({ edge: id })} className={cn('press flex size-6 items-center justify-center rounded-full shadow-card ring-1', waiting ? 'bg-brand text-white ring-brand' : 'bg-card text-muted-foreground ring-border hover:text-foreground')}>
                <Plus className="size-3.5" />
              </button>
              <button type="button" aria-label="Couper le lien" onClick={() => unlink(id)} className="press ml-1 hidden size-6 items-center justify-center rounded-full bg-card text-muted-foreground shadow-card ring-1 ring-border hover:text-destructive group-hover/edge:flex">
                <X className="size-3.5" />
              </button>
            </span>
          </span>
        )}
      </EdgeLabelRenderer>
    </g>
  )
}
