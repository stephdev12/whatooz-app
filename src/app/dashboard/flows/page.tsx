'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal, Plus } from 'lucide-react'
import { FormStarts, NewForm } from '@/components/forms/create'
import { SECTIONS } from '@/components/shell/nav'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Chip, Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { formFields } from '@/lib/whatsapp/flows/fields'

interface Item {
  id: string
  name: string
  status: string
  categories: string[]
  flow_json: any
  responses_count: number
}
export const statusChip = (f: { status: string; flow_json: any }) =>
  f.status === 'PUBLISHED' ? (f.flow_json?._ui_meta?.pending ? <Chip tone="amber">À publier</Chip> : <Chip tone="green">En ligne</Chip>) : f.status === 'DRAFT' ? <Chip>Brouillon</Chip> : <Chip tone="red">Bloqué par Meta</Chip>

export default function FormsPage() {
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
    api('/api/whatsapp/flows', organizationId).then((d) => setItems(d.flows), () => setFailed(true))
  }, [organizationId])
  useEffect(load, [load])

  const copy = async (item: Item) => {
    const { _ui_meta: meta, ...flowJson } = item.flow_json ?? {}
    try {
      const { flow } = await api('/api/whatsapp/flows', organizationId, { body: { name: `${item.name} (copie)`, categories: item.categories, bodyText: meta?.body_text, flowCta: meta?.flow_cta, flowJson, draft: true } })
      router.push(`/dashboard/flows/${flow.id}`)
    } catch (e: any) {
      notify.failed(e.message)
    }
  }
  const remove = async () => {
    const item = deleting!
    setDeleting(null)
    setItems((all) => all?.filter((x) => x.id !== item.id) ?? null)
    try {
      await api('/api/whatsapp/flows', organizationId, { method: 'DELETE', body: { flowId: item.id } })
    } catch (e: any) {
      notify.failed(e.message)
      load()
    }
  }
  const shown = items?.filter((x) => x.name.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <Page
      title={SECTIONS.automations.label}
      tabs={[...SECTIONS.automations.tabs]}
      tab="flows"
      actions={isManager && Boolean(items?.length) && <Button onClick={() => setCreating(true)}><Plus className="size-4" />Nouveau</Button>}
    >
      {failed ? (
        <Empty icon="warning" title="Formulaires indisponibles" action={<Button onClick={load}>Réessayer</Button>} />
      ) : !shown ? (
        <SkeletonList rows={4} />
      ) : !items!.length ? (
        <>
          <Empty icon="form" tone="blue" title="Posez vos questions dans WhatsApp" className="py-10">
            Vos clients répondent sans quitter la conversation. Choisissez un départ, vous pourrez tout modifier.
          </Empty>
          {isManager && <FormStarts organizationId={organizationId} />}
        </>
      ) : (
        <>
          {items!.length > 7 && <SearchField value={query} onChange={setQuery} className="mb-4 max-w-sm" />}
          <List className="stagger">
            {shown.map((item) => {
              const questions = formFields(item.flow_json).length
              return (
                <div key={item.id} className="relative flex min-h-[72px] items-center gap-4 px-4 transition-colors hover:bg-muted/70">
                  <button type="button" onClick={() => router.push(`/dashboard/flows/${item.id}`)} className="flex min-w-0 flex-1 items-center gap-4 py-3 text-left after:absolute after:inset-0">
                    <Icon name="form" tone={item.status === 'PUBLISHED' ? 'blue' : 'gray'} size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{item.name}</span>
                      <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{[questions ? plural(questions, 'question') : 'Vide', item.responses_count > 0 && plural(item.responses_count, 'réponse')].filter(Boolean).join(' · ')}</span>
                    </span>
                    {statusChip(item)}
                  </button>
                  {isManager && (
                    <span className="relative z-10">
                      <Menu trigger={<Button variant="ghost" size="icon-sm" aria-label={`Actions pour ${item.name}`}><MoreHorizontal className="size-4" /></Button>}>
                        <MenuItem onClick={() => void copy(item)}><Icon name="copy" size={18} />Dupliquer</MenuItem>
                        <MenuSeparator />
                        <MenuItem danger onClick={() => setDeleting(item)}><Icon name="trash" size={18} />Supprimer</MenuItem>
                      </Menu>
                    </span>
                  )}
                </div>
              )
            })}
            {!shown.length && <p className="py-12 text-center text-[14px] text-muted-foreground">Rien sous ce nom.</p>}
          </List>
        </>
      )}
      <NewForm organizationId={organizationId} open={creating} onOpenChange={setCreating} />
      <Confirm open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)} title={`Supprimer « ${deleting?.name} » ?`} description="Les réponses déjà reçues restent dans vos conversations. Les automatisations qui l’envoient s’arrêteront à cette étape." action="Supprimer" onConfirm={() => void remove()} />
    </Page>
  )
}
