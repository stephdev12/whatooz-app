'use client'

import { useCallback, useEffect, useState } from 'react'
import { useInstaller } from '@/components/shell/installer'
import { Button } from '@/components/ui/button'
import { List, Page, Row, SkeletonList } from '@/components/ui/page'
import { Switch } from '@/components/ui/switch'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { hasRole } from '@/lib/auth/roles'
import { formatWhen } from '@/lib/format'
import { notify } from '@/lib/notify'
import { currentSubscription, disablePush, enablePush, pushState, type PushState } from '@/lib/push/device'
import { KINDS, NOTICE_KINDS, type NoticeKind } from '@/lib/push/kinds'

interface Data {
  muted: string[]
  devices: { id: string; name: string; endpoint: string; seen_at: string }[]
}
const DETAIL: Partial<Record<PushState, string>> = {
  blocked: 'Bloquées par votre navigateur',
  install: 'Installez d’abord Whatooz',
  unsupported: 'Ce navigateur ne les permet pas',
}
const HELP: Partial<Record<PushState, string>> = {
  blocked: 'Pour les débloquer, ouvrez les réglages du site à côté de l’adresse, autorisez les notifications, puis revenez ici.',
  install: 'Sur iPhone et iPad, seules les applications posées sur l’écran d’accueil peuvent vous prévenir.',
  unsupported: 'Essayez avec Chrome, Edge, Firefox ou Safari à jour.',
}

export default function NotificationsPage() {
  const { activeOrganization } = useOrganization()
  const { role } = usePermissions()
  const id = activeOrganization?.id
  const { start, guide } = useInstaller()
  const [state, setState] = useState<PushState | null>(null)
  const [here, setHere] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<'switch' | 'test' | null>(null)

  const look = useCallback(async () => {
    if (!id) return
    const [now, subscription, loaded] = await Promise.all([pushState(), currentSubscription().catch(() => null), api<Data>('/api/push', id).catch(() => null)])
    // The server forgot this device: it is off, whatever the browser says
    const known = loaded?.devices.some((d) => d.endpoint === subscription?.endpoint)
    setState(now === 'on' && loaded && !known ? 'off' : now)
    setHere(subscription?.endpoint ?? null)
    if (loaded) setData(loaded)
  }, [id])
  useEffect(() => void look(), [look])

  const during = async (what: 'switch' | 'test', work: () => Promise<unknown>) => {
    setBusy(what)
    try {
      await work()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(null)
    }
  }
  const turn = (on: boolean) =>
    during('switch', async () => {
      if (on) {
        const result = await enablePush(id!)
        if (result === 'on') notify.done('Notifications activées')
      } else await disablePush()
      await look()
    })
  const choose = async (kind: NoticeKind, on: boolean) => {
    const before = data!
    setData({ ...before, muted: on ? before.muted.filter((k) => k !== kind) : [...before.muted, kind] })
    try {
      await api('/api/push', id, { method: 'PATCH', body: { kind, on } })
    } catch (e: any) {
      setData(before)
      notify.failed(e.message)
    }
  }
  const forget = (device: Data['devices'][number]) =>
    during('switch', async () => {
      await api('/api/push', null, { method: 'DELETE', body: { id: device.id } })
      setData((d) => d && { ...d, devices: d.devices.filter((x) => x.id !== device.id) })
    })

  const others = data?.devices.filter((d) => d.endpoint !== here) ?? []
  return (
    <Page title="Notifications" back="/dashboard/settings" width="narrow">
      {!state || !data ? (
        <SkeletonList rows={6} />
      ) : (
        <>
          <List footer={HELP[state]}>
            <Row icon="bell" tone="orange" title="Sur cet appareil" detail={DETAIL[state]}>
              {state === 'install' ? (
                <Button size="sm" variant="secondary" onClick={() => void start()}>Voir comment</Button>
              ) : (
                (state === 'on' || state === 'off') && <Switch ariaLabel="Notifications sur cet appareil" checked={state === 'on'} disabled={busy === 'switch'} onCheckedChange={(on) => void turn(on)} />
              )}
            </Row>
            {state === 'on' && (
              <Row title="Voir si elles arrivent">
                <Button size="sm" variant="secondary" loading={busy === 'test'} onClick={() => void during('test', () => api('/api/push/test', null, { body: { endpoint: here } }))}>Essayer</Button>
              </Row>
            )}
          </List>

          <List title="Me prévenir pour">
            {NOTICE_KINDS.filter((k) => hasRole(role, KINDS[k].minRole)).map((k) => (
              <Row key={k} icon={KINDS[k].icon} tone={KINDS[k].tone} title={KINDS[k].label} detail={KINDS[k].detail}>
                <Switch ariaLabel={KINDS[k].label} checked={!data.muted.includes(k)} onCheckedChange={(on) => void choose(k, on)} />
              </Row>
            ))}
          </List>

          {others.length > 0 && (
            <List title="Vos autres appareils">
              {others.map((d) => (
                <Row key={d.id} title={d.name} detail={`Vu ${formatWhen(d.seen_at).toLowerCase()}`}>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void forget(d)}>Retirer</Button>
                </Row>
              ))}
            </List>
          )}
        </>
      )}
      {guide}
    </Page>
  )
}
