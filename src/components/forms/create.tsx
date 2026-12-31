'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Icon, type IconName, type Tone } from '@/components/ui/icon'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { screensFromSimple } from '@/lib/whatsapp/flows/build'
import { FlowJsonSerializer } from '@/lib/whatsapp/flows/parser'
import { FORM_RECIPES } from '@/lib/whatsapp/flows/recipes'
import { KINDS, newPage, newQuestion } from './kinds'

const BLANK = { id: 'blank', name: 'Page blanche', hint: 'Vos propres questions', icon: 'edit' as IconName, tone: 'gray' as Tone }

/** Ready-made starts. Creates the form, then opens it. */
export function FormStarts({ organizationId, className }: { organizationId?: string; className?: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const create = async (id: string) => {
    if (busy || !organizationId) return
    setBusy(id)
    const recipe = FORM_RECIPES.find((r) => r.id === id)
    const page = newPage()
    const screens = recipe ? screensFromSimple(recipe.screens) : [{ ...page, components: [newQuestion(KINDS[0]), ...page.components] }]
    try {
      const { flow } = await api('/api/whatsapp/flows', organizationId, {
        body: { name: recipe?.name ?? 'Nouveau formulaire', categories: [recipe?.category ?? 'OTHER'], bodyText: recipe?.message ?? 'Merci de répondre à ces questions.', flowCta: recipe?.button ?? 'Répondre', flowJson: FlowJsonSerializer.serialize(screens), draft: true },
      })
      play('drop')
      router.push(`/dashboard/flows/${flow.id}`)
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(null)
    }
  }
  return (
    <div className={className ?? 'grid stagger gap-2.5 sm:grid-cols-2 lg:grid-cols-3'}>
      {[...FORM_RECIPES, BLANK].map((r) => (
        <button key={r.id} type="button" disabled={Boolean(busy)} onClick={() => void create(r.id)} className="press flex items-center gap-3.5 rounded-2xl bg-card p-4 text-left shadow-card hover:shadow-[0_6px_20px_-10px_rgb(0_0_0/0.2)]">
          {busy === r.id ? <Loader2 className="size-8 animate-spin p-1.5 text-muted-foreground" /> : <Icon name={r.icon} tone={r.tone} size={32} />}
          <span className="min-w-0">
            <span className="block text-[14.5px] font-medium leading-snug">{r.name}</span>
            <span className="block text-[13px] text-muted-foreground">{r.hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export function NewForm({ organizationId, open, onOpenChange }: { organizationId?: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Nouveau formulaire"
      footer={
        <Link href="/dashboard/assistant/connections" className="mr-auto flex items-center gap-2 text-[13.5px] text-muted-foreground transition-colors hover:text-foreground">
          <Icon name="sparkle" tone="violet" size={18} />
          Ou demandez-le à votre IA
        </Link>
      }
    >
      <FormStarts organizationId={organizationId} className="grid gap-1 [&>button]:-mx-2 [&>button]:p-2.5 [&>button]:shadow-none [&>button]:hover:bg-muted [&>button]:hover:shadow-none" />
    </Dialog>
  )
}
