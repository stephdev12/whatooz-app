'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal, Plus } from 'lucide-react'
import type { Automation } from '@/components/automations/builder/builder'
import { NewAutomation, Recipes } from '@/components/automations/new-automation'
import { SECTIONS } from '@/components/shell/nav'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Card, Chip, Empty, Page, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { Switch } from '@/components/ui/switch'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { blockOf, problemOf, reachable } from '@/lib/automations/blocks'
import { plural } from '@/lib/format'
import { notify } from '@/lib/notify'

type Item = Automation & { executions_count: number | null }

/** The path in icons: what it does, at a glance. */
function Trail({ item }: { item: Item }) {
  const live = reachable(item.nodes, item.edges)
  const steps = item.nodes.filter((n) => live.has(n.id)).sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
  const shown = steps.slice(0, 7)
  return (
    <span aria-hidden className="flex items-center gap-1.5 max-md:hidden">
      {shown.slice(1).map((n) => {
        const b = blockOf(n)
        return <Icon key={n.id} name={b?.icon ?? 'help'} tone={b?.tone ?? 'gray'} size={19} />
      })}
      {steps.length > shown.length && <span className="text-[12px] tabular-nums text-muted-foreground">+{steps.length - shown.length}</span>}
    </span>
  )
}

export default function AutomationsPage() {
  const router = useRouter()
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [items, setItems] = useState<Item[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Item | null>(null)
  const [query, setQuery] = useState('')

  const load = useCallback(() => {
    if (!organizationId) return
    setFailed(false)
    api('/api/whatsapp/automations', organizationId).then((d) => setItems(d.automations), () => setFailed(true))
  }, [organizationId])
  useEffect(load, [load])
  useEffect(() => {
    if (new URLSearchParams(location.search).has('nouvelle')) {
      setCreating(true)
      history.replaceState(null, '', location.pathname)
    }
  }, [])

  const toggle = async (item: Item, active: boolean) => {
    const problem = active && problemOf(item.nodes, item.edges)
    if (problem) {
      notify.failed('Il manque quelque chose', problem.text)
      return router.push(`/dashboard/automations/builder/${item.id}`)
    }
    const set = (is_active: boolean) => setItems((all) => all?.map((x) => (x.id === item.id ? { ...x, is_active } : x)) ?? null)
    set(active)
    try {
      await api('/api/whatsapp/automations', organizationId, { method: 'PATCH', body: { id: item.id, active } })
    } catch (e: any) {
      set(!active)
      notify.failed(e.message)
    }
  }
  const copy = async (item: Item) => {
    try {
      const { id } = await api('/api/whatsapp/automations', organizationId, { body: { copyOf: item.id } })
      router.push(`/dashboard/automations/builder/${id}`)
    } catch (e: any) {
      notify.failed(e.message)
    }
  }
  const remove = async () => {
    const item = deleting!
    setDeleting(null)
    setItems((all) => all?.filter((x) => x.id !== item.id) ?? null)
    try {
      await api(`/api/whatsapp/automations?id=${item.id}`, organizationId, { method: 'DELETE' })
    } catch (e: any) {
      notify.failed(e.message)
      load()
    }
  }

  const q = query.trim().toLowerCase()
  const shown = items?.filter((x) => x.name.toLowerCase().includes(q)).sort((a, b) => Number(b.is_active) - Number(a.is_active))

  return (
    <Page
      title={SECTIONS.automations.label}
      tabs={[...SECTIONS.automations.tabs]}
      tab="automations"
      actions={isManager && Boolean(items?.length) && <Button onClick={() => setCreating(true)}><Plus className="size-4" />Nouvelle</Button>}
    >
      {failed ? (
        <Empty icon="warning" title="Automatisations indisponibles" action={<Button onClick={load}>Réessayer</Button>} />
      ) : !shown ? (
        <SkeletonList rows={4} />
      ) : !items!.length ? (
        <>
          <Empty icon="automation" tone="orange" title="Laissez Whatooz répondre à votre place" className="py-10" action={isManager && <Button variant="secondary" onClick={() => setCreating(true)}>Partir de zéro</Button>}>
            Choisissez un départ. Vous pourrez tout modifier et l’essayer avant de la mettre en marche.
          </Empty>
          {isManager && <Recipes organizationId={organizationId} />}
        </>
      ) : (
        <>
          {items!.length > 7 && <SearchField value={query} onChange={setQuery} className="mb-4 max-w-sm" />}
          <Card className="stagger overflow-hidden [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:inset-x-4 [&>*+*]:before:top-0 [&>*+*]:before:h-px [&>*+*]:before:bg-border">
            {shown.map((item) => {
              const trigger = item.nodes.find((n) => n.type === 'triggerNode')
              const block = trigger && blockOf(trigger)
              const detail = trigger && block?.summary?.(trigger.data as any)
              return (
                <div key={item.id} className="group relative flex min-h-[72px] items-center gap-4 px-4 transition-colors hover:bg-muted/70">
                  <button type="button" onClick={() => router.push(`/dashboard/automations/builder/${item.id}`)} className="flex min-w-0 flex-1 items-center gap-4 py-3 text-left after:absolute after:inset-0">
                    <Icon name={block?.icon ?? 'automation'} tone={item.is_active ? (block?.tone ?? 'gray') : 'gray'} size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-medium">{item.name}</span>
                        {item.is_active && item.unpublished && <Chip tone="amber">À publier</Chip>}
                      </span>
                      <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                        {[block?.label, detail].filter(Boolean).join(' : ')}
                        {item.executions_count ? ` · ${plural(item.executions_count, 'fois', 'fois')}` : ''}
                      </span>
                    </span>
                  </button>
                  <Trail item={item} />
                  <span className="relative z-10 flex items-center gap-2">
                    {isManager && (
                      <Menu trigger={<Button variant="ghost" size="icon-sm" aria-label={`Actions pour ${item.name}`} className="max-sm:hidden"><MoreHorizontal className="size-4" /></Button>}>
                        <MenuItem onClick={() => void copy(item)}><Icon name="copy" size={18} />Dupliquer</MenuItem>
                        <MenuSeparator />
                        <MenuItem danger onClick={() => setDeleting(item)}><Icon name="trash" size={18} />Supprimer</MenuItem>
                      </Menu>
                    )}
                    <Switch ariaLabel={`${item.is_active ? 'Arrêter' : 'Mettre en marche'} ${item.name}`} checked={item.is_active} disabled={!isManager} onCheckedChange={(on) => void toggle(item, on)} />
                  </span>
                </div>
              )
            })}
            {!shown.length && <p className="py-12 text-center text-[14px] text-muted-foreground">Rien sous ce nom.</p>}
          </Card>
        </>
      )}
      <NewAutomation organizationId={organizationId} open={creating} onOpenChange={setCreating} />
      <Confirm open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)} title={`Supprimer « ${deleting?.name} » ?`} description="Les clients en attente dans ce parcours ne recevront plus la suite." action="Supprimer" onConfirm={() => void remove()} />
    </Page>
  )
}
