'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { AuthShell, authLink } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { api } from '@/lib/api'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

/** Opened from the e-mail. The link is only used up once a password is sent: mail scanners open links too. */
export default function ResetPage() {
  const router = useRouter()
  const opened = useRef(false)
  const [password, setPassword] = useState('')
  const [dead, setDead] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => setDead(window.location.hash.length < 2), [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const fail = (message: string) => {
      play('error')
      setError(message)
      setBusy(false)
    }
    const { auth } = createClient()
    if (!opened.current) {
      const { error } = await auth.verifyOtp({ type: 'recovery', token_hash: window.location.hash.slice(1) })
      if (error?.status === 429) return fail('Trop d’essais. Patientez une minute.')
      if (error && (!error.status || error.status >= 500)) return fail('Connexion perdue. Réessayez.')
      if (error) return setDead(true)
      opened.current = true
    }
    const { error } = await auth.updateUser({ password })
    if (error) return fail(error.code === 'same_password' ? 'C’est déjà votre mot de passe. Choisissez-en un autre.' : 'Mot de passe refusé : choisissez-en un plus long.')
    // Whoever knew the old one is signed out
    await auth.signOut({ scope: 'others' })
    await api('/api/push', null, { method: 'DELETE', body: { all: true } }).catch(() => undefined)
    play('success')
    setDone(true)
    router.push('/dashboard')
    router.refresh()
  }

  if (dead) {
    return (
      <AuthShell
        title="Ce lien ne marche plus"
        mood="sad"
        text="Il a déjà servi ou il a expiré."
        footer={
          <Link href="/forgot" className={authLink}>
            Recevoir un nouveau lien
          </Link>
        }
      />
    )
  }

  return (
    <AuthShell title="Nouveau mot de passe" mood={error ? 'sad' : done ? 'happy' : undefined}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Mot de passe" hint="8 caractères au moins">
          <PasswordInput id="password" autoComplete="new-password" autoFocus minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-2 w-full" loading={busy}>
          Enregistrer
        </Button>
      </form>
    </AuthShell>
  )
}
