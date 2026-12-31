'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use, useEffect, useState } from 'react'
import { AuthShell, authLink } from '@/components/auth/auth-shell'
import { Button, buttonClass } from '@/components/ui/button'
import { api } from '@/lib/api'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

const ROLES: Record<string, string> = { ADMIN: 'administrateur', MANAGER: 'responsable', AGENT: 'conseiller', VIEWER: 'observateur' }

interface Preview {
  invitation: {
    email: string
    role: string
    status: 'pending' | 'accepted' | 'revoked' | 'expired'
    organization: { id: string; name: string; logo_url: string | null }
    inviterName: string | null
  }
  session: { email: string; matches: boolean } | null
}

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const router = useRouter()
  const [data, setData] = useState<Preview | null>(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const url = `/api/invitations/${encodeURIComponent(token)}`

  useEffect(() => {
    api<Preview>(url, null).then(setData).catch(() => setMissing(true))
  }, [url])

  if (missing) {
    return <AuthShell mood="sad" title="Lien non valide" text="Une invitation plus récente l’a peut-être remplacé. Demandez à votre administrateur de vous la renvoyer." />
  }
  if (!data) return null

  const { invitation: inv, session } = data
  const query = `?email=${encodeURIComponent(inv.email)}&next=${encodeURIComponent(`/invite/${token}`)}`

  const accept = async () => {
    setBusy(true)
    setError('')
    try {
      const { organizationId } = await api(url, null, { method: 'POST' })
      localStorage.setItem('whatooz_active_org', organizationId)
      play('success')
      router.push('/dashboard/inbox')
      router.refresh()
    } catch (e: any) {
      play('error')
      setError(e.message)
      setBusy(false)
    }
  }

  if (inv.status === 'accepted') {
    return (
      <AuthShell mood="happy" title={`Vous êtes dans l’équipe ${inv.organization.name}`}>
        <Link href="/dashboard/inbox" className={buttonClass('default', 'lg', 'w-full')}>
          Ouvrir les messages
        </Link>
      </AuthShell>
    )
  }
  if (inv.status !== 'pending') {
    return <AuthShell mood="sad" title={inv.status === 'expired' ? 'Invitation expirée' : 'Invitation annulée'} text="Demandez à votre administrateur de vous en envoyer une nouvelle." />
  }

  return (
    <AuthShell
      title={`Rejoindre ${inv.organization.name}`}
      mood={error ? 'sad' : undefined}
      text={
        <>
          {inv.inviterName ? `${inv.inviterName} vous invite` : 'Vous êtes invité'} comme {ROLES[inv.role] ?? 'membre'}.
        </>
      }
      footer={
        !session ? (
          <>
            Déjà un compte ?{' '}
            <Link href={`/login${query}`} className={authLink}>
              Se connecter
            </Link>
          </>
        ) : undefined
      }
    >
      {!session ? (
        <Link href={`/register${query}`} className={buttonClass('default', 'lg', 'w-full')}>
          Créer mon compte
        </Link>
      ) : session.matches ? (
        <Button size="lg" className="w-full" loading={busy} onClick={accept}>
          Rejoindre l’équipe
        </Button>
      ) : (
        <>
          <p className="mb-5 text-center text-[14px] leading-relaxed text-muted-foreground">
            Cette invitation est pour {inv.email}, mais vous êtes connecté avec {session.email}.
          </p>
          <Button
            size="lg"
            className="w-full"
            onClick={async () => {
              await createClient().auth.signOut()
              window.location.href = `/login${query}`
            }}
          >
            Changer de compte
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="mt-4 text-center text-[14px] text-destructive">
          {error}
        </p>
      )}
    </AuthShell>
  )
}
