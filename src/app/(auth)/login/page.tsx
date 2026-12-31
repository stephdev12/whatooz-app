'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { AuthShell, authLink } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { queryParam, safeNext } from '@/lib/safe-next'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    setEmail(queryParam('email') ?? '')
    setQuery(window.location.search)
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      play('error')
      setError(
        /not confirmed/i.test(error.message)
          ? 'Confirmez d’abord votre adresse avec le lien reçu par e-mail.'
          : error.status === 429
            ? 'Trop d’essais. Patientez une minute.'
            : error.status === 400
              ? 'E-mail ou mot de passe incorrect.'
              : 'Connexion impossible. Vérifiez votre réseau.'
      )
      setBusy(false)
      return
    }
    setDone(true)
    router.push(safeNext('/dashboard'))
    router.refresh()
  }

  return (
    <AuthShell
      title="Bon retour"
      mood={error ? 'sad' : done ? 'happy' : undefined}
      footer={
        <>
          Pas encore de compte ?{' '}
          <Link href={`/register${query}`} className={authLink}>
            En créer un
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="E-mail">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Mot de passe">
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Link href={email.trim() ? `/forgot?email=${encodeURIComponent(email.trim())}` : '/forgot'} className="block w-fit text-[13px] text-muted-foreground hover:text-foreground">
          Mot de passe oublié ?
        </Link>
        {error && (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-2 w-full" loading={busy}>
          Se connecter
        </Button>
      </form>
    </AuthShell>
  )
}
