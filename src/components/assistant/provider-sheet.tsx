'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { List, Row } from '@/components/ui/page'
import { Select } from '@/components/ui/select'
import { PROVIDERS, providerInfo } from '@/lib/ai/providers'
import { api } from '@/lib/api'
import { play } from '@/lib/sound'
import type { Settings } from './types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  organizationId: string
  settings: Settings
  included: boolean
  onSave: (patch: Partial<Settings> & { api_key?: string }) => Promise<boolean>
}

/** Which AI answers. Pick a service, paste its key: the model is chosen for you. */
export function ProviderSheet({ open, onOpenChange, organizationId, settings, included, onSave }: Props) {
  const [provider, setProvider] = useState<string | null>(null)
  const [key, setKey] = useState('')
  const [address, setAddress] = useState(settings.base_url ?? '')
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const info = provider ? providerInfo(provider) : null
  const known = provider === settings.provider && settings.has_key

  const pick = (id: string) => {
    setProvider(id)
    setKey('')
    setModels([])
    setModel(id === settings.provider ? (settings.model ?? '') : '')
    setError('')
  }
  const close = (next: boolean) => {
    onOpenChange(next)
    if (!next) setTimeout(() => setProvider(null), 250)
  }

  const check = async () => {
    setBusy(true)
    setError('')
    try {
      const found = await api('/api/assistant/models', organizationId, { body: { provider, api_key: key, base_url: address || null } })
      setModels(found.models)
      setModel((m) => (found.models.includes(m) ? m : (found.suggested ?? '')))
      play('on')
    } catch (e: any) {
      play('error')
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    setBusy(true)
    const ok = await onSave({ provider: provider!, model, base_url: provider === 'custom' ? address : null, ...(key.trim() && { api_key: key.trim() }) })
    setBusy(false)
    if (ok) close(false)
  }

  return (
    <Sheet open={open} onOpenChange={close} title={info?.name ?? 'Service IA'} description={info ? info.hint : 'C’est lui qui rédige les réponses. Vous payez vos échanges directement chez lui.'}>
      {!info ? (
        <List className="bg-transparent">
          {included && (
            <Row icon="gift" tone="orange" title="Compris avec Whatooz" detail="Rien à configurer" value={settings.provider === 'included' ? 'Actif' : undefined} onClick={async () => (await onSave({ provider: 'included' })) && close(false)} />
          )}
          {PROVIDERS.map((p) => (
            <Row
              key={p.id}
              icon={p.id === 'custom' ? 'code' : 'sparkle'}
              tone={p.id === 'gemini' ? 'blue' : 'gray'}
              title={p.name}
              detail={p.hint}
              value={settings.provider === p.id && settings.has_key ? 'Actif' : p.id === 'gemini' && !settings.has_key ? 'Conseillé' : undefined}
              onClick={() => pick(p.id)}
            />
          ))}
        </List>
      ) : (
        <div className="space-y-4">
          {info.keyUrl && (
            <a href={info.keyUrl} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'lg', 'w-full')}>
              Obtenir une clé <ExternalLink className="size-3.5" />
            </a>
          )}
          {provider === 'custom' && (
            <Field label="Adresse du service">
              <Input type="url" placeholder="https://…/v1" value={address} onChange={(e) => setAddress(e.target.value)} />
            </Field>
          )}
          <Field label="Clé" hint={known ? 'Une clé est déjà enregistrée. Laissez vide pour la garder.' : 'Elle est chiffrée et n’est plus jamais affichée.'} error={error}>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => {
                setKey(e.target.value)
                setModels([])
                setError('')
              }}
            />
          </Field>
          {models.length > 0 && (
            <Field label="Modèle" className="animate-in-up">
              <Select value={model} onValueChange={setModel}>
                {models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </Field>
          )}
          <Button size="lg" className="w-full" loading={busy} disabled={models.length ? !model : !(key.trim() || known) || (provider === 'custom' && !address)} onClick={models.length ? save : check}>
            {models.length ? 'Utiliser ce service' : 'Vérifier la clé'}
          </Button>
          <Button size="lg" variant="ghost" className="w-full" onClick={() => setProvider(null)}>
            Autre service
          </Button>
        </div>
      )}
    </Sheet>
  )
}
