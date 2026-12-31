'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { TEMPLATE_RECIPES, type TemplateRecipe } from '@/lib/templates/recipes'
import type { TemplateDefinition } from '@/lib/templates/types'
import { slug } from '@/lib/whatsapp/flows/build'

const BLANK: TemplateRecipe = {
  id: 'blank', title: 'Page blanche', hint: 'Votre propre message', icon: 'edit', tone: 'gray',
  make: () => ({ type: 'STANDARD', category: 'MARKETING', header: { type: 'NONE' }, body: { text: '', parameterFormat: 'POSITIONAL', variables: [] }, buttons: [] }),
}

/** Saves a new draft and opens it. */
export function useCreateTemplate(organizationId?: string) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const create = async (key: string, title: string, definition: Omit<TemplateDefinition, 'name' | 'title' | 'language'>, language = 'fr') => {
    if (busy || !organizationId) return
    setBusy(key)
    try {
      const { id } = await api('/api/templates', organizationId, { body: { ...definition, name: slug(title) || 'modele', title, language, organization_id: organizationId } })
      play('drop')
      router.push(`/dashboard/templates/${id}`)
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(null)
    }
  }
  return { busy, create }
}

export function TemplateStarts({ organizationId, className }: { organizationId?: string; className?: string }) {
  const { busy, create } = useCreateTemplate(organizationId)
  return (
    <div className={className ?? 'grid stagger gap-2.5 sm:grid-cols-2 lg:grid-cols-3'}>
      {[...TEMPLATE_RECIPES, BLANK].map((r) => (
        <button key={r.id} type="button" disabled={Boolean(busy)} onClick={() => void create(r.id, r === BLANK ? 'Nouveau modèle' : r.title, r.make())} className="press flex items-center gap-3.5 rounded-2xl bg-card p-4 text-left shadow-card hover:shadow-[0_6px_20px_-10px_rgb(0_0_0/0.2)]">
          {busy === r.id ? <Loader2 className="size-8 animate-spin p-1.5 text-muted-foreground" /> : <Icon name={r.icon} tone={r.tone} size={32} />}
          <span className="min-w-0">
            <span className="block text-[14.5px] font-medium leading-snug">{r.title}</span>
            <span className="block text-[13px] text-muted-foreground">{r.hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export function NewTemplate({ organizationId, open, onOpenChange }: { organizationId?: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Nouveau modèle"
      footer={
        <Link href="/dashboard/assistant/connections" className="mr-auto flex items-center gap-2 text-[13.5px] text-muted-foreground transition-colors hover:text-foreground">
          <Icon name="sparkle" tone="violet" size={18} />
          Ou demandez-le à votre IA
        </Link>
      }
    >
      <TemplateStarts organizationId={organizationId} className="grid gap-1 [&>button]:-mx-2 [&>button]:p-2.5 [&>button]:shadow-none [&>button]:hover:bg-muted [&>button]:hover:shadow-none" />
    </Dialog>
  )
}
