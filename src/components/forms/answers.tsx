'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Avatar } from '@/components/ui/avatar'
import { Button, buttonClass } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Card, Empty, List, Row } from '@/components/ui/page'
import { downloadCsv } from '@/lib/csv'
import { formatDateTime, formatPhone, formatWhen, plural } from '@/lib/format'
import type { FormField } from '@/lib/whatsapp/flows/fields'

export interface Answer {
  id: string
  contact_phone: string | null
  contact_name: string | null
  response_data: Record<string, unknown> | null
  created_at: string
}

interface SentFile {
  id: string
  file_name?: string
  mime_type?: string
}
/** Photos and documents sent with an answer */
const filesIn = (v: unknown): SentFile[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && 'id' in x) : [])

const text = (v: unknown, field?: FormField): string => {
  if (v === true || v === 'true') return 'Oui'
  if (v === false || v === 'false') return 'Non'
  if (filesIn(v).length) return filesIn(v).map((f) => f.file_name || 'Fichier').join(', ')
  if (Array.isArray(v)) return v.map((x) => text(x, field)).join(', ')
  if (v === null || v === undefined || v === '') return ''
  return field?.options.find((o) => o.id === String(v))?.title ?? String(v)
}

/** What the customers answered: the trend first, then each one. */
export function Answers({ name, fields, answers, online, organizationId }: { name: string; fields: FormField[]; answers: Answer[]; online: boolean; organizationId: string }) {
  const [open, setOpen] = useState<Answer | null>(null)
  const [all, setAll] = useState(false)
  // Answers to questions removed since are kept too
  const columns = useMemo(() => {
    const known = new Set(fields.map((f) => f.name))
    const old = new Set(answers.flatMap((a) => Object.keys(a.response_data ?? {})).filter((k) => !known.has(k) && k !== 'flow_token' && !k.startsWith('_')))
    return [...fields, ...[...old].map((n): FormField => ({ name: n, label: n.replace(/_/g, ' '), type: 'TextInput', options: [] }))]
  }, [answers, fields])
  const charts = useMemo(
    () =>
      fields
        .filter((f) => f.options.length || f.type === 'OptIn')
        .map((f) => {
          const count = new Map<string, number>((f.options.length ? f.options.map((o) => o.title) : ['Oui', 'Non']).map((o) => [o, 0]))
          let people = 0
          for (const a of answers) {
            const v = a.response_data?.[f.name]
            if (v === undefined || v === null || v === '') continue
            people++
            for (const one of Array.isArray(v) ? v : [v]) count.set(text(one, f), (count.get(text(one, f)) ?? 0) + 1)
          }
          return { field: f, people, bars: [...count] }
        })
        .filter((c) => c.people),
    [answers, fields]
  )

  if (!answers.length)
    return (
      <Empty icon="inbox" title="Aucune réponse pour l’instant" action={!online ? undefined : <Link href="/dashboard/inbox" className={buttonClass('secondary')}>Envoyer dans une conversation</Link>}>
        {online ? 'Envoyez le formulaire à un client, sa réponse arrivera ici.' : 'Publiez d’abord le formulaire pour pouvoir l’envoyer.'}
      </Empty>
    )
  const shown = all ? answers : answers.slice(0, 30)
  return (
    <div className="stagger">
      <div className="mb-3 flex items-center justify-between px-1">
        <h2 className="text-[17px] font-semibold">{plural(answers.length, 'réponse')}</h2>
        <Button variant="ghost" size="sm" onClick={() => downloadCsv(name, ['Date', 'Nom', 'Téléphone', ...columns.map((c) => c.label)], answers.map((a) => [formatDateTime(a.created_at), a.contact_name, formatPhone(a.contact_phone), ...columns.map((c) => text(a.response_data?.[c.name], c))]))}>
          <Icon name="download" size={17} />
          Exporter
        </Button>
      </div>
      {charts.length > 0 && (
        <div className="mb-7 grid gap-3 sm:grid-cols-2">
          {charts.map(({ field, people, bars }) => {
            const top = Math.max(...bars.map(([, n]) => n))
            return (
              <Card key={field.name} className="p-4">
                <p className="mb-3 text-[14px] font-medium leading-snug">{field.label}</p>
                <ul className="space-y-2.5">
                  {bars.map(([label, n]) => (
                    <li key={label} title={`${plural(n, 'personne')} sur ${people}`}>
                      <span className="mb-1 flex justify-between gap-3 text-[13px]">
                        <span className="truncate text-muted-foreground">{label}</span>
                        <span className="tabular-nums">{Math.round((n / people) * 100)} %</span>
                      </span>
                      <span className="block h-1.5 overflow-hidden rounded-full bg-secondary">
                        <span className="grow-x block h-full rounded-full" style={{ width: `${(n / people) * 100}%`, background: n === top ? 'var(--brand)' : 'color-mix(in oklab, var(--foreground) 28%, transparent)' }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )
          })}
        </div>
      )}
      <List>
        {shown.map((a) => (
          <Row
            key={a.id}
            lead={<Avatar name={a.contact_name || formatPhone(a.contact_phone)} size={36} />}
            title={a.contact_name || formatPhone(a.contact_phone)}
            detail={columns.map((c) => text(a.response_data?.[c.name], c)).filter(Boolean).join(' · ')}
            value={formatWhen(a.created_at)}
            onClick={() => setOpen(a)}
            chevron={false}
          />
        ))}
      </List>
      {!all && answers.length > 30 && <Button variant="secondary" className="mx-auto flex" onClick={() => setAll(true)}>Tout voir</Button>}
      <Sheet
        open={Boolean(open)}
        onOpenChange={(o) => !o && setOpen(null)}
        title={open?.contact_name || formatPhone(open?.contact_phone)}
        description={open ? formatDateTime(open.created_at) : undefined}
        footer={open?.contact_phone ? <Link href={`/dashboard/inbox?to=${open.contact_phone}`} className={buttonClass('default')}>Lui écrire</Link> : undefined}
      >
        <dl className="space-y-4">
          {columns.map((c) => (
            <div key={c.name}>
              <dt className="text-[13px] text-muted-foreground">{c.label}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-[15px]">
                {filesIn(open?.response_data?.[c.name]).length ? <Files files={filesIn(open?.response_data?.[c.name])} organizationId={organizationId} /> : text(open?.response_data?.[c.name], c) || '…'}
              </dd>
            </div>
          ))}
        </dl>
      </Sheet>
    </div>
  )
}

function Files({ files, organizationId }: { files: SentFile[]; organizationId: string }) {
  return (
    <ul className="mt-1.5 flex flex-wrap gap-2">
      {files.map((f) => {
        const url = `/api/whatsapp/media/${f.id}?orgId=${organizationId}`
        return (
          <li key={f.id}>
            <a href={url} target="_blank" rel="noopener noreferrer" title={f.file_name} className="press block overflow-hidden rounded-2xl bg-secondary">
              {f.mime_type?.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={f.file_name ?? 'Photo envoyée'} className="size-28 object-cover" />
              ) : (
                <span className="flex h-11 max-w-64 items-center gap-2 px-3.5 text-[13.5px]">
                  <Icon name="file" size={18} />
                  <span className="truncate">{f.file_name || 'Document'}</span>
                </span>
              )}
            </a>
          </li>
        )
      })}
    </ul>
  )
}
