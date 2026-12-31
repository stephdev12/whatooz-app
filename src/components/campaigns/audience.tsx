'use client'

import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { formatPhone, plural } from '@/lib/format'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import type { TagOption } from './shared'

export interface Target {
  type: 'all' | 'tags' | 'contacts'
  tags: string[]
  contacts: string[]
}
interface Contact { id: string; name: string | null; phone: string }

export function Audience({ organizationId, tags, value, onChange }: { organizationId: string; tags: TagOption[]; value: Target; onChange: (value: Target) => void }) {
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <div className="space-y-4">
      <Segmented
        label="Destinataires"
        options={[{ value: 'all', label: 'Tout le monde' }, { value: 'tags', label: 'Par étiquette' }, { value: 'contacts', label: 'Au choix' }]}
        value={value.type}
        onChange={(type) => onChange({ ...value, type })}
      />
      {value.type === 'tags' &&
        (tags.length ? (
          <div className="flex animate-in-up flex-wrap gap-2">
            {tags.map((t) => {
              const on = value.tags.includes(t.id)
              return (
                <button key={t.id} type="button" aria-pressed={on} onClick={() => { play(on ? 'off' : 'on'); onChange({ ...value, tags: toggle(value.tags, t.id) }) }} className={cn('press flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition-colors', on ? 'bg-foreground text-background' : 'bg-input hover:bg-secondary')}>
                  <span className="size-2.5 rounded-full" style={{ background: t.color ?? 'var(--muted-foreground)' }} />
                  {t.name}
                </button>
              )
            })}
          </div>
        ) : (
          <p className="text-[14px] text-muted-foreground">Pas encore d’étiquette. Ajoutez-en depuis une conversation ou vos contacts.</p>
        ))}
      {value.type === 'contacts' && <Contacts organizationId={organizationId} picked={value.contacts} onToggle={(id) => onChange({ ...value, contacts: toggle(value.contacts, id) })} onClear={() => onChange({ ...value, contacts: [] })} />}
    </div>
  )
}

function Contacts({ organizationId, picked, onToggle, onClear }: { organizationId: string; picked: string[]; onToggle: (id: string) => void; onClear: () => void }) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Contact[] | null>(null)
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      // Characters with a meaning in the filter are left out
      const q = query.trim().replace(/[%,()\\*"]/g, '')
      const digits = q.replace(/\D/g, '')
      let request = createClient().from('contacts').select('id, name, phone').eq('organization_id', organizationId).eq('marketing_opt_out', false).order('name', { nullsFirst: false }).limit(60)
      if (q) request = request.or([`name.ilike.%${q}%`, digits && `phone.ilike.%${digits}%`].filter(Boolean).join(','))
      void request.then(({ data }) => live && setFound((data as Contact[]) ?? []))
    }, query ? 200 : 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [organizationId, query])
  return (
    <div className="animate-in-up">
      <div className="flex items-center gap-2">
        <SearchField value={query} onChange={setQuery} placeholder="Nom ou numéro" className="flex-1 bg-input shadow-none" />
        {picked.length > 0 && (
          <button type="button" onClick={onClear} className="press flex h-10 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13.5px] font-medium text-accent-foreground">
            {plural(picked.length, 'choisi')}
            <X className="size-3.5" aria-label="Tout retirer" />
          </button>
        )}
      </div>
      <div className="mt-2 max-h-[300px] overflow-y-auto overscroll-contain">
        {!found ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="my-2 h-10" />)
        ) : !found.length ? (
          <p className="py-8 text-center text-[14px] text-muted-foreground">Personne ne correspond.</p>
        ) : (
          found.map((c) => {
            const on = picked.includes(c.id)
            return (
              <button key={c.id} type="button" role="checkbox" aria-checked={on} onClick={() => onToggle(c.id)} className="flex min-h-13 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted">
                <Avatar name={c.name || c.phone} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{c.name || formatPhone(c.phone)}</span>
                  {c.name && <span className="block text-[12.5px] text-muted-foreground">{formatPhone(c.phone)}</span>}
                </span>
                <span className={cn('flex size-6 items-center justify-center rounded-full transition-colors duration-150', on ? 'bg-foreground text-background' : 'ring-[1.5px] ring-inset ring-foreground/20')}>{on && <Check className="size-3.5 animate-pop" strokeWidth={3} />}</span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
