'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, CheckCircle2, AlertTriangle, Users, LogOut } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administrateur',
  MANAGER: 'Manager',
  AGENT: 'Agent',
  VIEWER: 'Observateur',
}

type Preview = {
  invitation: {
    email: string
    role: string
    status: 'pending' | 'accepted' | 'revoked' | 'expired'
    organization: { id: string; name: string; logo_url: string | null }
    inviterName: string | null
    expiresAt: string
  }
  session: { email: string; matches: boolean } | null
}

const primaryBtn =
  'flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#fe5105] px-5 text-[15px] font-semibold text-white shadow-[0_8px_24px_-8px_rgba(254,81,5,0.6)] transition active:scale-[0.98] hover:bg-[#e94a04] disabled:opacity-60'
const secondaryBtn =
  'flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-5 text-[15px] font-medium text-foreground transition active:scale-[0.98] hover:bg-muted'

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const router = useRouter()
  const [data, setData] = useState<Preview | null>(null)
  const [loadError, setLoadError] = useState('')
  const [accepting, setAccepting] = useState(false)
  const [error, setError] = useState('')
  const [joined, setJoined] = useState(false)

  useEffect(() => {
    fetch(`/api/invitations/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Invitation introuvable')
        setData(j)
      })
      .catch((e) => setLoadError(e.message))
  }, [token])

  const next = `/invite/${encodeURIComponent(token)}`
  const qs = (email: string) => `?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`

  async function accept() {
    setAccepting(true)
    setError('')
    try {
      const r = await fetch(`/api/invitations/${encodeURIComponent(token)}`, { method: 'POST' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Impossible de rejoindre l’équipe')
      localStorage.setItem('whatooz_active_org', j.organizationId)
      setJoined(true)
      setTimeout(() => {
        router.push('/dashboard/inbox')
        router.refresh()
      }, 1200)
    } catch (e: any) {
      setError(e.message)
      setAccepting(false)
    }
  }

  async function switchAccount() {
    await createClient().auth.signOut()
    window.location.href = `/login${qs(data!.invitation.email)}`
  }

  const inv = data?.invitation

  return (
    <main className="flex min-h-[100dvh] flex-col bg-background">
      <header className="flex items-center justify-between px-5 py-4 sm:px-8">
        <Link href="/" aria-label="Accueil Whatooz">
          <WhatoozLogo size="sm" />
        </Link>
      </header>

      <div className="flex flex-1 items-start justify-center px-4 pb-10 pt-4 sm:items-center sm:pt-0">
        <div className="w-full max-w-[420px] rounded-3xl border border-border bg-card p-6 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.35)] sm:p-8">
          {!data && !loadError && (
            <div className="flex flex-col items-center gap-3 py-10 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-[#fe5105]" />
              <p className="text-sm">Chargement de l’invitation…</p>
            </div>
          )}

          {loadError && (
            <StateBlock
              icon={<AlertTriangle className="h-6 w-6 text-amber-500" />}
              title="Invitation introuvable"
              text="Ce lien n’est pas valide. Il a peut-être été remplacé par une invitation plus récente : demandez à votre administrateur de vous la renvoyer."
            >
              <Link href="/" className={secondaryBtn}>Retour à l’accueil</Link>
            </StateBlock>
          )}

          {inv && (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="mb-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-[#fe5105]/10 ring-1 ring-[#fe5105]/20">
                  {inv.organization.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={inv.organization.logo_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-2xl font-bold text-[#fe5105]">
                      {inv.organization.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {inv.inviterName ? <><strong className="text-foreground">{inv.inviterName}</strong> vous invite à rejoindre</> : 'Vous êtes invité(e) à rejoindre'}
                </p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">{inv.organization.name}</h1>
                <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#fe5105]/10 px-3 py-1 text-xs font-semibold text-[#c2410c] dark:text-[#ff8a50]">
                  <Users className="h-3.5 w-3.5" /> {ROLE_LABELS[inv.role] ?? inv.role}
                </span>
              </div>

              <div className="mt-7 space-y-3">
                {joined ? (
                  <StateBlock
                    icon={<CheckCircle2 className="h-6 w-6 text-emerald-500" />}
                    title="Bienvenue dans l’équipe !"
                    text="Redirection vers votre espace…"
                  />
                ) : inv.status === 'accepted' ? (
                  <StateBlock
                    icon={<CheckCircle2 className="h-6 w-6 text-emerald-500" />}
                    title="Invitation déjà acceptée"
                    text="Vous faites déjà partie de cette équipe."
                  >
                    <Link href="/dashboard/inbox" className={primaryBtn}>Ouvrir Whatooz</Link>
                  </StateBlock>
                ) : inv.status !== 'pending' ? (
                  <StateBlock
                    icon={<AlertTriangle className="h-6 w-6 text-amber-500" />}
                    title={inv.status === 'expired' ? 'Invitation expirée' : 'Invitation annulée'}
                    text="Demandez à un administrateur de l’équipe de vous envoyer une nouvelle invitation."
                  />
                ) : !data!.session ? (
                  <>
                    <p className="text-center text-sm text-muted-foreground">
                      Invitation pour <strong className="text-foreground">{inv.email}</strong>
                    </p>
                    <Link href={`/register${qs(inv.email)}`} className={primaryBtn}>Créer mon compte et rejoindre</Link>
                    <Link href={`/login${qs(inv.email)}`} className={secondaryBtn}>J’ai déjà un compte</Link>
                  </>
                ) : data!.session.matches ? (
                  <>
                    <button onClick={accept} disabled={accepting} className={primaryBtn}>
                      {accepting && <Loader2 className="h-4 w-4 animate-spin" />}
                      Rejoindre {inv.organization.name}
                    </button>
                    <p className="text-center text-xs text-muted-foreground">Connecté en tant que {data!.session.email}</p>
                  </>
                ) : (
                  <>
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
                      Vous êtes connecté avec <strong>{data!.session.email}</strong>, mais cette invitation est destinée à <strong>{inv.email}</strong>.
                    </div>
                    <button onClick={switchAccount} className={secondaryBtn}>
                      <LogOut className="h-4 w-4" /> Changer de compte
                    </button>
                  </>
                )}

                {error && <p className="rounded-xl bg-red-500/10 p-3 text-center text-sm text-red-600 dark:text-red-400">{error}</p>}
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  )
}

function StateBlock({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">{icon}</div>
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
      {children && <div className="mt-2 w-full space-y-3">{children}</div>}
    </div>
  )
}
