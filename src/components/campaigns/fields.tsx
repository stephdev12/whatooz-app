'use client'

import { X } from 'lucide-react'
import { FileField } from '@/components/ui/file-field'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Menu, MenuItem } from '@/components/ui/menu'
import type { Filling, TemplateField } from '@/lib/templates/fill'

const PERSONAL = [
  { source: 'contact_first_name', label: 'Prénom du client' },
  { source: 'contact_name', label: 'Nom complet du client' },
  { source: 'contact_phone', label: 'Numéro du client' },
  { source: 'organization_name', label: 'Nom de votre entreprise' },
]

/** One blank of the message: the same words for everyone, or something about each person. */
export function FillField({ field, value, onChange, missing }: { field: TemplateField; value: Filling[string]; onChange: (value: Filling[string]) => void; missing?: boolean }) {
  const personal = PERSONAL.find((p) => p.source === value?.source)
  const media = field.kind === 'image' || field.kind === 'video' || field.kind === 'document'
  return (
    <div>
      <p className="mb-1.5 px-0.5 text-[13px] font-medium">{field.label.charAt(0).toUpperCase() + field.label.slice(1)}</p>
      {media ? (
        <FileField kind={field.kind as 'image'} value={value?.customText || field.example} onChange={(customText) => onChange({ source: 'custom', customText })} />
      ) : personal ? (
        <div className="flex h-10 items-center rounded-xl bg-input px-2 max-lg:h-11">
          <span className="flex animate-pop items-center gap-1 rounded-lg bg-accent py-1 pl-2.5 pr-1 text-[13.5px] font-medium text-accent-foreground">
            {personal.label}
            <button type="button" aria-label="Écrire autre chose" onClick={() => onChange({ source: 'custom', customText: '' })} className="press flex size-6 items-center justify-center rounded-md hover:bg-foreground/8"><X className="size-3.5" /></button>
          </span>
        </div>
      ) : (
        <div className="relative">
          <Input aria-label={field.label} aria-invalid={missing || undefined} placeholder={field.example ? `Exemple : ${field.example}` : undefined} value={value?.customText ?? ''} onChange={(e) => onChange({ source: 'custom', customText: e.target.value })} className={field.kind === 'text' ? 'pr-11' : undefined} />
          {field.kind === 'text' && (
            <Menu align="end" trigger={<button type="button" aria-label={`Personnaliser ${field.label}`} title="Personnaliser" className="press absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/6 hover:text-foreground"><Icon name="user" size={18} /></button>}>
              {PERSONAL.map((p) => <MenuItem key={p.source} onClick={() => onChange({ source: p.source })}>{p.label}</MenuItem>)}
            </Menu>
          )}
        </div>
      )}
    </div>
  )
}
