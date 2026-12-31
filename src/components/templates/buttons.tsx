'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, X } from 'lucide-react'
import { Icon, type IconName } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Menu, MenuItem } from '@/components/ui/menu'
import { Select } from '@/components/ui/select'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import type { TemplateButton } from '@/lib/templates/types'
import { cn } from '@/lib/utils'
import { openingOf } from '@/lib/whatsapp/flows/code'

type Type = TemplateButton['type']
const KINDS: { type: Type; label: string; icon: IconName; make: () => TemplateButton }[] = [
  { type: 'QUICK_REPLY', label: 'Réponse rapide', icon: 'reply', make: () => ({ type: 'QUICK_REPLY', text: '' }) },
  { type: 'URL', label: 'Lien', icon: 'link', make: () => ({ type: 'URL', text: '', url: '' }) },
  { type: 'PHONE_NUMBER', label: 'Appel', icon: 'phone', make: () => ({ type: 'PHONE_NUMBER', text: 'Nous appeler', phoneNumber: '' }) },
  { type: 'FLOW', label: 'Formulaire', icon: 'form', make: () => ({ type: 'FLOW', text: 'Répondre', flow: {} }) },
  { type: 'COPY_CODE', label: 'Code promo', icon: 'copy', make: () => ({ type: 'COPY_CODE', example: '' }) },
]
const LIMIT: Partial<Record<Type, number>> = { URL: 2, PHONE_NUMBER: 1, FLOW: 1, COPY_CODE: 1 }

/** Buttons under the message, written where they are read. */
export function TemplateButtons({ buttons, onChange, types, limit = 10, longest = 40, canEdit, active, onActivate, invalid }: {
  buttons: TemplateButton[]
  onChange: (buttons: TemplateButton[]) => void
  types?: Type[]
  limit?: number
  /** Letters Meta accepts on each */
  longest?: number
  canEdit: boolean
  /** Position of the one being edited */
  active: number | null
  onActivate: (i: number | null) => void
  invalid?: number | null
}) {
  const set = (i: number, next: Partial<TemplateButton>) => onChange(buttons.map((b, j) => (j === i ? ({ ...b, ...next } as TemplateButton) : b)))
  const room = KINDS.filter((k) => (!types || types.includes(k.type)) && buttons.filter((b) => b.type === k.type).length < (LIMIT[k.type] ?? limit))
  return (
    <div>
      {buttons.map((b, i) => (
        <div key={i} className={cn('border-t border-foreground/8', invalid === i && 'shadow-[inset_0_0_0_2px_var(--destructive)]')}>
          <div className="group/b relative flex h-11 items-center justify-center gap-1.5 px-9 text-[var(--tone-blue)]">
            {b.type === 'URL' ? <ExternalLink className="size-3.5 shrink-0" /> : <Icon name={KINDS.find((k) => k.type === b.type)?.icon ?? 'reply'} size={16} />}
            {b.type === 'COPY_CODE' ? (
              <button type="button" onClick={() => onActivate(i)} className="text-[14.5px] font-medium">Copier le code</button>
            ) : (
              <input
                value={b.text}
                readOnly={!canEdit}
                maxLength={longest}
                aria-label={`Texte du bouton ${i + 1}`}
                placeholder="Texte du bouton"
                onFocus={() => onActivate(i)}
                onChange={(e) => set(i, { text: e.target.value })}
                className="h-full min-w-0 bg-transparent text-[14.5px] font-medium outline-none [field-sizing:content] placeholder:text-current placeholder:opacity-50"
              />
            )}
            {canEdit && (
              <button type="button" aria-label={`Retirer le bouton ${i + 1}`} onClick={() => { onChange(buttons.filter((_, j) => j !== i)); onActivate(null) }} className={cn('press absolute right-1.5 flex size-8 items-center justify-center rounded-full text-muted-foreground transition-opacity hover:bg-foreground/6', active === i ? 'opacity-100' : 'opacity-0 group-hover/b:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-60')}>
                <X className="size-3.5" />
              </button>
            )}
          </div>
          {active === i && canEdit && b.type !== 'QUICK_REPLY' && (
            <div className="animate-in-up px-2.5 pb-2.5">
              {b.type === 'URL' && <Input autoFocus={!b.url && Boolean(b.text)} type="url" inputMode="url" aria-label="Adresse du lien" placeholder="https://votresite.com" value={b.url} onChange={(e) => set(i, { url: e.target.value.trim() })} onBlur={() => b.url && !/^https?:\/\//i.test(b.url) && set(i, { url: `https://${b.url}` })} />}
              {b.type === 'PHONE_NUMBER' && <Input type="tel" aria-label="Numéro à appeler" placeholder="+237 6 90 00 00 00" value={b.phoneNumber} onChange={(e) => set(i, { phoneNumber: e.target.value })} />}
              {b.type === 'COPY_CODE' && <Input aria-label="Exemple de code" placeholder="Un exemple : NOEL20" maxLength={15} value={b.example} onChange={(e) => set(i, { example: e.target.value.toUpperCase() })} />}
              {b.type === 'FLOW' && <FormPick value={b.flow?.flowId} onChange={(flow) => set(i, { flow })} />}
            </div>
          )}
        </div>
      ))}
      {canEdit && buttons.length < limit && room.length > 0 && (
        <Menu
          trigger={
            <button type="button" className="flex h-11 w-full items-center justify-center gap-1.5 border-t border-dashed border-foreground/12 text-[13.5px] font-medium text-muted-foreground transition-colors hover:text-foreground">
              <Icon name="add" size={18} />
              Ajouter un bouton
            </button>
          }
        >
          {room.map((k) => (
            <MenuItem key={k.type} onClick={() => { onChange([...buttons, k.make()]); onActivate(buttons.length) }}>
              <Icon name={k.icon} size={19} />
              {k.label}
            </MenuItem>
          ))}
        </Menu>
      )}
    </div>
  )
}

function FormPick({ value, onChange }: { value?: string; onChange: (flow: { flowId: string; screen?: string; exchange?: boolean }) => void }) {
  const { activeOrganization } = useOrganization()
  const [forms, setForms] = useState<{ flowId: string; screen?: string; exchange?: boolean; name: string }[] | null>(null)
  useEffect(() => {
    api('/api/whatsapp/flows', activeOrganization?.id).then(
      ({ flows }) => setForms(flows.filter((f: any) => f.status === 'PUBLISHED' && f.meta_flow_id).map((f: any) => ({ flowId: f.meta_flow_id, name: f.name, ...openingOf(f.flow_json) }))),
      () => setForms([])
    )
  }, [activeOrganization?.id])
  if (forms && !forms.length) return <p className="px-1 text-[13px] text-muted-foreground">Publiez d’abord un <Link href="/dashboard/flows" className="text-foreground underline underline-offset-2">formulaire</Link>.</p>
  return (
    <Select aria-label="Formulaire" value={value ?? ''} disabled={!forms} onValueChange={(id) => { const f = forms?.find((x) => x.flowId === id); if (f) onChange({ flowId: f.flowId, screen: f.screen, ...(f.exchange && { exchange: true }) }) }}>
      <option value="" disabled>{forms ? 'Choisir un formulaire' : 'Chargement…'}</option>
      {forms?.map((f) => <option key={f.flowId} value={f.flowId}>{f.name}</option>)}
    </Select>
  )
}
