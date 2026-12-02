'use client'

import React from 'react'
import { Handle, Position, useNodeConnections } from '@xyflow/react'
import { Check, AlertTriangle, Plus, Zap, Clock, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useBuilderUI } from '../builder-context'

export type NodeShape = 'square' | 'trigger' | 'circle'

export interface OutputDef {
  id?: string // handle id (undefined = default output)
  label?: string // "vrai" / "faux" / "sans réponse"
  tone?: 'default' | 'success' | 'danger' | 'muted'
}

interface NodeShellProps {
  nodeId: string
  shape?: NodeShape
  icon: React.ReactNode
  accent?: string
  title: string
  subtitle?: string
  selected?: boolean
  status?: 'idle' | 'running' | 'success' | 'error' | 'waiting'
  statusMessage?: string
  hasInput?: boolean
  outputs?: OutputDef[]
}

const SIZE = 80

/**
 * Shared n8n-style node: icon tile, label below, status ring + badge,
 * small input bar on the left, round outputs with a "+" quick-add when free.
 */
export function NodeShell({
  nodeId,
  shape = 'square',
  icon,
  accent = '#fe5105',
  title,
  subtitle,
  selected,
  status = 'idle',
  statusMessage,
  hasInput = true,
  outputs = [{}],
}: NodeShellProps) {
  const tone =
    status === 'success'
      ? 'border-emerald-500/90 shadow-[0_0_0_3px_rgba(16,185,129,0.12)]'
      : status === 'error'
        ? 'border-red-500/90 shadow-[0_0_0_3px_rgba(239,68,68,0.15)]'
        : status === 'waiting'
          ? 'border-amber-400/90 shadow-[0_0_0_3px_rgba(251,191,36,0.15)]'
          : status === 'running'
            ? 'border-[#fe5105] shadow-[0_0_0_3px_rgba(254,81,5,0.2)]'
            : selected
              ? 'border-[#fe5105] shadow-[0_0_0_3px_rgba(254,81,5,0.18)]'
              : 'border-zinc-300 dark:border-zinc-600 hover:border-zinc-400 dark:hover:border-zinc-400'

  const radius =
    shape === 'circle' ? 'rounded-full' : shape === 'trigger' ? 'rounded-l-[40px] rounded-r-[14px]' : 'rounded-[14px]'

  return (
    <div className="group relative flex flex-col items-center" title={statusMessage}>
      {/* Trigger bolt (n8n style) */}
      {shape === 'trigger' && (
        <Zap className="absolute -left-6 top-[31px] h-4 w-4 fill-[#ff6d5a] text-[#ff6d5a]" aria-hidden />
      )}

      <div
        className={cn(
          'relative flex items-center justify-center border-2 bg-white transition-[border-color,box-shadow,transform] duration-150 dark:bg-[#2e2e33]',
          radius,
          tone,
          selected && 'scale-[1.03]'
        )}
        style={{ width: SIZE, height: SIZE }}
      >
        {/* subtle accent glow behind the icon */}
        <div
          className={cn('pointer-events-none absolute inset-0 opacity-[0.10] dark:opacity-[0.16]', radius)}
          style={{ background: `radial-gradient(circle at 50% 45%, ${accent}, transparent 70%)` }}
        />
        <div className="relative">{icon}</div>

        {status === 'running' && <Loader2 className="absolute -right-2 -top-2 h-5 w-5 animate-spin rounded-full bg-background text-[#fe5105]" />}
        {status === 'success' && (
          <span className="absolute bottom-1.5 right-1.5 flex h-4 w-4 items-center justify-center text-emerald-500">
            <Check className="h-4 w-4" strokeWidth={3} />
          </span>
        )}
        {status === 'error' && (
          <span className="absolute bottom-1.5 right-1.5 text-red-500">
            <AlertTriangle className="h-4 w-4" />
          </span>
        )}
        {status === 'waiting' && (
          <span className="absolute bottom-1.5 right-1.5 text-amber-400">
            <Clock className="h-4 w-4" />
          </span>
        )}

        {hasInput && (
          <Handle
            type="target"
            position={Position.Left}
            className="!h-4 !w-2 !min-w-0 !rounded-[2px] !border-0 !bg-zinc-400 dark:!bg-zinc-500"
            style={{ left: -5 }}
          />
        )}

        {outputs.map((o, i) => (
          <OutputHandle key={o.id ?? 'default'} nodeId={nodeId} def={o} index={i} count={outputs.length} />
        ))}
      </div>

      <div className="pointer-events-none mt-2 w-[140px] text-center">
        <div className="truncate text-[13px] font-semibold leading-tight text-foreground">{title}</div>
        {subtitle && <div className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">{subtitle}</div>}
      </div>
    </div>
  )
}

function OutputHandle({ nodeId, def, index, count }: { nodeId: string; def: OutputDef; index: number; count: number }) {
  const { openPicker, readOnly } = useBuilderUI()
  const connections = useNodeConnections({ handleType: 'source', handleId: def.id })
  const free = connections.length === 0
  const top = count === 1 ? SIZE / 2 : ((index + 1) * SIZE) / (count + 1)
  const labelTone =
    def.tone === 'success' ? 'text-emerald-500' : def.tone === 'danger' ? 'text-red-400' : 'text-muted-foreground'

  return (
    <>
      <Handle
        id={def.id}
        type="source"
        position={Position.Right}
        className="!h-3.5 !w-3.5 !border-2 !border-white !bg-zinc-400 hover:!bg-[#fe5105] dark:!border-[#1f1f23] dark:!bg-zinc-400"
        style={{ top, right: -7 }}
      />
      {def.label && (
        <span
          className={cn('pointer-events-none absolute whitespace-nowrap text-[10px] font-medium', labelTone)}
          style={{ top: top - 15, left: SIZE + 6 }}
        >
          {def.label}
        </span>
      )}
      {free && !readOnly && (
        <div className="absolute flex items-center" style={{ top: top - 9, left: SIZE + 7 }}>
          <span className="h-px w-7 bg-zinc-400/70 dark:bg-zinc-500" />
          <button
            type="button"
            aria-label="Ajouter une étape"
            onClick={(e) => {
              e.stopPropagation()
              openPicker({ sourceNodeId: nodeId, sourceHandle: def.id ?? null })
            }}
            className="nodrag nopan flex h-[18px] w-[18px] items-center justify-center rounded-[4px] border border-zinc-400 bg-background text-zinc-500 transition hover:border-[#fe5105] hover:text-[#fe5105] dark:border-zinc-500 dark:text-zinc-300"
          >
            <Plus className="h-3 w-3" strokeWidth={2.5} />
          </button>
        </div>
      )}
    </>
  )
}
