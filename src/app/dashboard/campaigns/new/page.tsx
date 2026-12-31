'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { Composer } from '@/components/campaigns/composer'
import type { TagOption } from '@/components/campaigns/shared'
import { useApprovedTemplates } from '@/components/inbox/template-picker'
import { Skeleton } from '@/components/ui/page'
import { useLoaded } from '@/hooks/use-loaded'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'

function NewCampaign() {
  const params = useSearchParams()
  const { activeOrganization } = useOrganization()
  const organizationId = activeOrganization?.id ?? ''
  const [edit, copy] = [params.get('id'), params.get('copie')]
  const from = edit ?? copy
  const templates = useApprovedTemplates(organizationId, Boolean(organizationId))
  const rest = useLoaded(
    `${organizationId}:${from ?? ''}`,
    async () => {
      if (!organizationId) return null
      const [tags, numbers, campaign] = await Promise.all([
        createClient().from('tags').select('id, name, color').eq('organization_id', organizationId).order('name'),
        api('/api/whatsapp/numbers', organizationId).catch(() => ({ numbers: [] })),
        from ? api(`/api/whatsapp/campaigns/${from}`, organizationId).catch(() => null) : null,
      ])
      return { tags: (tags.data ?? []) as TagOption[], numbers: numbers.numbers, from: campaign?.campaign }
    },
    null
  )
  if (!activeOrganization || !templates || !rest)
    return (
      <div className="mx-auto grid w-full max-w-5xl gap-8 px-6 pt-5 lg:grid-cols-[minmax(0,1fr)_320px]" aria-label="Chargement">
        <div className="space-y-3 pt-12"><Skeleton className="h-72 rounded-3xl" /><Skeleton className="h-16 rounded-3xl" /><Skeleton className="h-16 rounded-3xl" /></div>
        <Skeleton className="mt-12 hidden h-60 rounded-3xl lg:block" />
      </div>
    )
  return (
    <Composer
      key={`${organizationId}:${from ?? ''}`}
      organization={activeOrganization}
      templates={templates}
      tags={rest.tags}
      numbers={rest.numbers}
      from={rest.from}
      copy={Boolean(copy)}
      templateName={params.get('modele') ?? undefined}
      contacts={params.get('contacts')?.split(',').filter(Boolean)}
    />
  )
}

export default function NewCampaignPage() {
  return (
    <Suspense>
      <NewCampaign />
    </Suspense>
  )
}
