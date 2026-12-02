'use client'

import { useEffect, useState } from 'react'

/** Landing page of the Google OAuth popup: notifies the builder and closes itself. */
export default function GoogleDonePage() {
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('google') || 'error'
    setStatus(s)
    if (window.opener) {
      window.opener.postMessage({ type: 'google-oauth', status: s }, window.location.origin)
      setTimeout(() => window.close(), 400)
    }
  }, [])

  const ok = status === 'connected'
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background p-6 text-center">
      <div>
        <p className="text-lg font-semibold text-foreground">
          {status === null ? '…' : ok ? 'Compte Google connecté ✓' : status === 'cancelled' ? 'Connexion annulée' : 'La connexion a échoué'}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">Vous pouvez fermer cette fenêtre et revenir à votre automatisation.</p>
      </div>
    </main>
  )
}
