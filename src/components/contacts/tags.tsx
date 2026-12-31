'use client'

import { useState } from 'react'
import { TAG_COLORS } from '@/components/inbox/contact-panel'
import { Button } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu } from '@/components/ui/menu'
import { notify } from '@/lib/notify'
import { createClient } from '@/lib/supabase/client'
import type { Tag } from '@/components/inbox/types'

/** Rename, recolour or remove the labels. */
export function ManageTags({ organizationId, tags, open, onOpenChange, onChanged }: { organizationId: string; tags: Tag[]; open: boolean; onOpenChange: (open: boolean) => void; onChanged: () => void }) {
  const [removing, setRemoving] = useState<Tag | null>(null)
  const [name, setName] = useState('')
  const db = createClient()
  const done = ({ error }: { error: unknown }) => {
    if (error) notify.failed('Étiquette non enregistrée')
    onChanged()
  }
  const add = async () => {
    const label = name.trim()
    if (!label || tags.some((t) => t.name.toLowerCase() === label.toLowerCase())) return
    setName('')
    done(await db.from('tags').insert({ organization_id: organizationId, name: label, color: TAG_COLORS[tags.length % TAG_COLORS.length] }))
  }
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange} title="Étiquettes" description="Pour regrouper vos clients et leur écrire ensemble.">
        <ul className="-mx-2">
          {tags.map((t) => (
            <li key={t.id} className="group flex h-12 items-center gap-1 rounded-xl px-1 hover:bg-muted">
              <Menu align="start" trigger={<button type="button" aria-label={`Couleur de ${t.name}`} className="press flex size-9 shrink-0 items-center justify-center rounded-full"><span className="size-4 rounded-full" style={{ background: t.color }} /></button>} className="!min-w-0">
                <div className="grid grid-cols-4 gap-1 p-1">
                  {TAG_COLORS.map((color) => <button key={color} type="button" aria-label={color} onClick={() => void db.from('tags').update({ color }).eq('id', t.id).then(done)} className="press flex size-9 items-center justify-center rounded-full hover:bg-muted"><span className="size-5 rounded-full" style={{ background: color }} /></button>)}
                </div>
              </Menu>
              <input defaultValue={t.name} maxLength={40} aria-label={`Nom de ${t.name}`} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={(e) => { const next = e.target.value.trim(); if (!next) e.target.value = t.name; else if (next !== t.name) void db.from('tags').update({ name: next }).eq('id', t.id).then(done) }} className="h-9 min-w-0 flex-1 rounded-lg bg-transparent px-1.5 text-[14.5px] outline-none focus:bg-card focus:ring-2 focus:ring-ring" />
              <Button variant="ghost" size="icon-sm" aria-label={`Supprimer ${t.name}`} onClick={() => setRemoving(t)} className="text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"><Icon name="trash" size={17} /></Button>
            </li>
          ))}
        </ul>
        <form onSubmit={(e) => { e.preventDefault(); void add() }} className="mt-2 flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Nouvelle étiquette" placeholder="Nouvelle étiquette" className="h-11 min-w-0 flex-1 rounded-full bg-input px-4 text-[14px] outline-none focus:ring-2 focus:ring-ring" />
          {name.trim() && <Button type="submit" className="animate-pop">Ajouter</Button>}
        </form>
      </Dialog>
      <Confirm open={Boolean(removing)} onOpenChange={() => setRemoving(null)} title={`Supprimer « ${removing?.name} » ?`} description="Elle est retirée de tous vos clients, qui restent dans vos contacts." action="Supprimer" onConfirm={() => { const t = removing!; setRemoving(null); void db.from('tags').delete().eq('id', t.id).then(done) }} />
    </>
  )
}
