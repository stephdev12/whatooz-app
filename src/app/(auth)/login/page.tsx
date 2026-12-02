'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { safeNext, queryParam } from '@/lib/safe-next'
import { Loader2 } from 'lucide-react'
import { CoolIcon } from '@/components/icons/coolicon'

import { WhatoozLogo } from '@/components/ui/whatooz-logo'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const supabase = createClient()

  // Prefill from invitation links (/login?email=...&next=/invite/...)
  useEffect(() => {
    const e = queryParam('email')
    if (e) setEmail(e)
  }, [])

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      setError(error.message)
      setLoading(false)
      return
    }

    router.push(safeNext('/dashboard'))
    router.refresh()
  }

  return (
    <div className="flex min-h-screen bg-background p-0 lg:p-8">
      
      {/* Left side: Branding / Marketing (Hidden on mobile) */}
      <div className="hidden lg:flex flex-1 flex-col justify-between rounded-[32px] bg-gradient-to-br from-[#fe5105]/10 via-[#fe5105]/5 to-transparent p-12 relative overflow-hidden">
        <Link href="/" className="relative z-10 flex items-center gap-2">
          <WhatoozLogo size="sm" showText={false} />
        </Link>
        
        <div className="relative z-10 max-w-lg mb-12">
          <p className="text-sm font-medium text-[#fe5105] mb-4">Gérez votre activité facilement</p>
          <h1 className="text-4xl font-display font-bold text-foreground leading-[1.1]">
            Accédez à votre hub personnel pour plus de clarté et de productivité.
          </h1>
        </div>

        {/* Decorative subtle background blur/shapes can go here if needed */}
      </div>

      {/* Right side: Auth Form */}
      <div className="flex flex-1 flex-col items-center justify-center p-4 sm:p-6 lg:p-12 relative">
        <Link 
          href="/"
          className="absolute top-4 left-4 lg:hidden flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors bg-card px-3 py-1.5 rounded-full border border-border"
        >
          <CoolIcon name="arrow-left-sm" size={16} duotone={true} />
          Accueil
        </Link>

        <div className="w-full max-w-sm space-y-8">
          <div className="lg:hidden flex justify-center mb-8">
            <WhatoozLogo size="sm" showText={false} />
          </div>

          <div>
            <h2 className="text-2xl font-display font-bold text-foreground">
              Connectez-vous
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Accédez à vos flux, commandes et clients en un seul endroit.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            {/* Email */}
            <div className="space-y-2">
              <label
                htmlFor="email"
                className="text-sm font-medium text-card-foreground"
              >
                Email
              </label>
              <div className="relative">
                <CoolIcon name="mail" size={16} duotone={true} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="adresse@exemple.com"
                  required
                  className="w-full rounded-lg border border-border bg-input py-2.5 pl-10 pr-4 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-[#fe5105] focus:ring-1 focus:ring-[#fe5105]"
                />
              </div>
            </div>

            {/* Password */}
            <div className="space-y-2">
              <label
                htmlFor="password"
                className="text-sm font-medium text-card-foreground"
              >
                Mot de passe
              </label>
              <div className="relative">
                <CoolIcon name="lock" size={16} duotone={true} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-lg border border-border bg-input py-2.5 pl-10 pr-4 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-[#fe5105] focus:ring-1 focus:ring-[#fe5105]"
                />
              </div>
            </div>

            {/* Error */}
            {error && (
              <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#fe5105] px-4 py-2.5 text-sm font-medium text-white transition-all hover:bg-[#e04602] disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  Se connecter
                  <CoolIcon name="arrow-right-sm" size={16} duotone={true} />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Pas encore de compte ?{' '}
            <Link
              href="/register"
              className="font-medium text-[#fe5105] hover:underline"
            >
              Créer un compte
            </Link>
          </p>
        </div>

        <p className="text-center text-xs text-muted-foreground mt-8">
          Par Onlice • whatooz.space
        </p>
      </div>
    </div>
  )
}
