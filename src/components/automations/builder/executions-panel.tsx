'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, XCircle, Clock, Loader2, RefreshCw, ChevronLeft, Ban, FlaskConical } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useOrganization } from '@/hooks/use-organization'

type Run = {
  id: string
  status: 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled'
  trigger_type: string | null
  contact_phone: string | null
  is_test: boolean
  logs: Array<{ nodeId: string; nodeType: string; action: string; status: string; output?: any; error?: string; timestamp: string }>
  error: string | null
  started_at: string
  finished_at: string | null
  waits: Array<{ node_id: string; kind: string; resume_at: string | null }>
}

const STATUS: Record<Run['status'], { label: string; icon: React.ReactNode; cls: string }> = {
  completed: { label: 'Réussie', icon: <CheckCircle2 className="h-4 w-4" />, cls: 'text-emerald-500' },
  failed: { label: 'Échec', icon: <XCircle className="h-4 w-4" />, cls: 'text-red-500' },
  waiting: { label: 'En attente', icon: <Clock className="h-4 w-4" />, cls: 'text-amber-500' },
  running: { label: 'En cours', icon: <Loader2 className="h-4 w-4 animate-spin" />, cls: 'text-[#fe5105]' },
  cancelled: { label: 'Annulée', icon: <Ban className="h-4 w-4" />, cls: 'text-muted-foreground' },
}

const WAIT_LABEL: Record<string, string> = {
  delay: 'Délai',
  reply: 'Réponse du client',
  flow_response: 'Réponse au Flow',
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
function duration(a: string, b: string | null) {
  if (!b) return null
  const ms = Date.parse(b) - Date.parse(a)
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}

export function ExecutionsPanel({
  automationId,
  nodeLabels,
}: {
  automationId: string | null
  nodeLabels: Record<string, string>
}) {
  const { activeOrganization } = useOrganization()
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!automationId || !activeOrganization) return
    setLoading(true)
    try {
      const res = await fetch(`/api/automations/runs?automationId=${automationId}`, {
        headers: { 'x-organization-id': activeOrganization.id },
        cache: 'no-store',
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error)
      setRuns(j.runs)
      setSelected((s) => s ?? (window.innerWidth >= 768 ? j.runs[0]?.id ?? null : null))
    } catch (e: any) {
      toast.error(e.message || 'Chargement impossible')
    } finally {
      setLoading(false)
    }
  }, [automationId, activeOrganization])

  useEffect(() => {
    load()
  }, [load])

  async function cancel(runId: string) {
    if (!confirm('Annuler cette exécution en attente ?')) return
    const res = await fetch('/api/automations/runs', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'x-organization-id': activeOrganization!.id },
      body: JSON.stringify({ runId }),
    })
    if (res.ok) {
      toast.success('Exécution annulée')
      load()
    }
  }

  if (!automationId) {
    return <Empty text="Enregistrez l’automatisation pour voir ses exécutions." />
  }

  const run = runs?.find((r) => r.id === selected)

  return (
    <div className="flex h-full w-full bg-background">
      {/* List */}
      <div className={cn('flex w-full flex-col border-r border-border md:w-80', run && 'hidden md:flex')}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-foreground">Exécutions</h3>
          <button onClick={load} aria-label="Actualiser" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          </button>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {runs === null && <li className="p-6 text-center text-sm text-muted-foreground">Chargement…</li>}
          {runs?.length === 0 && <Empty text="Aucune exécution pour l’instant. Elles apparaîtront ici dès qu’un client déclenchera ce workflow." />}
          {runs?.map((r) => {
            const s = STATUS[r.status]
            return (
              <li key={r.id}>
                <button
                  onClick={() => setSelected(r.id)}
                  className={cn('flex w-full items-center gap-3 border-b border-border/60 px-4 py-3 text-left transition hover:bg-muted/50', selected === r.id && 'bg-muted')}
                >
                  <span className={s.cls}>{s.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      {s.label}
                      {r.is_test && <FlaskConical className="h-3 w-3 text-muted-foreground" />}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {fmt(r.started_at)}{r.contact_phone ? ` · +${r.contact_phone}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {/* Detail */}
      <div className={cn('min-w-0 flex-1 overflow-y-auto', !run && 'hidden md:block')}>
        {!run ? (
          <Empty text="Sélectionnez une exécution" />
        ) : (
          <div className="mx-auto max-w-2xl p-4 sm:p-6">
            <button onClick={() => setSelected(null)} className="mb-3 flex items-center gap-1 text-sm text-muted-foreground md:hidden">
              <ChevronLeft className="h-4 w-4" /> Exécutions
            </button>
            <div className="flex flex-wrap items-center gap-3">
              <span className={cn('flex items-center gap-1.5 text-base font-semibold', STATUS[run.status].cls)}>
                {STATUS[run.status].icon} {STATUS[run.status].label}
              </span>
              <span className="text-xs text-muted-foreground">
                {fmt(run.started_at)}{duration(run.started_at, run.finished_at) ? ` · ${duration(run.started_at, run.finished_at)}` : ''}
              </span>
              {run.status === 'waiting' && (
                <button onClick={() => cancel(run.id)} className="ml-auto rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-red-500">
                  Annuler
                </button>
              )}
            </div>
            {run.error && <p className="mt-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{run.error}</p>}

            <ol className="relative mt-5 space-y-3 border-l border-border pl-5">
              {run.logs.map((l, i) => (
                <li key={i} className="relative">
                  <span className={cn('absolute -left-[27px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-background', l.status === 'failed' ? 'bg-red-500' : 'bg-emerald-500')} />
                  <details className="group rounded-xl border border-border bg-card">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{nodeLabels[l.nodeId] || l.action}</span>
                      <span className="text-[11px] text-muted-foreground">{new Date(l.timestamp).toLocaleTimeString('fr-FR')}</span>
                    </summary>
                    <div className="border-t border-border px-3 py-2.5">
                      {l.error ? (
                        <p className="text-xs text-red-500">{l.error}</p>
                      ) : (
                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted/60 p-2 font-mono text-[11px] text-foreground">
                          {JSON.stringify(l.output ?? {}, null, 2)}
                        </pre>
                      )}
                    </div>
                  </details>
                </li>
              ))}
              {run.waits.map((w, i) => (
                <li key={`w${i}`} className="relative">
                  <span className="absolute -left-[27px] top-1 h-3.5 w-3.5 rounded-full border-2 border-background bg-amber-400" />
                  <div className="rounded-xl border border-dashed border-amber-400/50 bg-amber-400/5 px-3 py-2.5 text-sm">
                    <span className="font-medium text-foreground">{nodeLabels[w.node_id] || 'Attente'}</span>
                    <span className="block text-xs text-muted-foreground">
                      {WAIT_LABEL[w.kind] ?? w.kind}
                      {w.resume_at ? ` · ${w.kind === 'delay' ? 'reprise' : 'expire'} le ${fmt(w.resume_at)}` : ''}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <div className="flex h-full min-h-[200px] items-center justify-center p-8 text-center text-sm text-muted-foreground">{text}</div>
}
