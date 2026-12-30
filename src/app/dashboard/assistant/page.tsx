'use client'

import { useCallback, useEffect, useState } from 'react'
import { ProviderSheet } from '@/components/assistant/provider-sheet'
import { TryIt } from '@/components/assistant/try-it'
import { defaults, type AssistantState, type Settings } from '@/components/assistant/types'
import { SECTIONS } from '@/components/shell/nav'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Card, Empty, List, Page, Row, SkeletonList } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { useMedia } from '@/hooks/use-media'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { providerInfo } from '@/lib/ai/providers'
import { api } from '@/lib/api'
import { plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'

export default function AssistantPage() {
  const { activeOrganization } = useOrganization()
  const { isAdmin, isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [state, setState] = useState<AssistantState | null>(null)
  const [failed, setFailed] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [trying, setTrying] = useState(false)
  const wide = useMedia('(min-width: 1024px)')

  const load = useCallback(() => {
    if (!organizationId) return
    setFailed(false)
    api('/api/assistant', organizationId)
      .then((d) => setState({ ...d, settings: { ...defaults(), ...d.settings } }))
      .catch(() => setFailed(true))
  }, [organizationId])
  useEffect(() => {
    setState(null)
    load()
  }, [load])

  /** Shown at once, taken back if the server refuses. */
  const save = async (patch: Partial<Settings> & { api_key?: string }) => {
    if (!state || !organizationId) return false
    const before = state
    setState({ ...state, settings: { ...state.settings, ...patch } })
    try {
      const d = await api('/api/assistant', organizationId, { method: 'PUT', body: { timezone: state.settings.timezone, ...patch } })
      setState({ ...d, settings: { ...defaults(), ...d.settings } })
      return true
    } catch (e: any) {
      setState(before)
      notify.failed(e.message)
      return false
    }
  }

  const s = state?.settings
  const page = (children: React.ReactNode, actions?: React.ReactNode) => (
    <Page title={SECTIONS.assistant.label} tabs={[...SECTIONS.assistant.tabs]} tab="assistant" actions={actions}>
      {children}
    </Page>
  )
  if (failed) return page(<Empty icon="warning" title="Réglages indisponibles" action={<Button onClick={load}>Réessayer</Button>} />)
  if (!state || !s || !organizationId) return page(<SkeletonList rows={5} />)

  const service = s.provider === 'included' ? 'Compris avec Whatooz' : s.has_key ? providerInfo(s.provider)?.name : undefined
  const on = s.enabled && state.ready

  return page(
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-7 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <Card className="mb-7 flex items-center gap-4 p-5">
          <span className="relative">
            <Icon name="assistant" tone={on ? 'violet' : 'gray'} size={40} />
            {on && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-card bg-[#34c759]" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-semibold">{on ? 'Il répond à vos clients' : 'Répondre automatiquement'}</p>
            <p className="mt-0.5 text-[13.5px] leading-snug text-muted-foreground">
              {on
                ? [plural(state.stats.replies, 'réponse') + ' en 30 jours', state.stats.handled_by_team && `${plural(state.stats.handled_by_team, 'discussion')} avec votre équipe`].filter(Boolean).join(' · ')
                : 'Il se tait dès qu’un membre de l’équipe écrit.'}
            </p>
          </div>
          <Switch ariaLabel="Répondre automatiquement" checked={on} disabled={!isAdmin} onCheckedChange={(enabled) => (enabled && !state.ready ? setChoosing(true) : save({ enabled }))} />
        </Card>
        {s.last_error && on && <p className="-mt-4 mb-7 px-4 text-[13px] text-destructive">Dernière erreur : {s.last_error}</p>}

        <fieldset disabled={!isAdmin} className="contents">
          <List title="Ce qu’il sait" footer="Horaires, livraison, prix, paiement, retours… Votre catalogue est déjà lu automatiquement.">
            <AutoText label="Ce qu’il sait" value={s.knowledge} placeholder={'Ouvert du lundi au samedi, 8 h – 18 h.\nLivraison à Douala en 24 h : 1 500 FCFA.\nPaiement Orange Money ou à la livraison.'} rows={6} max={40000} onSave={(knowledge) => save({ knowledge })} />
          </List>

          <List title="Comment il répond">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <span className="text-[14.5px] font-medium">Ton</span>
              <Segmented
                label="Ton"
                value={s.tone}
                onChange={(tone) => save({ tone })}
                options={[
                  { value: 'chaleureux', label: 'Chaleureux' },
                  { value: 'professionnel', label: 'Professionnel' },
                  { value: 'direct', label: 'Direct' },
                ]}
              />
            </div>
            <AutoText label="Consignes" value={s.instructions} placeholder="Une consigne à toujours suivre (facultatif)" rows={2} max={8000} onSave={(instructions) => save({ instructions })} />
          </List>

          <List title="Quand">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <span className="text-[14.5px] font-medium">Répond</span>
              <Segmented
                label="Quand il répond"
                value={s.active_when}
                onChange={(active_when) => save({ active_when })}
                options={[
                  { value: 'always', label: 'Toujours' },
                  { value: 'outside_hours', label: 'Hors horaires' },
                ]}
              />
            </div>
            {s.active_when === 'outside_hours' && (
              <Row title="Horaires d’ouverture">
                <span className="flex items-center gap-2 text-[14px] text-muted-foreground">
                  <TimeInput label="Ouverture" value={s.open_from} onChange={(open_from) => save({ open_from })} />à
                  <TimeInput label="Fermeture" value={s.open_to} onChange={(open_to) => save({ open_to })} />
                </span>
              </Row>
            )}
          </List>

          <List footer="Il prépare la commande et envoie le lien de paiement. Le paiement est vérifié avant toute confirmation.">
            <Row icon="cart" tone="teal" title="Prendre les commandes">
              <Switch ariaLabel="Prendre les commandes" checked={s.can_sell} disabled={!isAdmin} onCheckedChange={(can_sell) => save({ can_sell })} />
            </Row>
            <Row icon="sparkle" tone="blue" title="Service IA" detail={s.model && service ? s.model : undefined} value={service ?? 'À choisir'} onClick={isAdmin ? () => setChoosing(true) : undefined} />
          </List>
        </fieldset>
      </div>

      {isManager && wide && (
        <Card className="sticky top-6 h-[min(620px,calc(100dvh-48px))] overflow-hidden">
          <TryIt organizationId={organizationId} ready={state.ready} />
        </Card>
      )}
      {isManager && !wide && (
        <Sheet open={trying} onOpenChange={setTrying} title="Essai" className="max-sm:h-[86dvh]">
          <div className="-mx-5 -my-4 h-full">
            <TryIt organizationId={organizationId} ready={state.ready} />
          </div>
        </Sheet>
      )}
      <ProviderSheet key={`${s.provider}-${s.has_key}`} open={choosing} onOpenChange={setChoosing} organizationId={organizationId} settings={s} included={state.included} onSave={save} />
    </div>,
    isManager && !wide ? (
      <Button variant="secondary" onClick={() => setTrying(true)}>
        Essayer
      </Button>
    ) : undefined
  )
}

const TimeInput = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <input type="time" aria-label={label} defaultValue={value.slice(0, 5)} onBlur={(e) => e.target.value && e.target.value !== value.slice(0, 5) && onChange(e.target.value)} className="h-9 rounded-xl bg-secondary px-2.5 text-[14px] tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring" />
)

/** Text saved when the person leaves it. */
function AutoText({ label, value, placeholder, rows, max, onSave }: { label: string; value: string; placeholder: string; rows: number; max: number; onSave: (v: string) => Promise<boolean> }) {
  const [text, setText] = useState(value)
  const [saved, setSaved] = useState(false)
  useEffect(() => setText(value), [value])
  return (
    <div className="relative">
      <textarea
        aria-label={label}
        rows={rows}
        maxLength={max}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={async () => {
          if (text === value) return
          if (await onSave(text)) {
            setSaved(true)
            setTimeout(() => setSaved(false), 1600)
          }
        }}
        className="field-sizing-content block max-h-[420px] w-full resize-none bg-transparent px-4 py-3.5 text-[14.5px] leading-relaxed outline-none placeholder:text-muted-foreground/70 focus-visible:outline-none max-lg:text-[16px]"
        style={{ minHeight: `${rows * 1.7}em` }}
      />
      <span aria-live="polite" className={cn('pointer-events-none absolute bottom-2 right-3 rounded-full bg-card px-2 text-[12px] font-medium text-success transition-opacity duration-200', saved ? 'opacity-100' : 'opacity-0')}>
        {saved && 'Enregistré'}
      </span>
    </div>
  )
}
