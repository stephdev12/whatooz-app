'use client'

import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useInstaller } from '@/components/shell/installer'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { Card } from '@/components/ui/page'
import { notify } from '@/lib/notify'
import { enablePush, pushState, type PushState } from '@/lib/push/device'

const LATER = 'whatooz_invite_later'

/** Notifications first, then the installation. One thing at a time, and never again once closed. */
export function DeviceInvite({ organizationId }: { organizationId: string }) {
  const { how, start, guide } = useInstaller()
  const [push, setPush] = useState<PushState | null>(null)
  const [closed, setClosed] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setClosed((localStorage.getItem(LATER) ?? '').split(','))
    void pushState().then(setPush)
  }, [])

  const enable = async () => {
    setBusy(true)
    try {
      const state = await enablePush(organizationId)
      setPush(state)
      if (state === 'on') notify.done('Notifications activées')
      if (state === 'blocked') notify.info('Votre navigateur les bloque', 'Autorisez Whatooz dans les réglages du site, à côté de l’adresse.')
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }

  const invites: { key: string; when: boolean; icon: IconName; title: string; text: string; label: string; act: () => void }[] = [
    { key: 'push', when: push === 'off', icon: 'bell', title: 'Ne ratez aucun message', text: 'Messages, ventes et diffusions, même quand Whatooz est fermé.', label: 'Activer', act: () => void enable() },
    { key: 'install', when: push !== null && push !== 'off' && (how === 'ready' || how === 'ios'), icon: 'download', title: 'Whatooz sur votre écran', text: how === 'ios' ? 'Installez-le pour recevoir vos messages et vos ventes en notification.' : 'Installez-le comme une application, sans passer par le navigateur.', label: how === 'ios' ? 'Voir comment' : 'Installer', act: () => void start() },
  ]
  const invite = invites.find((i) => i.when && !closed.includes(i.key))
  const later = (key: string) => {
    const next = [...closed.filter(Boolean), key]
    localStorage.setItem(LATER, next.join(','))
    setClosed(next)
  }

  return (
    <>
      {invite && (
        <Card key={invite.key} className="mb-7 flex animate-in-up flex-wrap items-center gap-x-3.5 gap-y-3 py-3.5 pl-4 pr-3">
          <Icon name={invite.icon} tone="orange" size={30} />
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-[14.5px] font-semibold">{invite.title}</p>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{invite.text}</p>
          </div>
          <div className="flex items-center gap-1 max-sm:ml-auto">
            <Button size="sm" loading={busy} onClick={invite.act}>{invite.label}</Button>
            <Button size="icon-sm" variant="ghost" aria-label="Plus tard" onClick={() => later(invite.key)}><X className="size-4" /></Button>
          </div>
        </Card>
      )}
      {guide}
    </>
  )
}
