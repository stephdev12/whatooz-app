'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { TemplateEditor } from '@/components/templates/editor'
import { Button, buttonClass } from '@/components/ui/button'
import { Empty, Skeleton } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import type { TemplateRow } from '@/lib/templates/types'

export default function TemplatePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [template, setTemplate] = useState<TemplateRow | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!organizationId) return
    // Old address of the creation page
    if (id === 'create') return router.replace('/dashboard/templates?nouveau=1')
    setFailed(null)
    api(`/api/templates/${id}`, organizationId).then(setTemplate, (e) => setFailed(e.message))
  }, [id, organizationId, router])
  useEffect(load, [load])

  if (failed)
    return <Empty icon="warning" title={failed} className="h-full justify-center" action={<div className="flex gap-2"><Link href="/dashboard/templates" className={buttonClass('secondary')}>Retour</Link><Button onClick={load}>Réessayer</Button></div>} />
  if (!template || !organizationId)
    return (
      <div className="mx-auto w-full max-w-[560px] px-4 pt-5" aria-label="Chargement">
        <Skeleton className="mb-12 h-5 w-40 rounded-full" />
        <Skeleton className="mx-auto h-56 w-[340px] max-w-full rounded-[22px]" />
        <Skeleton className="mt-10 h-28 rounded-2xl" />
      </div>
    )
  return <TemplateEditor key={template.id} template={template} organizationId={organizationId} canEdit={isManager} />
}
