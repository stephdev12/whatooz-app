'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import { queryParam } from '@/lib/safe-next'
import { play } from '@/lib/sound'

/** Join a team with the code its administrator shares. */
export default function JoinPage() {
  const router = useRouter()
  const { user, loading } = useAuth()
  const { refreshOrganizations, setActiveOrganization } = useOrganization()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => setCode((queryParam('code') ?? '').toUpperCase()), [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const typed = code.trim().toUpperCase()
    if (!user) return router.push(`/login?next=${encodeURIComponent(`/join?code=${typed}`)}`)
    setBusy(true)
    setError('')
    try {
      const { organization } = await api('/api/organization/join', null, { body: { access_code: typed } })
      await refreshOrganizations()
      if (organization?.id) setActiveOrganization(organization.id)
      play('success')
      router.push('/dashboard')
    } catch (err: any) {
      play('error')
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <AuthShell title="Rejoindre une équipe" text="Entrez le code que votre administrateur vous a donné." mood={error ? 'sad' : undefined}>
      <form onSubmit={submit}>
        <Input
          aria-label="Code d’accès"
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="h-14 text-center font-heading text-[22px] font-semibold tracking-[0.12em]"
        />
        {error && (
          <p role="alert" className="mt-4 text-center text-[14px] text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-5 w-full" loading={busy} disabled={loading || !code.trim()}>
          {user || loading ? 'Rejoindre' : 'Se connecter pour rejoindre'}
        </Button>
      </form>
    </AuthShell>
  )
}
