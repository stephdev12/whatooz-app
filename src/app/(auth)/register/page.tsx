'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { AuthShell, authLink } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { Select } from '@/components/ui/select'
import { api } from '@/lib/api'
import { queryParam, safeNext } from '@/lib/safe-next'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

const COUNTRIES: [code: string, name: string, zones?: string][] = [
  ['237', 'Cameroun', 'Africa/Douala'],
  ['225', 'Côte d’Ivoire', 'Africa/Abidjan'],
  ['221', 'Sénégal', 'Africa/Dakar'],
  ['241', 'Gabon', 'Africa/Libreville'],
  ['242', 'Congo', 'Africa/Brazzaville'],
  ['243', 'RD Congo', 'Africa/Kinshasa Africa/Lubumbashi'],
  ['228', 'Togo', 'Africa/Lome'],
  ['229', 'Bénin', 'Africa/Porto-Novo'],
  ['226', 'Burkina Faso', 'Africa/Ouagadougou'],
  ['223', 'Mali', 'Africa/Bamako'],
  ['224', 'Guinée', 'Africa/Conakry'],
  ['227', 'Niger', 'Africa/Niamey'],
  ['235', 'Tchad', 'Africa/Ndjamena'],
  ['212', 'Maroc', 'Africa/Casablanca'],
  ['213', 'Algérie', 'Africa/Algiers'],
  ['216', 'Tunisie', 'Africa/Tunis'],
  ['33', 'France', 'Europe/Paris'],
  ['32', 'Belgique', 'Europe/Brussels'],
  ['41', 'Suisse', 'Europe/Zurich'],
  ['44', 'Royaume-Uni', 'Europe/London'],
  ['1', 'Canada, États-Unis'],
]

export default function RegisterPage() {
  const router = useRouter()
  const [step, setStep] = useState<'details' | 'code' | 'confirm'>('details')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [country, setCountry] = useState('237')
  const [local, setLocal] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [query, setQuery] = useState('')
  const mood = error ? 'sad' : done ? 'happy' : undefined
  const phone = `+${country}${local.replace(/\D/g, '').replace(/^0+/, '')}`

  useEffect(() => {
    setEmail(queryParam('email') ?? '')
    setQuery(window.location.search)
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const found = COUNTRIES.find(([, , zones]) => zones?.split(' ').includes(zone))
    if (found) setCountry(found[0])
  }, [])

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e: any) {
      play('error')
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const sendCode = () =>
    attempt(async () => {
      await api('/api/auth/send-2fa', null, { body: { phone, email: email.trim() } })
      setCode('')
      setStep('code')
    })

  const create = (typed: string) =>
    attempt(async () => {
      await api('/api/auth/verify-2fa', null, { body: { phone, code: typed } })
      const supabase = createClient()
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: name.trim() }, emailRedirectTo: `${window.location.origin}${safeNext('/dashboard')}` },
      })
      if (error) {
        throw new Error(
          /already registered/i.test(error.message)
            ? 'Ce compte existe déjà. Connectez-vous.'
            : /password/i.test(error.message)
              ? 'Mot de passe trop simple : choisissez-en un plus long.'
              : 'Création impossible. Réessayez dans un instant.'
        )
      }
      if (data.user) {
        await supabase.from('profiles').insert({ user_id: data.user.id, full_name: name.trim(), email: email.trim(), whatsapp_number: phone, platform_role: 'USER' })
      }
      play('success')
      setDone(true)
      // Without a session, the address has to be confirmed first
      if (!data.session) return setStep('confirm')
      router.push(safeNext('/dashboard'))
      router.refresh()
    })

  if (step === 'confirm') {
    return <AuthShell mood="happy" title="Dernière étape" text={<>Ouvrez le lien envoyé à {email.trim()} pour activer votre compte.</>} />
  }

  if (step === 'code') {
    return (
      <AuthShell
        title="Entrez le code"
        mood={mood}
        text={<>Il vient d’arriver sur WhatsApp au {phone}.</>}
        footer={
          <button type="button" onClick={() => setStep('details')} className={authLink}>
            Changer de numéro
          </button>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            create(code)
          }}
        >
          <Input
            aria-label="Code à 6 chiffres"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '')
              setCode(digits)
              if (digits.length === 6 && !busy) create(digits)
            }}
            className="h-16 text-center font-heading text-[28px] font-semibold tabular-nums tracking-[0.35em] indent-[0.35em]"
          />
          {error && (
            <p role="alert" className="mt-4 text-center text-[14px] text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="mt-5 w-full" loading={busy} disabled={code.length !== 6}>
            Continuer
          </Button>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Créez votre compte"
      mood={mood}
      footer={
        <>
          Déjà inscrit ?{' '}
          <Link href={`/login${query}`} className={authLink}>
            Se connecter
          </Link>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          sendCode()
        }}
      >
        <Field label="Nom et prénom">
          <Input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="E-mail">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Mot de passe" hint="8 caractères au moins">
          <PasswordInput id="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Numéro WhatsApp" hint="Pour recevoir votre code de vérification">
          <div className="flex gap-2">
            <Select aria-label="Pays" value={country} onValueChange={setCountry} className="w-32 shrink-0">
              {COUNTRIES.map(([c, label]) => (
                <option key={c} value={c}>
                  +{c} {label}
                </option>
              ))}
            </Select>
            <Input id="phone" aria-label="Numéro WhatsApp" type="tel" inputMode="tel" autoComplete="tel-national" required value={local} onChange={(e) => setLocal(e.target.value)} />
          </div>
        </Field>
        {error && (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-2 w-full" loading={busy}>
          Continuer
        </Button>
      </form>
    </AuthShell>
  )
}
