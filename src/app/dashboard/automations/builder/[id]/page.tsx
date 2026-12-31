'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Builder, type Automation } from '@/components/automations/builder/builder'
import type { FormOption } from '@/components/automations/builder/context'
import { Button, buttonClass } from '@/components/ui/button'
import { Empty, Skeleton } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formFields } from '@/lib/whatsapp/flows/fields'
import Link from 'next/link'

export default function AutomationPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { activeOrganization } = useOrganization()
  const { isManager } = usePermissions()
  const organizationId = activeOrganization?.id
  const [state, setState] = useState<{ automation: Automation; forms: FormOption[] } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!organizationId) return
    setFailed(null)
    try {
      const [{ automation }, flows] = await Promise.all([
        api(`/api/whatsapp/automations?id=${id}`, organizationId),
        api('/api/whatsapp/flows', organizationId).catch(() => ({ flows: [] })),
      ])
      setState({ automation, forms: flows.flows.map((f: any) => ({ id: f.id, name: f.name, published: f.status === 'PUBLISHED', fields: formFields(f.flow_json) })) })
    } catch (e: any) {
      setFailed(e.message)
    }
  }, [id, organizationId])
  useEffect(() => {
    // Old address of a blank automation
    if (id === 'new') router.replace('/dashboard/automations?nouvelle=1')
    else void load()
  }, [id, load, router])

  if (failed)
    return (
      <Empty icon="warning" title={failed} className="h-full justify-center" action={<div className="flex gap-2"><Link href="/dashboard/automations" className={buttonClass('secondary')}>Retour</Link><Button onClick={load}>Réessayer</Button></div>} />
    )
  if (!state || !organizationId)
    return (
      <div className="flex h-full flex-col" aria-label="Chargement">
        <div className="flex h-16 items-center px-5"><Skeleton className="h-5 w-48 rounded-full" /></div>
        <div className="flex flex-1 items-center justify-center gap-24">{[0, 1, 2].map((i) => <Skeleton key={i} className="size-16 rounded-[20px]" />)}</div>
      </div>
    )
  return <Builder key={state.automation.id} automation={state.automation} organizationId={organizationId} canEdit={isManager} forms={state.forms} />
}
