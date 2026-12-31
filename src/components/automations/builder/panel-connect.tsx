'use client'

import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { useBuilder } from './context'
import { Duration, Words } from './fields'
import { Line, type FormProps } from './panel'

interface Pair { [key: string]: string }

/** Lines of "name → value". */
function Pairs({ list, onChange, names, left, right, add }: { list: Pair[]; onChange: (list: Pair[]) => void; names: [string, string]; left: string; right: string; add: string }) {
  const [k, v] = names
  const change = (i: number, patch: Pair) => onChange(list.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="space-y-2">
      {list.map((x, i) => (
        <div key={i} className="flex animate-in-up items-start gap-1.5">
          <Input aria-label={left} placeholder={left} value={x[k] ?? ''} onChange={(e) => change(i, { [k]: e.target.value })} className="w-[38%] shrink-0" />
          <div className="min-w-0 flex-1">
            <Words label={right} placeholder={right} value={x[v] ?? ''} onChange={(value) => change(i, { [v]: value })} />
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Retirer" onClick={() => onChange(list.filter((_, j) => j !== i))} className="-mr-1.5 mt-1">
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <Button variant="secondary" size="sm" onClick={() => onChange([...list, { [k]: '', [v]: '' }])}>{add}</Button>
    </div>
  )
}

/** Google account to work with; the window closes by itself once connected. */
function Google({ value, onChange, calendar }: { value: string; onChange: (id: string) => void; calendar?: boolean }) {
  const { organizationId } = useBuilder()
  const [accounts, setAccounts] = useState<{ id: string; account_email: string | null; status: string }[] | null>(null)
  const load = useCallback(
    () =>
      api('/api/integrations', organizationId)
        .then((r) => r.connections.filter((c: any) => c.provider === 'google'))
        .catch(() => [])
        .then((list) => (setAccounts(list), list)),
    [organizationId]
  )
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    const finished = async (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.type !== 'google-oauth') return
      if (e.data.status !== 'connected') return e.data.status === 'cancelled' ? undefined : notify.failed('Compte Google non connecté')
      const list = await load()
      const last = list.at(-1)
      if (last) onChange(value && list.some((a: any) => a.id === value) ? value : last.id)
      notify.done('Compte Google connecté')
    }
    addEventListener('message', finished)
    return () => removeEventListener('message', finished)
  }, [load, onChange, value])
  const connect = () => {
    const query = new URLSearchParams({ orgId: organizationId, returnTo: '/integrations/google/done', ...(calendar && { for: 'calendar' }) })
    window.open(`/api/integrations/google/start?${query}`, 'google', 'popup,width=520,height=680')
  }
  if (!accounts) return <Skeleton className="h-11" />
  return (
    <Line label="Compte Google" hint={calendar && value ? 'L’accès à l’agenda se donne ici, une seule fois.' : undefined}>
      {accounts.length > 0 && (
        <Select aria-label="Compte Google" value={value} onValueChange={onChange}>
          <option value="" disabled>Choisir</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.account_email ?? 'Compte Google'}{a.status === 'error' ? ' (à reconnecter)' : ''}</option>)}
        </Select>
      )}
      <Button variant="secondary" size={accounts.length ? 'sm' : 'default'} className="self-start" onClick={connect}>
        {accounts.length ? (calendar && value ? 'Autoriser l’agenda' : 'Autre compte') : 'Connecter Google'}
      </Button>
    </Line>
  )
}

export function Sheets({ p, setP }: FormProps) {
  const { organizationId } = useBuilder()
  const [link, setLink] = useState(p.sheetsSpreadsheetId ? `https://docs.google.com/spreadsheets/d/${p.sheetsSpreadsheetId}` : '')
  const [tabs, setTabs] = useState<string[]>([])
  const [headers, setHeaders] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const account = p.sheetsConnectionId ?? ''
  const operation = p.sheetsOperation ?? 'append_row'
  const columns: Pair[] = p.sheetsColumns ?? []
  const read = (body: object) => api('/api/integrations/google/sheets', organizationId, { body: { connectionId: account, ...body } })

  const openSheet = async (url: string) => {
    setBusy(true)
    try {
      const r = await read({ url })
      setTabs(r.sheets ?? [])
      setP({ sheetsSpreadsheetId: r.spreadsheetId, sheetsSpreadsheetTitle: r.title, sheetsSheetName: r.sheets?.includes(p.sheetsSheetName) ? p.sheetsSheetName : r.sheets?.[0] ?? '' })
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (account && p.sheetsSpreadsheetId && p.sheetsSheetName) read({ spreadsheetId: p.sheetsSpreadsheetId, sheet: p.sheetsSheetName }).then((r) => setHeaders(r.headers ?? []), () => setHeaders([]))
  }, [account, p.sheetsSpreadsheetId, p.sheetsSheetName]) // eslint-disable-line react-hooks/exhaustive-deps

  const valueOf = (column: string) => columns.find((c) => c.column === column)?.value ?? ''
  const setValue = (column: string, value: string) => setP({ sheetsColumns: [...columns.filter((c) => c.column !== column), ...(value ? [{ column, value }] : [])] })

  if (p.sheetsWebhookUrl && !account)
    return <Line label="Adresse du script" hint="Ancienne connexion. Elle continue de fonctionner."><Input aria-label="Adresse du script" value={p.sheetsWebhookUrl} onChange={(e) => setP({ sheetsWebhookUrl: e.target.value })} /></Line>

  return (
    <>
      <Google value={account} onChange={(sheetsConnectionId) => setP({ sheetsConnectionId })} />
      {account && (
        <Line label="Lien de la feuille" hint={p.sheetsSpreadsheetTitle}>
          <Input
            aria-label="Lien de la feuille"
            type="url"
            value={link}
            disabled={busy}
            placeholder="https://docs.google.com/spreadsheets/…"
            onChange={(e) => {
              setLink(e.target.value)
              if (/\/spreadsheets\/d\/[\w-]{20,}/.test(e.target.value)) void openSheet(e.target.value)
            }}
          />
        </Line>
      )}
      {p.sheetsSpreadsheetId && (
        <>
          {tabs.length > 1 && (
            <Line label="Onglet">
              <Select aria-label="Onglet" value={p.sheetsSheetName} onValueChange={(sheetsSheetName) => setP({ sheetsSheetName })}>
                {tabs.map((t) => <option key={t}>{t}</option>)}
              </Select>
            </Line>
          )}
          <Segmented label="Que faire" className="w-full [&>*]:flex-1 [&>*]:justify-center" options={[{ value: 'append_row', label: 'Ajouter' }, { value: 'update_row', label: 'Mettre à jour' }, { value: 'read_rows', label: 'Chercher' }]} value={operation} onChange={(sheetsOperation) => setP({ sheetsOperation })} />
          {operation !== 'append_row' && (
            <Line label="Trouver la ligne où" hint={operation === 'read_rows' ? 'Une étape « Si » peut ensuite regarder « Ligne trouvée ».' : undefined}>
              <div className="flex gap-1.5">
                <Select aria-label="Colonne" className="w-[42%] shrink-0" value={p.sheetsLookupColumn ?? ''} onValueChange={(sheetsLookupColumn) => setP({ sheetsLookupColumn })}>
                  <option value="" disabled>Colonne</option>
                  {[...new Set([...headers, p.sheetsLookupColumn].filter(Boolean))].map((h) => <option key={h}>{h}</option>)}
                </Select>
                <div className="min-w-0 flex-1"><Words label="Valeur cherchée" placeholder="vaut" value={p.sheetsLookupValue ?? ''} onChange={(sheetsLookupValue) => setP({ sheetsLookupValue })} /></div>
              </div>
            </Line>
          )}
          {operation !== 'read_rows' &&
            (headers.length ? (
              <div className="space-y-3">
                {headers.map((h) => (
                  <Line key={h} label={h}><Words label={h} value={valueOf(h)} onChange={(v) => setValue(h, v)} /></Line>
                ))}
              </div>
            ) : (
              <Line label="Colonnes"><Pairs list={columns} onChange={(sheetsColumns) => setP({ sheetsColumns })} names={['column', 'value']} left="Colonne" right="Valeur" add="Ajouter une colonne" /></Line>
            ))}
          {operation === 'append_row' && (
            <div className="flex items-center justify-between gap-4 text-[14px]">
              Ajouter toutes les réponses du formulaire
              <Switch ariaLabel="Ajouter toutes les réponses du formulaire" checked={p.sheetsAutoMapFlow !== false} onCheckedChange={(sheetsAutoMapFlow) => setP({ sheetsAutoMapFlow })} />
            </div>
          )}
        </>
      )}
    </>
  )
}

export const Calendar = ({ p, setP }: FormProps) => (
  <>
    <Google calendar value={p.calendarConnectionId ?? ''} onChange={(calendarConnectionId) => setP({ calendarConnectionId })} />
    <Line label="Titre"><Words label="Titre" value={p.calendarSummary ?? ''} onChange={(calendarSummary) => setP({ calendarSummary })} /></Line>
    <Line label="Date" hint="Une date de formulaire, ou « 04/05/2026 14h30 ». Sans heure, la journée entière est réservée.">
      <Words label="Date" value={p.calendarStartTime ?? ''} onChange={(calendarStartTime) => setP({ calendarStartTime })} />
    </Line>
    <Line label="Durée"><Duration value={Number(p.calendarMinutes) || 60} onChange={(calendarMinutes) => setP({ calendarMinutes, calendarEndTime: undefined })} presets={[30, 60, 120]} /></Line>
    <Line label="Détails"><Words label="Détails" rows={3} value={p.calendarDescription ?? ''} onChange={(calendarDescription) => setP({ calendarDescription })} /></Line>
  </>
)

/** Shown as dots: the screen may be shared. */
const Secret = ({ label, value, onChange, placeholder }: { label: string; value?: string; onChange: (v: string) => void; placeholder?: string }) => (
  <Input type="password" autoComplete="off" aria-label={label} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value.trim())} />
)

export const Notion = ({ p, setP }: FormProps) => (
  <>
    <Line label="Clé Notion" hint={<>Créez-la sur <a href="https://www.notion.so/my-integrations" target="_blank" rel="noreferrer" className="font-medium text-foreground underline">notion.so/my-integrations</a>, puis partagez votre base avec elle.</>}>
      <Secret label="Clé Notion" value={p.notionApiKey} onChange={(notionApiKey) => setP({ notionApiKey })} placeholder="ntn_…" />
    </Line>
    <Line label="Lien de la base"><Input aria-label="Lien de la base" value={p.notionDatabaseId ?? ''} onChange={(e) => setP({ notionDatabaseId: e.target.value })} placeholder="https://www.notion.so/…" /></Line>
    <Line label="Titre de la fiche"><Words label="Titre de la fiche" value={p.notionPageTitle ?? ''} onChange={(notionPageTitle) => setP({ notionPageTitle })} /></Line>
    <Line label="Colonnes"><Pairs list={p.notionColumns ?? []} onChange={(notionColumns) => setP({ notionColumns })} names={['column', 'value']} left="Colonne" right="Valeur" add="Ajouter une colonne" /></Line>
  </>
)

export const Telegram = ({ p, setP }: FormProps) => (
  <>
    <Line label="Clé du bot" hint="@BotFather la donne à la création du bot.">
      <Secret label="Clé du bot" value={p.telegramBotToken} onChange={(telegramBotToken) => setP({ telegramBotToken })} placeholder="123456:ABC…" />
    </Line>
    <Line label="Discussion" hint="Nom du canal, ou numéro donné par @userinfobot.">
      <Input aria-label="Discussion" value={p.telegramChatId ?? ''} onChange={(e) => setP({ telegramChatId: e.target.value })} placeholder="@moncanal" />
    </Line>
    {p.telegramOperation && p.telegramOperation !== 'send_message' ? (
      <>
        <Line label="Lien du fichier"><Words label="Lien du fichier" value={p.telegramMediaUrl ?? ''} onChange={(telegramMediaUrl) => setP({ telegramMediaUrl })} /></Line>
        <Line label="Légende"><Words label="Légende" rows={3} value={p.telegramCaption ?? ''} onChange={(telegramCaption) => setP({ telegramCaption })} /></Line>
      </>
    ) : (
      <Line label="Message"><Words label="Message" rows={4} value={p.telegramText ?? ''} onChange={(telegramText) => setP({ telegramText })} /></Line>
    )}
  </>
)

export function Http({ p, setP }: FormProps) {
  const [more, setMore] = useState(Boolean(p.authType !== 'none' || p.queryParams?.length || p.headersList?.length))
  const method = p.method ?? 'POST'
  const auth = p.authType ?? 'none'
  return (
    <>
      <Line label="Adresse">
        <div className="flex gap-1.5">
          <Select aria-label="Méthode" className="w-[104px] shrink-0" value={method} onValueChange={(m) => setP({ method: m })}>
            {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => <option key={m}>{m}</option>)}
          </Select>
          <div className="min-w-0 flex-1"><Words label="Adresse" placeholder="https://…" value={p.url ?? ''} onChange={(url) => setP({ url })} /></div>
        </div>
      </Line>
      {method !== 'GET' && (
        <Line label="Contenu">
          <Words label="Contenu" rows={5} placeholder={'{ "nom": "…" }'} value={p.body ?? ''} onChange={(body) => setP({ body })} />
        </Line>
      )}
      {!more ? (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => setMore(true)}>Clé d’accès et en-têtes</Button>
      ) : (
        <>
          <Line label="Accès">
            <Select aria-label="Accès" value={auth} onValueChange={(authType) => setP({ authType })}>
              <option value="none">Aucun</option>
              <option value="bearer">Jeton (Bearer)</option>
              <option value="basic">Identifiant et mot de passe</option>
              <option value="header">Clé dans un en-tête</option>
              <option value="query">Clé dans l’adresse</option>
            </Select>
            {auth === 'bearer' && <Secret label="Jeton" value={p.authToken} onChange={(authToken) => setP({ authToken })} />}
            {auth === 'basic' && (
              <div className="flex gap-1.5">
                <Input aria-label="Identifiant" placeholder="Identifiant" value={p.authUsername ?? ''} onChange={(e) => setP({ authUsername: e.target.value })} />
                <Secret label="Mot de passe" placeholder="Mot de passe" value={p.authPassword} onChange={(authPassword) => setP({ authPassword })} />
              </div>
            )}
            {auth === 'header' && (
              <div className="flex gap-1.5">
                <Input aria-label="En-tête" placeholder="X-Api-Key" value={p.authHeaderName ?? ''} onChange={(e) => setP({ authHeaderName: e.target.value })} />
                <Secret label="Clé" placeholder="Clé" value={p.authHeaderValue} onChange={(authHeaderValue) => setP({ authHeaderValue })} />
              </div>
            )}
            {auth === 'query' && (
              <div className="flex gap-1.5">
                <Input aria-label="Paramètre" placeholder="api_key" value={p.authQueryName ?? ''} onChange={(e) => setP({ authQueryName: e.target.value })} />
                <Secret label="Clé" placeholder="Clé" value={p.authQueryValue} onChange={(authQueryValue) => setP({ authQueryValue })} />
              </div>
            )}
          </Line>
          <Line label="En-têtes"><Pairs list={p.headersList ?? []} onChange={(headersList) => setP({ headersList })} names={['key', 'value']} left="Nom" right="Valeur" add="Ajouter un en-tête" /></Line>
          <Line label="Paramètres"><Pairs list={p.queryParams ?? []} onChange={(queryParams) => setP({ queryParams })} names={['key', 'value']} left="Nom" right="Valeur" add="Ajouter un paramètre" /></Line>
        </>
      )}
    </>
  )
}
