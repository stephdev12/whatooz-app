'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileField } from '@/components/ui/file-field'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Empty, Skeleton } from '@/components/ui/page'
import { useOrganization } from '@/hooks/use-organization'
import { createClient } from '@/lib/supabase/client'
import { componentsOf } from '@/lib/templates/compiler'
import { defaultFilling, missingFields, templateFields, valueOf, type Filling } from '@/lib/templates/fill'

export interface ReadyTemplate {
  id: string
  name: string
  title?: string
  language: string
  category: string
  components: any[]
}

/** Name to show: as typed, or read from Meta's name. */
export const templateTitle = (t: string | { name: string; title?: string; definition_json?: { title?: string } | null }): string => {
  const typed = typeof t === 'string' ? '' : t.title || t.definition_json?.title
  if (typed) return typed
  const name = typeof t === 'string' ? t : t.name
  const words = name.replace(/_/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
export const bodyOf = (components: any[]) => components.find((c) => c.type?.toUpperCase() === 'BODY')?.text ?? ''

/** Templates Meta has approved, ready to send. */
export function useApprovedTemplates(organizationId: string, active = true) {
  const [templates, setTemplates] = useState<ReadyTemplate[] | null>(null)
  useEffect(() => {
    if (!active) return
    void createClient()
      .from('whatsapp_templates')
      .select('id, name, language, category, compiled_payload, definition_json')
      .eq('organization_id', organizationId)
      .eq('status', 'APPROVED')
      .order('updated_at', { ascending: false })
      .then(({ data }) =>
        setTemplates(
          (data ?? []).map((t: any) => ({ id: t.id, name: t.name, title: t.definition_json?.title, language: t.language, category: t.category, components: componentsOf(t) }))
        )
      )
  }, [organizationId, active])
  return templates
}

/** Choose a template, fill in its blanks, send. */
export function TemplatePicker({ organizationId, contactName, sending, onSend }: { organizationId: string; contactName?: string | null; sending?: boolean; onSend: (t: ReadyTemplate, filling: Filling, preview: string) => void }) {
  const templates = useApprovedTemplates(organizationId)
  const [picked, setPicked] = useState<ReadyTemplate | null>(null)

  if (!templates) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
  if (!templates.length)
    return (
      <Empty icon="template" tone="violet" title="Aucun modèle approuvé" className="py-8">
        Créez un modèle dans Diffusions. Meta l’approuve en général en quelques minutes.
      </Empty>
    )

  if (!picked)
    return (
      <ul className="-mx-2 space-y-0.5">
        {templates.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => setPicked(t)}
              className="w-full rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-muted active:bg-secondary"
            >
              <span className="block text-[14.5px] font-medium">{templateTitle(t)}</span>
              <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground">{bodyOf(t.components)}</span>
            </button>
          </li>
        ))}
      </ul>
    )

  return (
    <FillTemplate template={picked} contactName={contactName} sending={sending} onSend={onSend}>
      <button type="button" onClick={() => setPicked(null)} className="press -ml-1 mb-3 flex items-center gap-1 text-[13.5px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> {templateTitle(picked)}
      </button>
    </FillTemplate>
  )
}

/** The message with its blanks to fill in, for one person. */
export function FillTemplate({ template, contactName, sending, ready = true, onSend, children }: { template: ReadyTemplate; contactName?: string | null; sending?: boolean; ready?: boolean; onSend: (t: ReadyTemplate, filling: Filling, preview: string) => void; children?: React.ReactNode }) {
  const { activeOrganization } = useOrganization()
  // The person is known: their name is written in, and can still be changed
  const [filling, setFilling] = useState<Filling>(() =>
    Object.fromEntries(
      Object.entries(defaultFilling(template.components)).flatMap(([key, f]) => {
        const said = valueOf(f, { name: contactName }, activeOrganization?.name ?? '')
        return said ? [[key, { source: 'custom', customText: said }]] : []
      })
    )
  )
  const fields = templateFields(template.components)
  const missing = missingFields(template.components, filling)
  const text = bodyOf(template.components).replace(/\{\{\s*[\w-]+\s*\}\}/g, ((i) => () => filling[`body_${++i}`]?.customText || '…')(0))
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSend(template, filling, text)
      }}
      className="animate-in-up"
    >
      {children}
      <p className="mb-5 whitespace-pre-wrap rounded-[20px] rounded-br-[7px] bg-bubble-out px-4 py-2.5 text-[14.5px] leading-relaxed">{text}</p>
      <div className="space-y-4">
        {fields.map((f, i) => {
          const set = (customText: string) => setFilling((now) => ({ ...now, [f.key]: { source: 'custom', customText } }))
          if (f.kind === 'products') return <p key={f.key} className="text-[13.5px] text-muted-foreground">Choisissez d’abord ses produits dans Diffusions, Modèles.</p>
          return f.kind === 'image' || f.kind === 'video' || f.kind === 'document' ? (
            <div key={f.key} className="space-y-1.5">
              <p className="text-[13px] font-medium">{f.label}</p>
              <FileField kind={f.kind} value={filling[f.key]?.customText || (f.example?.startsWith('http') ? f.example : '')} onChange={set} />
            </div>
          ) : (
            <Field key={f.key} label={f.label}>
              <Input autoFocus={i === 0} placeholder={f.example} value={filling[f.key]?.customText ?? ''} onChange={(e) => set(e.target.value)} />
            </Field>
          )
        })}
      </div>
      <Button type="submit" size="lg" className="mt-6 w-full" disabled={missing.length > 0 || !ready} loading={sending}>
        Envoyer
      </Button>
    </form>
  )
}
