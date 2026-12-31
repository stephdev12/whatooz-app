'use client'

import { Copy } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { Markup } from '@/components/assistant/markup'
import { SECTIONS } from '@/components/shell/nav'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Card, Empty, List, Page, Row, SkeletonList } from '@/components/ui/page'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { formatDateTime, formatWhen } from '@/lib/format'
import { notify } from '@/lib/notify'
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'

interface Report {
  id: string
  user_id: string | null
  for_team: boolean
  source: string
  title: string
  body: string
  created_at: string
}
const ASK = 'Chaque lundi à 8 h, regarde mon activité Whatooz de la semaine et envoie-moi un rapport : messages, ventes, et ce que je devrais faire.'

function Reports() {
  const { activeOrganization } = useOrganization()
  const { user } = useAuth()
  const { isAdmin } = usePermissions()
  const router = useRouter()
  const wanted = useSearchParams().get('r')
  const id = activeOrganization?.id
  const [reports, setReports] = useState<Report[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    if (!id) return
    let live = true
    void createClient()
      .from('reports')
      .select('id, user_id, for_team, source, title, body, created_at')
      .eq('organization_id', id)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (!live) return
        setFailed(Boolean(error))
        setReports(data ?? [])
      })
    return () => {
      live = false
    }
    // A notification may open a report that was not there yet
  }, [id, wanted])

  const shown = reports?.find((r) => r.id === wanted)
  const close = () => router.replace('/dashboard/assistant/reports', { scroll: false })
  const remove = async () => {
    const { data, error } = await createClient().from('reports').delete().eq('id', shown!.id).select('id')
    if (error || !data.length) return notify.failed('Rapport non supprimé. Réessayez.')
    setReports((all) => all!.filter((r) => r.id !== shown!.id))
    setRemoving(false)
    close()
  }

  return (
    <Page title={SECTIONS.assistant.label} tabs={[...SECTIONS.assistant.tabs]} tab="reports">
      {!reports ? (
        <SkeletonList rows={4} />
      ) : !reports.length ? (
        <Card>
          <Empty
            icon={failed ? 'warning' : 'assistant'}
            tone={failed ? 'amber' : 'violet'}
            title={failed ? 'Rapports indisponibles' : 'Votre IA vous écrit ici'}
            action={
              !failed && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => void navigator.clipboard.writeText(ASK).then(() => notify.done('Copié', 'Collez-le dans votre IA.'))}><Copy className="size-4" /> Copier la demande</Button>
                  <Link href="/dashboard/assistant/connections" className={buttonClass('secondary')}>Connecter mon IA</Link>
                </div>
              )
            }
          >
            {failed ? 'Revenez dans un instant.' : `Demandez-lui par exemple : « ${ASK} »`}
          </Empty>
        </Card>
      ) : (
        <List>
          {reports.map((r) => (
            <Row key={r.id} icon="assistant" tone="violet" title={r.title} detail={`${r.source}${r.for_team ? ', pour l’équipe' : ''}`} value={formatWhen(r.created_at)} onClick={() => router.push(`/dashboard/assistant/reports?r=${r.id}`, { scroll: false })} />
          ))}
        </List>
      )}

      <Dialog
        open={Boolean(shown) && !removing}
        onOpenChange={(open) => !open && !removing && close()}
        title={shown?.title}
        description={shown && `${shown.source}, ${formatDateTime(shown.created_at)}`}
        className="sm:max-w-xl"
        footer={shown && (shown.user_id === user?.id || (shown.for_team && isAdmin)) && <Button variant="ghost" onClick={() => setRemoving(true)}>Supprimer</Button>}
      >
        {shown && <Markup text={shown.body} />}
      </Dialog>
      <Confirm open={removing} onOpenChange={setRemoving} title="Supprimer ce rapport ?" action="Supprimer" onConfirm={() => void remove()} />
    </Page>
  )
}

export default function ReportsPage() {
  return (
    <Suspense>
      <Reports />
    </Suspense>
  )
}
