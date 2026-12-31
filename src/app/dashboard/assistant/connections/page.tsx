'use client'

import { Check, Copy, ExternalLink } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { SECTIONS } from '@/components/shell/nav'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Icon, type IconName } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Card, Chip, Empty, List, Page, Row, SkeletonList } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatWhen } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

interface Connection {
  id: string
  kind: string
  name: string
  scopes: string[]
  last_used_at: string | null
  user_id: string
}
interface Call {
  id: string
  connection_name: string
  tool: string
  ok: boolean
  detail: string | null
  created_at: string
}
interface Data {
  url: string
  connections: Connection[]
  calls: Call[]
}

const SCOPE_LABEL: Record<string, string> = { 'whatooz:read': 'Consulter', 'whatooz:write': 'Créer et modifier', 'whatooz:send': 'Envoyer' }

type App = 'claude' | 'chatgpt' | 'mistral' | 'other'
const APPS: Record<Exclude<App, 'other'>, { name: string; open: string; steps: string[]; note?: string }> = {
  claude: {
    name: 'Claude',
    open: 'https://claude.ai/customize/connectors',
    steps: ['Copiez l’adresse ci-dessus.', 'Dans les connecteurs de Claude : Ajouter, puis Connecteur personnalisé. Collez l’adresse.', 'Cliquez sur Connecter et autorisez Whatooz.'],
    note: 'Fonctionne aussi avec un compte gratuit.',
  },
  chatgpt: {
    name: 'ChatGPT',
    open: 'https://chatgpt.com',
    steps: ['Copiez l’adresse ci-dessus.', 'Dans Réglages › Applications › Paramètres avancés, activez le mode développeur, puis Créer une application. Collez l’adresse.', 'Connectez-vous et autorisez Whatooz.'],
    note: 'Selon votre forfait ChatGPT, l’application peut être limitée à la consultation.',
  },
  mistral: {
    name: 'Le Chat',
    open: 'https://chat.mistral.ai',
    steps: ['Copiez l’adresse ci-dessus.', 'Dans Connecteurs, ajoutez un connecteur MCP personnalisé nommé whatooz. Collez l’adresse.', 'Connectez-vous et autorisez Whatooz.'],
  },
}

const ASKS: { icon: IconName; tone: 'amber' | 'rose' | 'blue' | 'green' | 'teal' | 'violet'; text: string }[] = [
  { icon: 'automation', tone: 'amber', text: 'Crée une automatisation : si un client écrit « prix », envoie mes tarifs et propose de parler à un conseiller.' },
  { icon: 'broadcast', tone: 'rose', text: 'Prépare une diffusion pour mes clients fidèles et programme-la vendredi à 9 h.' },
  { icon: 'chart', tone: 'blue', text: 'Analyse mes conversations du mois : quelles questions reviennent le plus ?' },
  { icon: 'form', tone: 'teal', text: 'Fais un formulaire de prise de rendez-vous avec le nom, le jour et l’heure.' },
  { icon: 'template', tone: 'violet', text: 'Rédige un modèle de relance pour les paniers abandonnés et envoie-le en validation.' },
  { icon: 'chat', tone: 'green', text: 'Qui attend une réponse depuis plus d’une heure ? Propose-moi quoi répondre.' },
]

const copy = async (text: string, message = 'Copié') => {
  await navigator.clipboard.writeText(text)
  play('on')
  notify.info(message)
}

export default function ConnectionsPage() {
  const { activeOrganization } = useOrganization()
  const { isManager, isAdmin } = usePermissions()
  const { user } = useAuth()
  const organizationId = activeOrganization?.id
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [app, setApp] = useState<App>('claude')
  const [copied, setCopied] = useState(false)
  const [creating, setCreating] = useState(false)
  const [cutting, setCutting] = useState<Connection | null>(null)

  const load = useCallback(() => {
    if (!organizationId) return
    api<Data>('/api/connections', organizationId).then(setData).catch(() => setFailed(true))
  }, [organizationId])
  useEffect(() => {
    load()
    // The person comes back from Claude or ChatGPT: show the new connection
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  const page = (children: React.ReactNode) => (
    <Page title={SECTIONS.assistant.label} tabs={[...SECTIONS.assistant.tabs]} tab="connections" width="narrow">
      {children}
    </Page>
  )
  if (failed && !data) return page(<Empty icon="warning" title="Connexions indisponibles" action={<Button onClick={load}>Réessayer</Button>} />)
  if (!data || !organizationId) return page(<SkeletonList rows={4} />)

  const guide = app === 'other' ? null : APPS[app]

  return page(
    <>
      <Card className="mb-7 p-5 sm:p-6">
        <h2 className="text-[19px] font-semibold">Votre IA travaille dans Whatooz</h2>
        <p className="mt-1.5 max-w-lg text-[14.5px] leading-relaxed text-muted-foreground">Connectez celle que vous utilisez déjà et demandez-lui ce que vous voulez : elle crée, analyse, programme et envoie.</p>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(data.url)
            play('on')
            setCopied(true)
            setTimeout(() => setCopied(false), 1800)
          }}
          className="press mt-5 flex h-12 w-full items-center gap-3 rounded-2xl bg-secondary pl-4 pr-2 text-left"
        >
          <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{data.url}</span>
          <span className="flex h-8 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-medium shadow-card">
            {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            {copied ? 'Copié' : 'Copier'}
          </span>
        </button>
        <Segmented
          className="mt-6"
          label="Application"
          value={app}
          onChange={setApp}
          options={[
            { value: 'claude', label: 'Claude' },
            { value: 'chatgpt', label: 'ChatGPT' },
            { value: 'mistral', label: 'Le Chat' },
            { value: 'other', label: 'Autre' },
          ]}
        />
        {guide ? (
          <div key={app} className="animate-in-up">
            <ol className="mt-5 space-y-3.5">
              {guide.steps.map((step, i) => (
                <li key={i} className="flex gap-3 text-[14.5px] leading-relaxed">
                  <span className="mt-px flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[12.5px] font-semibold tabular-nums">{i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
              <a href={guide.open} target="_blank" rel="noopener noreferrer" className={buttonClass('default', 'lg')}>
                Ouvrir {guide.name} <ExternalLink className="size-3.5" />
              </a>
              {guide.note && <span className="text-[13px] text-muted-foreground">{guide.note}</span>}
            </div>
          </div>
        ) : (
          <div key="other" className="mt-5 animate-in-up text-[14.5px] leading-relaxed">
            <p>Toute application compatible MCP accepte cette adresse (Cursor, VS Code, n8n…). Celles qui n’ouvrent pas de page de connexion demandent une clé.</p>
            <button type="button" onClick={() => copy(`claude mcp add --transport http whatooz ${data.url}`)} className="mt-4 block w-full overflow-x-auto rounded-xl bg-secondary px-4 py-3 text-left font-mono text-[12.5px]" title="Copier la commande pour Claude Code">
              claude mcp add --transport http whatooz {data.url}
            </button>
            {isManager && (
              <Button size="lg" className="mt-5" onClick={() => setCreating(true)}>
                Créer une clé
              </Button>
            )}
          </div>
        )}
      </Card>

      {data.connections.length > 0 && (
        <List title="Connectées">
          {data.connections.map((c) => (
            <Row key={c.id} icon={c.kind === 'key' ? 'key' : 'link'} tone="green" title={c.name} detail={`${c.scopes.map((s) => SCOPE_LABEL[s]).join(', ')} · ${c.last_used_at ? `utilisée ${formatWhen(c.last_used_at).toLowerCase()}` : 'pas encore utilisée'}`}>
              {(isAdmin || c.user_id === user?.id) && (
                <Button size="sm" variant="secondary" onClick={() => setCutting(c)}>
                  Déconnecter
                </Button>
              )}
            </Row>
          ))}
        </List>
      )}

      {data.calls.length > 0 && (
        <List title="Ce qu’elle a fait">
          {data.calls.slice(0, 8).map((c) => (
            <Row key={c.id} title={sentence(c.tool)} detail={c.ok ? c.connection_name : (c.detail ?? c.connection_name)} value={formatWhen(c.created_at)}>
              {!c.ok && <Chip tone="red">Refusé</Chip>}
            </Row>
          ))}
        </List>
      )}

      <h2 className="mb-2 px-4 font-sans text-[13px] font-medium tracking-normal text-muted-foreground">Demandez-lui par exemple</h2>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {ASKS.map((a) => (
          <button key={a.text} type="button" onClick={() => copy(a.text, 'Phrase copiée')} className="press flex gap-3 rounded-2xl bg-card p-4 text-left text-[14px] leading-relaxed shadow-card">
            <Icon name={a.icon} tone={a.tone} size={22} className="mt-0.5" />
            {a.text}
          </button>
        ))}
      </div>

      <NewKey open={creating} onOpenChange={setCreating} organizationId={organizationId} onCreated={load} />
      <Confirm
        open={Boolean(cutting)}
        onOpenChange={(o) => !o && setCutting(null)}
        title={`Déconnecter ${cutting?.name ?? ''} ?`}
        description="Elle perd l’accès immédiatement. Ce qu’elle a créé reste en place."
        action="Déconnecter"
        onConfirm={async () => {
          const c = cutting!
          setCutting(null)
          try {
            await api(`/api/connections/${c.id}`, organizationId, { method: 'DELETE' })
            setData((d) => d && { ...d, connections: d.connections.filter((x) => x.id !== c.id) })
            notify.done(`${c.name} n’a plus accès`)
          } catch (e: any) {
            notify.failed(e.message)
          }
        }}
      />
    </>
  )
}

const sentence = (tool: string) => {
  const words = tool.replace(/_/g, ' ').replace(/^creer/, 'créer').replace('modele', 'modèle')
  return words[0].toUpperCase() + words.slice(1)
}

function NewKey({ open, onOpenChange, organizationId, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; organizationId: string; onCreated: () => void }) {
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState(Object.keys(SCOPE_LABEL))
  const [key, setKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = (next: boolean) => {
    onOpenChange(next)
    if (!next) {
      setKey(null)
      setName('')
    }
  }
  return (
    <Dialog open={open} onOpenChange={close} title={key ? 'Votre clé' : 'Nouvelle clé'} description={key ? 'Copiez-la maintenant : elle ne sera plus affichée.' : undefined}>
      {key ? (
        <>
          <p className="select-all break-all rounded-2xl bg-secondary p-4 font-mono text-[13px] leading-relaxed">{key}</p>
          <p className="mt-3 text-[13px] text-muted-foreground">À envoyer dans l’en-tête Authorization, précédée de « Bearer ».</p>
          <Button size="lg" className="mt-5 w-full" onClick={() => copy(key).then(() => close(false))}>
            Copier et fermer
          </Button>
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              const created = await api('/api/connections', organizationId, { body: { name, scopes } })
              setKey(created.key)
              play('success')
              onCreated()
            } catch (err: any) {
              notify.failed(err.message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <Field label="Nom">
            <Input autoFocus required maxLength={60} placeholder="n8n, Cursor…" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="mt-4 rounded-2xl bg-secondary/50">
            {Object.entries(SCOPE_LABEL).map(([id, label]) => (
              <Row key={id} title={label}>
                <Switch ariaLabel={label} checked={scopes.includes(id)} onCheckedChange={(on) => setScopes((s) => (on ? [...s, id] : s.filter((x) => x !== id)))} />
              </Row>
            ))}
          </div>
          <Button type="submit" size="lg" className="mt-5 w-full" loading={busy} disabled={!name.trim() || !scopes.length}>
            Créer la clé
          </Button>
        </form>
      )}
    </Dialog>
  )
}
