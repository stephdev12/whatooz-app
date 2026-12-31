'use client'

import { useEffect, useState } from 'react'
import { AuthShell } from '@/components/auth/auth-shell'
import { queryParam } from '@/lib/safe-next'

/** Last page of the Google window: tells the builder, then closes itself. */
export default function GoogleDonePage() {
  const [status, setStatus] = useState<string | null>(null)
  useEffect(() => {
    const status = queryParam('google') ?? 'error'
    setStatus(status)
    if (!window.opener) return
    window.opener.postMessage({ type: 'google-oauth', status }, window.location.origin)
    setTimeout(() => window.close(), 400)
  }, [])
  return <AuthShell mood={!status ? undefined : status === 'connected' ? 'happy' : 'sad'} title={!status ? 'Un instant' : status === 'connected' ? 'Google est relié' : status === 'cancelled' ? 'Connexion annulée' : 'Google n’a pas pu être relié'} text="Fermez cette fenêtre pour revenir à votre automatisation." />
}
