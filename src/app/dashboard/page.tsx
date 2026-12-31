'use client'

import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Activity } from '@/components/home/activity'
import { DeviceInvite } from '@/components/home/device-invite'
import { Card, Empty, List, Page, Row, Skeleton } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import { formatNumber, plural } from '@/lib/format'

type Period = '7' | '30' | '90'

function firstName(user: any) {
  const name = String(user?.user_metadata?.full_name || '').trim().split(/\s+/)[0]
  return name ? ` ${name}` : ''
}

export default function HomePage() {
  const { user } = useAuth()
  const { activeOrganization } = useOrganization()
  const [period, setPeriod] = useState<Period>('30')
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const id = activeOrganization?.id

  useEffect(() => {
    if (!id) return
    let current = true
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    api(`/api/overview?days=${period}&tz=${encodeURIComponent(tz)}`, id)
      .then((d) => {
        if (!current) return
        setData(d)
        setError(null)
      })
      .catch((e) => current && setError(e.message))
    return () => {
      current = false
    }
  }, [id, period])

  const s = data?.situation
  const steps = data && [
    { done: data.setup.number, title: 'Relier votre numéro WhatsApp', href: '/dashboard/settings/numbers', icon: 'phoneAdd' as const, tone: 'green' as const },
    { done: data.setup.team, title: 'Inviter votre équipe', href: '/dashboard/team?inviter=1', icon: 'userPlus' as const, tone: 'sky' as const },
    { done: data.setup.automation, title: 'Créer une première automatisation', href: '/dashboard/automations', icon: 'automation' as const, tone: 'amber' as const },
    { done: data.setup.ai, title: 'Connecter votre IA à Whatooz', href: '/dashboard/assistant/connections', icon: 'connect' as const, tone: 'violet' as const },
  ]
  const remaining = steps?.filter((x: { done: boolean }) => !x.done).length ?? 0

  return (
    <Page
      title={`Bonjour${firstName(user)}`}
      actions={
        <Segmented
          label="Période"
          value={period}
          onChange={setPeriod}
          options={[
            { value: '7', label: '7 j' },
            { value: '30', label: '30 j' },
            { value: '90', label: '90 j' },
          ]}
        />
      }
    >
      {id && <DeviceInvite organizationId={id} />}
      {error && !data ? (
        <Card>
          <Empty icon="warning" tone="amber" title="Statistiques indisponibles">
            {error}
          </Empty>
        </Card>
      ) : !data ? (
        <div className="space-y-7">
          <Skeleton className="h-80 rounded-2xl" />
          <div className="grid gap-7 md:grid-cols-2">
            <Skeleton className="h-52 rounded-2xl" />
            <Skeleton className="h-52 rounded-2xl" />
          </div>
        </div>
      ) : (
        <div className="stagger">
          {remaining > 0 && (
            <List title={`Pour bien démarrer, ${plural(remaining, 'étape')}`}>
              {steps!.map((x: NonNullable<typeof steps>[number]) => (
                <Row
                  key={x.href}
                  icon={x.icon}
                  tone={x.done ? 'gray' : x.tone}
                  title={<span className={x.done ? 'font-normal text-muted-foreground' : undefined}>{x.title}</span>}
                  href={x.done ? undefined : x.href}
                >
                  {x.done && <Check className="size-4.5 text-success" aria-label="Fait" />}
                </Row>
              ))}
            </List>
          )}

          <div className="mb-7">
            <Activity days={data.days} totals={data.totals} previous={data.previous} currency={data.currency} />
          </div>

          <div className="grid gap-x-7 md:grid-cols-2">
            <List title="À suivre">
              <Row icon="inbox" tone="blue" title="Messages à lire" value={formatNumber(s.unread)} href="/dashboard/inbox" />
              <Row icon="orders" tone="teal" title="Commandes à payer" value={formatNumber(s.toPay)} href="/dashboard/orders" />
              <Row icon="broadcast" tone="rose" title="Diffusions programmées" value={formatNumber(s.scheduled)} href="/dashboard/campaigns" />
              <Row icon="automation" tone="amber" title="Automatisations actives" value={formatNumber(s.automations)} href="/dashboard/automations" />
            </List>
            <List title="Créer">
              <Row icon="broadcast" tone="rose" title="Une diffusion" href="/dashboard/campaigns/new" />
              <Row icon="automation" tone="amber" title="Une automatisation" href="/dashboard/automations?nouvelle=1" />
              <Row icon="form" tone="sky" title="Un formulaire" href="/dashboard/flows/new" />
              <Row icon="template" tone="violet" title="Un modèle de message" href="/dashboard/templates/create" />
            </List>
          </div>
        </div>
      )}
    </Page>
  )
}
