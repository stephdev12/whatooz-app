'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal, Plus } from 'lucide-react'
import { bodyOf, templateTitle } from '@/components/inbox/template-picker'
import { SECTIONS } from '@/components/shell/nav'
import { NewTemplate, TemplateStarts } from '@/components/templates/create'
import { StateChip } from '@/components/templates/state'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem } from '@/components/ui/menu'
import { Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { componentsOf } from '@/lib/templates/compiler'
import type { TemplateRow } from '@/lib/templates/types'

export default function TemplatesPage() {
  const router = useRouter()
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [items, setItems] = useState<TemplateRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    if (!organizationId) return
    setFailed(false)
    try {
      const list: TemplateRow[] = await api('/api/templates', organizationId)
      setItems(list)
      return list
    } catch {
      setFailed(true)
    }
  }, [organizationId])
  const sync = useCallback(
    async (loud: boolean) => {
      try {
        const { count } = await api('/api/templates/sync', organizationId, { body: { organization_id: organizationId } })
        await load()
        if (loud) notify.done('Liste à jour', count ? `${plural(count, 'modèle')} chez Meta.` : 'Aucun modèle chez Meta pour l’instant.')
      } catch (e: any) {
        if (loud) notify.failed(e.message)
      }
    },
    [load, organizationId]
  )
  useEffect(() => {
    void load().then((list) => {
      // Something is being reviewed: ask Meta quietly
      if (isManager && list?.some((t) => t.status === 'PENDING')) void sync(false)
    })
  }, [isManager, load, sync])
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('nouveau')) return
    setCreating(true)
    history.replaceState(null, '', location.pathname)
  }, [])

  const q = query.trim().toLowerCase()
  const shown = items?.filter((t) => `${templateTitle(t)} ${bodyOf(componentsOf(t))}`.toLowerCase().includes(q))

  return (
    <Page
      title={SECTIONS.campaigns.label}
      tabs={[...SECTIONS.campaigns.tabs]}
      tab="templates"
      actions={
        isManager && (
          <>
            <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus"><MoreHorizontal className="size-5" /></Button>}>
              <MenuItem onClick={() => void sync(true)}><Icon name="refresh" size={18} />Actualiser depuis Meta</MenuItem>
            </Menu>
            {Boolean(items?.length) && <Button onClick={() => setCreating(true)}><Plus className="size-4" />Nouveau</Button>}
          </>
        )
      }
    >
      {failed ? (
        <Empty icon="warning" title="Modèles indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !shown ? (
        <SkeletonList rows={4} />
      ) : !items!.length ? (
        <>
          <Empty icon="template" tone="violet" title="Un modèle pour écrire en premier" className="py-10">
            Après 24 heures sans message du client, WhatsApp n’accepte que des modèles approuvés par Meta. Choisissez un départ.
          </Empty>
          {isManager && <TemplateStarts organizationId={organizationId} />}
        </>
      ) : (
        <>
          {items!.length > 7 && <SearchField value={query} onChange={setQuery} className="mb-4 max-w-sm" />}
          <List className="stagger">
            {shown.map((t) => (
              <button key={t.id} type="button" onClick={() => router.push(`/dashboard/templates/${t.id}`)} className="flex min-h-[72px] w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/70">
                <Icon name="template" tone={t.status === 'DRAFT' ? 'gray' : t.category === 'UTILITY' ? 'teal' : 'violet'} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{templateTitle(t)}</span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{bodyOf(componentsOf(t)).replace(/\s+/g, ' ').replace(/\{\{\s*[\w-]+\s*\}\}/g, '…') || 'Vide'}</span>
                </span>
                <StateChip template={t} />
              </button>
            ))}
            {!shown.length && <p className="py-12 text-center text-[14px] text-muted-foreground">Rien ne correspond.</p>}
          </List>
        </>
      )}
      <NewTemplate organizationId={organizationId} open={creating} onOpenChange={setCreating} />
    </Page>
  )
}
