'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Chip, Empty, Skeleton } from '@/components/ui/page'
import { api } from '@/lib/api'
import { titleOf } from '@/lib/automations/blocks'
import { formatDateTime, formatPhone, formatTime } from '@/lib/format'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { useBuilder, type StepState } from './context'

interface Run {
  id: string
  status: 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled'
  contact_phone: string | null
  is_test: boolean
  logs: { nodeId: string; status: string; error?: string; timestamp: string }[] | null
  error: string | null
  started_at: string
  waits: { node_id: string; kind: string; resume_at: string | null }[]
}

const STATUS: Record<Run['status'], ['gray' | 'green' | 'amber' | 'red' | 'blue', string]> = {
  running: ['blue', 'En cours'],
  waiting: ['amber', 'En attente'],
  completed: ['green', 'Terminée'],
  failed: ['red', 'Échouée'],
  cancelled: ['gray', 'Arrêtée'],
}

/** Every time it ran. Opening one draws its path. */
export function History({ onStates }: { onStates: (states: Record<string, StepState>) => void }) {
  const { organizationId, automationId, nodes, canEdit } = useBuilder()
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(() => {
    api(`/api/automations/runs?automationId=${automationId}`, organizationId).then((r) => setRuns(r.runs), () => setRuns((x) => x ?? []))
  }, [automationId, organizationId])
  useEffect(() => {
    load()
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 10_000)
    return () => {
      clearInterval(timer)
      onStates({})
    }
  }, [load, onStates])

  const pick = (run: Run) => {
    const next = open === run.id ? null : run.id
    setOpen(next)
    onStates(next ? { ...Object.fromEntries((run.logs ?? []).map((l) => [l.nodeId, l.status === 'failed' ? 'failed' : 'done'])), ...Object.fromEntries(run.waits.map((w) => [w.node_id, 'running'])) } : {})
  }
  const stop = async (id: string) => {
    try {
      await api('/api/automations/runs', organizationId, { method: 'DELETE', body: { runId: id } })
      load()
    } catch (e: any) {
      notify.failed(e.message)
    }
  }

  if (!runs) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-2xl" />)}</div>
  if (!runs.length) return <Empty icon="history" title="Pas encore d’exécution" className="py-12">Elles apparaissent ici dès qu’un client la déclenche.</Empty>

  return (
    <ul className="-mx-2 stagger space-y-0.5">
      {runs.map((r) => (
        <li key={r.id} className={cn('rounded-2xl transition-colors', open === r.id && 'bg-muted')}>
          <button type="button" aria-expanded={open === r.id} onClick={() => pick(r)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-muted">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{r.is_test ? 'Essai' : formatPhone(r.contact_phone) || 'Client'}</span>
              <span className="block text-[12.5px] text-muted-foreground">{formatDateTime(r.started_at)}</span>
            </span>
            <Chip tone={STATUS[r.status]?.[0]}>{STATUS[r.status]?.[1] ?? r.status}</Chip>
          </button>
          {open === r.id && (
            <div className="animate-in-up px-3 pb-3">
              <ol className="space-y-1.5 border-t pt-2.5">
                {(r.logs ?? []).map((l, i) => {
                  const node = nodes.find((n) => n.id === l.nodeId)
                  return (
                    <li key={i} className="flex gap-2.5 text-[13px]">
                      <Icon name={l.status === 'failed' ? 'error' : 'success'} tone={l.status === 'failed' ? 'rose' : 'green'} size={17} className="mt-px" />
                      <span className="min-w-0 flex-1">
                        {node ? titleOf(node) : 'Étape supprimée'}
                        {l.error && <span className="block break-words text-destructive">{l.error}</span>}
                      </span>
                      <span className="tabular-nums text-muted-foreground">{formatTime(l.timestamp)}</span>
                    </li>
                  )
                })}
                {r.waits.map((w) => (
                  <li key={w.node_id} className="flex gap-2.5 text-[13px] text-muted-foreground">
                    <Icon name="hourglass" tone="amber" size={17} className="mt-px" />
                    {w.kind === 'delay' ? 'Reprend' : 'Attend une réponse'}{w.resume_at && ` ${w.kind === 'delay' ? 'le' : 'jusqu’au'} ${formatDateTime(w.resume_at)}`}
                  </li>
                ))}
              </ol>
              {canEdit && r.status === 'waiting' && <Button size="sm" variant="secondary" className="mt-3" onClick={() => void stop(r.id)}>Arrêter</Button>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
