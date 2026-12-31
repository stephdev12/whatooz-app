'use client'

import { useState } from 'react'
import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import type { IconName } from '@/components/ui/icon'
import { List, Row } from '@/components/ui/page'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { play } from '@/lib/sound'

const ICONS: Record<string, { icon: IconName; tone: 'blue' | 'amber' | 'green' }> = {
  'whatooz:read': { icon: 'eye', tone: 'blue' },
  'whatooz:write': { icon: 'automation', tone: 'amber' },
  'whatooz:send': { icon: 'broadcast', tone: 'green' },
}

interface Props {
  app: string
  host: string
  email: string
  organizations: { id: string; name: string }[]
  scopes: { id: string; label: string; detail: string }[]
  request: { client_id: string; redirect_uri: string; code_challenge: string; state?: string }
}

export function Consent({ app, host, email, organizations, scopes, request }: Props) {
  const [organization, setOrganization] = useState(organizations[0].id)
  const [granted, setGranted] = useState(scopes.map((s) => s.id))
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)
  const [error, setError] = useState('')

  const answer = async (approve: boolean) => {
    setBusy(approve ? 'yes' : 'no')
    setError('')
    try {
      const { redirect } = await api('/api/oauth/authorize', organization, { body: { ...request, organization_id: organization, scopes: granted, approve } })
      if (approve) play('success')
      window.location.href = redirect
    } catch (e: any) {
      play('error')
      setError(e.message)
      setBusy(null)
    }
  }

  return (
    <AuthShell title={`Connecter ${app}`} text={<>Elle pourra agir pour vous dans Whatooz. Vous pourrez couper l’accès à tout moment.</>} footer={<span className="text-[12.5px]">{email} · renvoie vers {host}</span>}>
      {organizations.length > 1 && (
        <Select aria-label="Entreprise" value={organization} onValueChange={setOrganization} className="mb-4">
          {organizations.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
      <List title={organizations.length === 1 ? organizations[0].name : undefined}>
        {scopes.map((s) => (
          <Row key={s.id} icon={ICONS[s.id]?.icon} tone={ICONS[s.id]?.tone} title={s.label} detail={<span className="whitespace-normal">{s.detail}</span>}>
            <Switch ariaLabel={s.label} checked={granted.includes(s.id)} onCheckedChange={(on) => setGranted((g) => (on ? [...g, s.id] : g.filter((x) => x !== s.id)))} />
          </Row>
        ))}
      </List>
      {error && (
        <p role="alert" className="mb-4 text-center text-[14px] text-destructive">
          {error}
        </p>
      )}
      <Button size="lg" className="w-full" loading={busy === 'yes'} disabled={!granted.length || busy !== null} onClick={() => answer(true)}>
        Autoriser
      </Button>
      <Button size="lg" variant="ghost" className="mt-2 w-full" loading={busy === 'no'} disabled={busy !== null} onClick={() => answer(false)}>
        Refuser
      </Button>
    </AuthShell>
  )
}
