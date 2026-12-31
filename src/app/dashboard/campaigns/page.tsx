'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Plus } from 'lucide-react'
import { CampaignDetail } from '@/components/campaigns/detail'
import { audienceText, scheduleText, share, whenText, type Campaign, type TagOption } from '@/components/campaigns/shared'
import { SECTIONS } from '@/components/shell/nav'
import { Button, buttonClass } from '@/components/ui/button'
import { Icon, type IconName, type Tone } from '@/components/ui/icon'
import { Chip, Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatNumber, plural } from '@/lib/format'
import { createClient } from '@/lib/supabase/client'
import { componentsOf } from '@/lib/templates/compiler'

const LOOK: Record<Campaign['status'], { icon: IconName; tone: Tone }> = {
  sending: { icon: 'send', tone: 'orange' },
  scheduled: { icon: 'calendar', tone: 'amber' },
  paused: { icon: 'pause', tone: 'gray' },
  draft: { icon: 'edit', tone: 'gray' },
  completed: { icon: 'broadcast', tone: 'rose' },
  failed: { icon: 'warning', tone: 'rose' },
}
const GROUPS: { title: string; has: Campaign['status'][] }[] = [
  { title: 'En cours', has: ['sending'] },
  { title: 'À venir', has: ['scheduled'] },
  { title: 'Brouillons', has: ['draft', 'paused'] },
  { title: 'Envoyées', has: ['completed', 'failed'] },
]

export default function CampaignsPage() {
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [items, setItems] = useState<Campaign[] | null>(null)
  const [tags, setTags] = useState<TagOption[]>([])
  const [templates, setTemplates] = useState<any[]>([])
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!organizationId) return
    setFailed(false)
    try {
      setItems(await api(`/api/whatsapp/campaigns?organizationId=${organizationId}`, organizationId))
    } catch {
      setFailed(true)
    }
  }, [organizationId])
  useEffect(() => {
    void load()
    if (!organizationId) return
    const db = createClient()
    void db.from('tags').select('id, name, color').eq('organization_id', organizationId).then(({ data }) => setTags((data as TagOption[]) ?? []))
    void db.from('whatsapp_templates').select('name, language, status, compiled_payload, definition_json').eq('organization_id', organizationId).then(({ data }) => setTemplates(data ?? []))
  }, [load, organizationId])
  // Sending goes on by itself: the list follows
  const running = items?.some((c) => c.status === 'sending')
  useEffect(() => {
    if (!running || open) return
    const timer = setInterval(() => !document.hidden && void load(), 4000)
    return () => clearInterval(timer)
  }, [load, open, running])
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('voir')
    if (!id) return
    setOpen(id)
    history.replaceState(null, '', location.pathname)
  }, [])

  const update = useCallback((campaign: Campaign | null, id: string) => setItems((list) => list && (campaign ? (list.some((c) => c.id === id) ? list.map((c) => (c.id === id ? campaign : c)) : [campaign, ...list]) : list.filter((c) => c.id !== id))), [])
  const componentsFor = useCallback((name?: string, language?: string) => {
    const t = templates.find((x) => x.name === name && x.language === language) ?? templates.find((x) => x.name === name)
    return t && componentsOf(t)
  }, [templates])

  const q = query.trim().toLowerCase()
  const shown = items?.filter((c) => c.name.toLowerCase().includes(q))
  const line = (c: Campaign) => {
    const to = audienceText(c, tags)
    const weekly = c.message_payload?.scheduling
    if (c.status === 'scheduled') return `${weekly ? scheduleText(weekly) : c.next_at ? whenText(c.next_at) : 'Programmée'} · ${to}`
    if (c.status === 'completed' || c.status === 'failed') return `${whenText(c.run_started_at ?? c.updated_at)} · ${c.stats?.sent ? plural(c.stats.sent, 'envoyé') : to}`
    return to
  }

  return (
    <Page
      title={SECTIONS.campaigns.label}
      tabs={[...SECTIONS.campaigns.tabs]}
      tab="campaigns"
      actions={isManager && Boolean(items?.length) && <Link href="/dashboard/campaigns/new" className={buttonClass('default')}><Plus className="size-4" />Nouvelle</Link>}
    >
      {failed ? (
        <Empty icon="warning" title="Diffusions indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !shown ? (
        <SkeletonList rows={5} />
      ) : !items!.length ? (
        <Empty icon="broadcast" tone="rose" title="Un message, tous vos clients" action={isManager && <Link href="/dashboard/campaigns/new" className={buttonClass('default')}>Créer une diffusion</Link>}>
          Annoncez une promotion ou une nouveauté, tout de suite ou à l’heure de votre choix. Vous verrez qui l’a reçue et lue.
        </Empty>
      ) : (
        <>
          {items!.length > 8 && <SearchField value={query} onChange={setQuery} className="mb-5 max-w-sm" />}
          <div className="stagger">
            {GROUPS.map(({ title, has }) => {
              const group = shown.filter((c) => has.includes(c.status))
              if (has.includes('scheduled')) group.sort((a, b) => (a.next_at ?? '~').localeCompare(b.next_at ?? '~'))
              return (
                group.length > 0 && (
                  <List key={title} title={title}>
                    {group.map((c) => (
                      <button key={c.id} type="button" onClick={() => setOpen(c.id)} className="flex min-h-[72px] w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/70">
                        {c.status === 'sending' ? <Loader2 className="size-[30px] shrink-0 animate-spin p-1 text-primary" /> : <Icon name={LOOK[c.status].icon} tone={LOOK[c.status].tone} size={30} />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium">{c.name}</span>
                          <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{line(c)}</span>
                        </span>
                        {c.status === 'failed' ? <Chip tone="red">Échec</Chip>
                          : c.status === 'sending' ? <span className="text-[13.5px] tabular-nums text-muted-foreground">{c.stats?.total ? `${formatNumber((c.stats.sent ?? 0) + (c.stats.failed ?? 0))} / ${formatNumber(c.stats.total)}` : ''}</span>
                          : c.status === 'completed' && c.stats?.sent ? (
                            <span className="shrink-0 text-right"><span className="block text-[15px] font-semibold tabular-nums">{share(c.stats.read, c.stats.sent)} %</span><span className="block text-[12px] text-muted-foreground">lus</span></span>
                          ) : null}
                      </button>
                    ))}
                  </List>
                )
              )
            })}
            {!shown.length && <p className="py-12 text-center text-[14px] text-muted-foreground">Rien ne correspond.</p>}
          </div>
        </>
      )}
      {activeOrganization && <CampaignDetail campaign={items?.find((c) => c.id === open) ?? null} organization={activeOrganization} tags={tags} componentsFor={componentsFor} canEdit={isManager} onClose={() => setOpen(null)} onChange={update} />}
    </Page>
  )
}
