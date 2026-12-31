'use client'

import Link from 'next/link'
import { use, useState } from 'react'
import { AuthShell, authLink } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { api } from '@/lib/api'

export default function ForgotPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const typed = use(searchParams).email
  const [email, setEmail] = useState(typeof typed === 'string' ? typed : '')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/api/auth/forgot', null, { body: { email } })
      setSent(true)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const back = (
    <Link href="/login" className={authLink}>
      Retour à la connexion
    </Link>
  )

  if (sent) {
    return <AuthShell mood="happy" title="Regardez vos e-mails" text={<>Si un compte existe pour {email.trim()}, un lien vient de partir. Pensez aux indésirables.</>} footer={back} />
  }

  return (
    <AuthShell title="Mot de passe oublié" text="Recevez un lien pour en choisir un nouveau." footer={back} mood={error ? 'sad' : undefined}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="E-mail">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-2 w-full" loading={busy}>
          Recevoir le lien
        </Button>
      </form>
    </AuthShell>
  )
}
