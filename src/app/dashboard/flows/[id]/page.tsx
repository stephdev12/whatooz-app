'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import type { Answer } from '@/components/forms/answers'
import { FormEditor, type Form } from '@/components/forms/editor'
import { Button, buttonClass } from '@/components/ui/button'
import { Empty, Skeleton } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'

export default function FormPage() {
  const { id } = useParams<{ id: string }>()
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [state, setState] = useState<{ flow: Form; responses: Answer[] } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!organizationId) return
    setFailed(null)
    api(`/api/whatsapp/flows?id=${id}`, organizationId).then(setState, (e) => setFailed(e.message))
  }, [id, organizationId])
  useEffect(load, [load])

  if (failed)
    return <Empty icon="warning" title={failed} className="h-full justify-center" action={<div className="flex gap-2"><Link href="/dashboard/flows" className={buttonClass('secondary')}>Retour</Link><Button onClick={load}>Réessayer</Button></div>} />
  if (!state || !organizationId)
    return (
      <div className="mx-auto w-full max-w-[560px] px-4 pt-5" aria-label="Chargement">
        <Skeleton className="mx-auto mb-10 h-5 w-40 rounded-full" />
        <Skeleton className="mx-auto h-28 w-[330px] max-w-full rounded-[20px]" />
        <Skeleton className="mt-10 h-96 rounded-3xl" />
      </div>
    )
  return <FormEditor key={state.flow.id} form={state.flow} answers={state.responses} organizationId={organizationId} canEdit={isManager} />
}
