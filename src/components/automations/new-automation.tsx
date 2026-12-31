'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Segmented } from '@/components/ui/segmented'
import { api } from '@/lib/api'
import { BLOCKS } from '@/lib/automations/blocks'
import { RECIPES } from '@/lib/automations/recipes'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

/** Creates it, then opens it. */
export function useCreate(organizationId?: string) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const create = async (key: string, body: unknown) => {
    if (busy || !organizationId) return
    setBusy(key)
    try {
      const { id } = await api('/api/whatsapp/automations', organizationId, { body })
      play('drop')
      router.push(`/dashboard/automations/builder/${id}`)
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(null)
    }
  }
  return { busy, create }
}

export function Recipes({ organizationId, className }: { organizationId?: string; className?: string }) {
  const { busy, create } = useCreate(organizationId)
  return (
    <div className={className ?? 'grid stagger gap-2.5 sm:grid-cols-2 lg:grid-cols-3'}>
      {RECIPES.map((r) => (
        <button key={r.id} type="button" disabled={Boolean(busy)} onClick={() => void create(r.id, { recipe: r.id })} className="press flex items-center gap-3.5 rounded-2xl bg-card p-4 text-left shadow-card hover:shadow-[0_6px_20px_-10px_rgb(0_0_0/0.2)]">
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

export function NewAutomation({ organizationId, open, onOpenChange }: { organizationId?: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [tab, setTab] = useState<'ready' | 'blank'>('ready')
  const { busy, create } = useCreate(organizationId)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Nouvelle automatisation"
      className="sm:max-w-lg"
      footer={
        <Link href="/dashboard/assistant/connections" className="mr-auto flex items-center gap-2 text-[13.5px] text-muted-foreground transition-colors hover:text-foreground">
          <Icon name="sparkle" tone="violet" size={18} />
          Ou demandez-la à votre IA
        </Link>
      }
    >
      <Segmented label="Départ" className="mb-4 w-full [&>*]:flex-1 [&>*]:justify-center" options={[{ value: 'ready', label: 'Prêtes à l’emploi' }, { value: 'blank', label: 'Partir de zéro' }]} value={tab} onChange={setTab} />
      {tab === 'ready' ? (
        <Recipes organizationId={organizationId} className="grid gap-1 [&>button]:-mx-2 [&>button]:p-2.5 [&>button]:shadow-none [&>button]:hover:bg-muted [&>button]:hover:shadow-none" />
      ) : (
        <>
          <p className="mb-2 text-[13.5px] text-muted-foreground">Qu’est-ce qui la déclenche ?</p>
          <div className="grid gap-1">
            {BLOCKS.filter((b) => b.group === 'when').map((b) => (
              <button
                key={b.key}
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void create(b.key, { name: b.label, nodes: [{ id: crypto.randomUUID(), type: 'triggerNode', position: { x: 0, y: 0 }, data: b.make() }], edges: [] })}
                className="press -mx-2 flex items-center gap-3.5 rounded-2xl p-2.5 text-left hover:bg-muted"
              >
                {busy === b.key ? <Loader2 className="size-8 animate-spin p-1.5 text-muted-foreground" /> : <Icon name={b.icon} tone={b.tone} size={32} />}
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-medium">{b.label}</span>
                  <span className="block text-[13px] text-muted-foreground">{b.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </Dialog>
  )
}
