'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

/** First visit: name the business, or join a team with its code. */
export function OnboardingFlow() {
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { refreshOrganizations } = useOrganization()
  const { signOut } = useAuth()
  const router = useRouter()

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = value.trim()
    if (!text || busy) return
    setBusy(true)
    setError(null)
    try {
      if (mode === 'join') {
        await api('/api/organization/join', null, { body: { access_code: text.toUpperCase() } })
      } else {
        const base = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
        const slug = `${base || 'boutique'}-${crypto.randomUUID().slice(0, 6)}`
        const { error } = await createClient().rpc('create_organization', { org_name: text, org_slug: slug })
        if (error) throw new Error('Création impossible. Réessayez.')
        router.replace('/dashboard/welcome')
      }
      play('success')
      await refreshOrganizations()
    } catch (err: any) {
      play('error')
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center p-5">
      <form onSubmit={submit} className="w-full max-w-sm animate-in-up">
        <WhatoozLogo size="lg" className="justify-center" />
        <h1 className="mt-8 text-center text-[26px] font-semibold leading-tight">{mode === 'create' ? 'Comment s’appelle votre entreprise ?' : 'Quel est le code de votre équipe ?'}</h1>
        <Segmented
          className="mx-auto mt-6"
          value={mode}
          onChange={(m) => {
            setMode(m)
            setValue('')
            setError(null)
          }}
          options={[
            { value: 'create', label: 'Créer un espace' },
            { value: 'join', label: 'Rejoindre' },
          ]}
        />
        <Input
          key={mode}
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={mode === 'create' ? 'Nom de l’entreprise' : 'Code d’équipe'}
          aria-invalid={Boolean(error)}
          placeholder={mode === 'create' ? 'Maison Awa' : 'Code reçu de votre équipe'}
          className="mt-6 h-13 bg-card text-center text-[17px] shadow-card"
        />
        {error && <p className="mt-2 text-center text-[13.5px] text-destructive">{error}</p>}
        <Button type="submit" size="lg" loading={busy} disabled={!value.trim()} className="mt-4 w-full">
          Continuer
        </Button>
        <button type="button" onClick={() => void signOut()} className="mx-auto mt-6 block text-[13px] text-muted-foreground hover:text-foreground">
          Se déconnecter
        </button>
      </form>
    </div>
  )
}
