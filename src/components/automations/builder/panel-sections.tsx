'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, Trash2, RefreshCw, ExternalLink, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useOrganization } from '@/hooks/use-organization'
import { GoogleSheetsIcon } from './icons/app-icons'

type Change = (key: string, value: any) => void

const field = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-[#fe5105] focus:ring-1 focus:ring-[#fe5105]/30'
const label = 'text-xs font-semibold text-foreground'
const hint = 'text-[11px] leading-relaxed text-muted-foreground'

function Toggle({ checked, onChange, title, desc }: { checked: boolean; onChange: (v: boolean) => void; title: string; desc?: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 rounded-xl border border-border p-3 text-left transition hover:bg-muted/40"
    >
      <span className={cn('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-[#fe5105]' : 'bg-muted-foreground/30')}>
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </span>
      <span>
        <span className="block text-xs font-semibold text-foreground">{title}</span>
        {desc && <span className={hint}>{desc}</span>}
      </span>
    </button>
  )
}

const TIMEOUTS = [
  { m: 60, l: '1 heure' },
  { m: 360, l: '6 heures' },
  { m: 1440, l: '24 heures' },
  { m: 4320, l: '3 jours' },
  { m: 10080, l: '7 jours' },
]

// ---------------------------------------------------------------- Delay
export function DelaySection({ data, onChange }: { data: any; onChange: Change }) {
  const total = Number(data.delayMinutes) || 1
  const unit = total % 1440 === 0 ? 1440 : total % 60 === 0 ? 60 : 1
  const [value, setValue] = useState(total / unit)
  const [u, setU] = useState(unit)
  useEffect(() => {
    setValue(total / unit)
    setU(unit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.delayMinutes])

  const apply = (v: number, un: number) => onChange('delayMinutes', Math.max(1, Math.round(v * un)))
  return (
    <div className="space-y-3">
      <label className={label}>Durée d’attente</label>
      <div className="flex gap-2">
        <input
          type="number"
          min={1}
          className={cn(field, 'w-24')}
          value={value}
          onChange={(e) => {
            const v = Math.max(1, Number(e.target.value) || 1)
            setValue(v)
            apply(v, u)
          }}
        />
        <select className={field} value={u} onChange={(e) => { const un = Number(e.target.value); setU(un); apply(value, un) }}>
          <option value={1}>minutes</option>
          <option value={60}>heures</option>
          <option value={1440}>jours</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[{ m: 15, l: '15 min' }, { m: 60, l: '1 h' }, { m: 1440, l: '1 jour' }, { m: 4320, l: '3 jours' }].map((p) => (
          <button key={p.m} type="button" onClick={() => onChange('delayMinutes', p.m)} className="rounded-md border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
            {p.l}
          </button>
        ))}
      </div>
      <p className={hint}>L’exécution est mise en pause puis reprend automatiquement (précision ≈ 5 min).</p>
    </div>
  )
}

// ---------------------------------------------------------------- Wait for reply
export function WaitSection({ data, onChange }: { data: any; onChange: Change }) {
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label className={label}>Enregistrer la réponse dans la variable</label>
        <input
          className={cn(field, 'font-mono')}
          value={data.saveAs || ''}
          placeholder="reponse"
          onChange={(e) => onChange('saveAs', e.target.value.replace(/[^a-zA-Z0-9_]/g, '_'))}
        />
        <p className={hint}>Utilisable ensuite avec {'{{ '}{data.saveAs || 'reponse'}{' }}'} ou {'{{ message.text }}'}.</p>
      </div>
      <div className="space-y-1">
        <label className={label}>Sans réponse après</label>
        <select className={field} value={data.timeoutMinutes || 1440} onChange={(e) => onChange('timeoutMinutes', Number(e.target.value))}>
          {TIMEOUTS.map((t) => <option key={t.m} value={t.m}>{t.l}</option>)}
        </select>
        <p className={hint}>Passé ce délai, la sortie « sans réponse » est utilisée (ex. relance).</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Flow: wait for submission
export function FlowWaitSection({ data, onChange }: { data: any; onChange: Change }) {
  const waiting = data.waitForResponse !== false
  return (
    <div className="space-y-2">
      <Toggle
        checked={waiting}
        onChange={(v) => onChange('waitForResponse', v)}
        title="Attendre que le client remplisse le Flow"
        desc="Les étapes suivantes reçoivent ses réponses : {{ flow.NOM_DU_CHAMP }}"
      />
      {waiting && (
        <select className={field} value={data.timeoutMinutes || 1440} onChange={(e) => onChange('timeoutMinutes', Number(e.target.value))}>
          {TIMEOUTS.map((t) => <option key={t.m} value={t.m}>Sans réponse après {t.l}</option>)}
        </select>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Google Sheets (OAuth)
type Conn = { id: string; account_email: string | null; status: string }

export function GoogleSheetsSection({ data, onChange, variables }: { data: any; onChange: Change; variables: string[] }) {
  const { activeOrganization } = useOrganization()
  const orgId = activeOrganization?.id
  const p = (data.actionPayload || {}) as Record<string, any>
  const setP = (patch: Record<string, any>) => onChange('actionPayload', { ...p, ...patch })

  const [conns, setConns] = useState<Conn[] | null>(null)
  const [url, setUrl] = useState(p.sheetsSpreadsheetId ? `https://docs.google.com/spreadsheets/d/${p.sheetsSpreadsheetId}` : '')
  const [tabs, setTabs] = useState<string[]>(p.sheetsSheetName ? [p.sheetsSheetName] : [])
  const [headers, setHeaders] = useState<string[]>([])
  const [busy, setBusy] = useState<'conn' | 'sheet' | 'headers' | null>(null)
  const [error, setError] = useState('')

  const api = useCallback(
    async (path: string, body?: any) => {
      const res = await fetch(path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'x-organization-id': orgId! },
        body: body ? JSON.stringify(body) : undefined,
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Erreur')
      return j
    },
    [orgId]
  )

  const loadConns = useCallback(async () => {
    if (!orgId) return
    setBusy('conn')
    try {
      const j = await api('/api/integrations')
      const list = (j.connections as any[]).filter((c) => c.provider === 'google')
      setConns(list)
      if (!p.sheetsConnectionId && list[0]) setP({ sheetsConnectionId: list[0].id })
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, api])

  useEffect(() => {
    loadConns()
  }, [loadConns])

  // OAuth in a popup so the unsaved workflow is not lost
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === 'google-oauth') loadConns()
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [loadConns])

  const connect = () => {
    window.open(
      `/api/integrations/google/start?orgId=${orgId}&returnTo=${encodeURIComponent('/integrations/google/done')}`,
      'whatooz-google',
      'width=520,height=680'
    )
  }

  const loadSheet = async () => {
    setError('')
    setBusy('sheet')
    try {
      const j = await api('/api/integrations/google/sheets', { connectionId: p.sheetsConnectionId, url })
      const names = (j.sheets as any[]).map((s) => s.title)
      setTabs(names)
      setP({ sheetsSpreadsheetId: j.spreadsheetId, sheetsSpreadsheetTitle: j.title, sheetsSheetName: p.sheetsSheetName && names.includes(p.sheetsSheetName) ? p.sheetsSheetName : names[0] })
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
  }

  const loadHeaders = useCallback(async () => {
    if (!p.sheetsConnectionId || !p.sheetsSpreadsheetId || !p.sheetsSheetName) return
    setBusy('headers')
    try {
      const j = await api('/api/integrations/google/sheets', { connectionId: p.sheetsConnectionId, spreadsheetId: p.sheetsSpreadsheetId, sheet: p.sheetsSheetName })
      setHeaders(j.headers || [])
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
  }, [api, p.sheetsConnectionId, p.sheetsSpreadsheetId, p.sheetsSheetName])

  useEffect(() => {
    loadHeaders()
  }, [loadHeaders])

  const columns: Array<{ column: string; value: string }> = p.sheetsColumns || []
  const setColumns = (c: typeof columns) => setP({ sheetsColumns: c })
  const op = p.sheetsOperation || 'append_row'
  const unmapped = headers.filter((h) => !columns.some((c) => c.column === h))

  return (
    <div className="space-y-4">
      {/* 1. Account */}
      <div className="space-y-1.5">
        <label className={label}>Compte Google</label>
        {conns === null ? (
          <div className="flex h-9 items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Chargement…</div>
        ) : conns.length === 0 ? (
          <button type="button" onClick={connect} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-white text-sm font-semibold text-zinc-800 shadow-sm hover:bg-zinc-50">
            <GoogleSheetsIcon size={18} /> Connecter Google
          </button>
        ) : (
          <div className="flex gap-2">
            <select className={field} value={p.sheetsConnectionId || ''} onChange={(e) => setP({ sheetsConnectionId: e.target.value })}>
              {conns.map((c) => (
                <option key={c.id} value={c.id}>{c.account_email || 'Compte Google'}{c.status === 'error' ? ' (à reconnecter)' : ''}</option>
              ))}
            </select>
            <button type="button" onClick={connect} title="Ajouter un autre compte" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted">
              <Plus className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {conns && conns.length > 0 && (
        <>
          {/* 2. Spreadsheet */}
          <div className="space-y-1.5">
            <label className={label}>Feuille Google Sheets</label>
            <div className="flex gap-2">
              <input className={field} placeholder="Collez le lien de la feuille" value={url} onChange={(e) => setUrl(e.target.value)} />
              <button type="button" onClick={loadSheet} disabled={!url || busy === 'sheet'} className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-[#fe5105] px-3 text-xs font-semibold text-white disabled:opacity-50">
                {busy === 'sheet' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Charger'}
              </button>
            </div>
            {p.sheetsSpreadsheetTitle && (
              <p className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> {p.sheetsSpreadsheetTitle}
                <a href={`https://docs.google.com/spreadsheets/d/${p.sheetsSpreadsheetId}`} target="_blank" rel="noreferrer" className="ml-1 text-muted-foreground hover:text-foreground"><ExternalLink className="h-3 w-3" /></a>
              </p>
            )}
          </div>

          {tabs.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className={label}>Onglet</label>
                <select className={field} value={p.sheetsSheetName || ''} onChange={(e) => setP({ sheetsSheetName: e.target.value })}>
                  {tabs.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className={label}>Opération</label>
                <select className={field} value={op} onChange={(e) => setP({ sheetsOperation: e.target.value })}>
                  <option value="append_row">Ajouter une ligne</option>
                  <option value="update_row">Mettre à jour</option>
                  <option value="read_rows">Rechercher</option>
                </select>
              </div>
            </div>
          )}

          {/* 3. Lookup (read / update) */}
          {p.sheetsSheetName && op !== 'append_row' && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className={label}>Colonne</label>
                <select className={field} value={p.sheetsLookupColumn || ''} onChange={(e) => setP({ sheetsLookupColumn: e.target.value })}>
                  <option value="">Choisir…</option>
                  {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className={label}>Égale à</label>
                <input className={field} list="wz-vars" value={p.sheetsLookupValue || ''} placeholder="{{ contact.phone }}" onChange={(e) => setP({ sheetsLookupValue: e.target.value })} />
              </div>
            </div>
          )}

          {/* 4. Columns mapping (append / update) */}
          {p.sheetsSheetName && op !== 'read_rows' && (
            <div className="space-y-2">
              <Toggle
                checked={!!p.sheetsAutoMapFlow}
                onChange={(v) => setP({ sheetsAutoMapFlow: v })}
                title="Enregistrer toutes les réponses du Flow"
                desc="Chaque champ du formulaire devient une colonne (créée si besoin), avec la date, le nom et le téléphone."
              />
              <div className="flex items-center justify-between">
                <label className={label}>Colonnes {p.sheetsAutoMapFlow ? 'supplémentaires' : ''}</label>
                <button type="button" onClick={loadHeaders} title="Recharger les colonnes" className="text-muted-foreground hover:text-foreground">
                  <RefreshCw className={cn('h-3.5 w-3.5', busy === 'headers' && 'animate-spin')} />
                </button>
              </div>
              {columns.map((c, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <input className={cn(field, 'w-[38%]')} list="wz-headers" value={c.column} placeholder="Colonne" onChange={(e) => setColumns(columns.map((x, j) => (j === i ? { ...x, column: e.target.value } : x)))} />
                  <input className={cn(field, 'flex-1 font-mono')} list="wz-vars" value={c.value} placeholder="{{ flow.nom }}" onChange={(e) => setColumns(columns.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                  <button type="button" onClick={() => setColumns(columns.filter((_, j) => j !== i))} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-red-500">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap gap-1.5">
                {unmapped.slice(0, 8).map((h) => (
                  <button key={h} type="button" onClick={() => setColumns([...columns, { column: h, value: '' }])} className="rounded-full border border-dashed border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-[#fe5105] hover:text-[#fe5105]">
                    + {h}
                  </button>
                ))}
                <button type="button" onClick={() => setColumns([...columns, { column: '', value: '' }])} className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted">
                  + Colonne
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {error && <p className="rounded-lg bg-red-500/10 p-2.5 text-[11px] text-red-600 dark:text-red-400">{error}</p>}

      <datalist id="wz-headers">{headers.map((h) => <option key={h} value={h} />)}</datalist>
      <datalist id="wz-vars">{variables.map((v) => <option key={v} value={v} />)}</datalist>
    </div>
  )
}

/** Common variables offered in mapping inputs. */
export function commonVariables(flowFields: string[] = []): string[] {
  return [
    '{{ contact.name }}', '{{ contact.phone }}', '{{ message.text }}', '{{ date }}', '{{ now }}',
    ...flowFields.map((f) => `{{ flow.${f} }}`),
  ]
}
