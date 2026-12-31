'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Plus, X } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Chip } from '@/components/ui/page'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { formatDateTime, formatDay, formatMoney, formatPhone, isUserId } from '@/lib/format'
import { notify } from '@/lib/notify'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import type { Contact, Tag } from './types'

export const TAG_COLORS = ['#0a84ff', '#fe5105', '#1fa65a', '#ee4266', '#7a5af8', '#ec9a00', '#0f9d8c', '#6d6c68']

interface Note {
  id: string
  note_text: string
  created_at: string
}
interface Order {
  id: string
  total_amount: number | null
  currency: string | null
  payment_status: string | null
  created_at: string
}

const Block = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => (
  <section className="px-5 py-4">
    <div className="mb-2 flex h-7 items-center justify-between">
      <h3 className="font-sans text-[13px] font-medium tracking-normal text-muted-foreground">{title}</h3>
      {action}
    </div>
    {children}
  </section>
)

/** Who this customer is: labels, orders, notes. Used in the inbox and in contacts. */
export function ContactPanel({
  organizationId, contact, phone, name, onRename, onChanged, onDeleted, onAskNumber,
}: {
  organizationId: string
  contact: Contact | null
  phone: string
  name: string | null
  onRename: (name: string) => Promise<unknown>
  onChanged: () => void
  onDeleted: () => void
  /** The customer hides their number: asks them for it */
  onAskNumber?: () => Promise<unknown>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [draft, setDraft] = useState(name ?? '')
  const [tags, setTags] = useState<Tag[]>([])
  const [mine, setMine] = useState<Tag[]>(contact?.tags ?? [])
  const [adding, setAdding] = useState(false)
  const [newTag, setNewTag] = useState('')
  const [notes, setNotes] = useState<Note[]>([])
  const [note, setNote] = useState('')
  const [orders, setOrders] = useState<Order[]>([])
  const [optOut, setOptOut] = useState(Boolean(contact?.marketing_opt_out))
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState(false)
  const id = contact?.id

  useEffect(() => setDraft(name ?? ''), [name])
  useEffect(() => {
    if (!id) return
    void supabase.from('tags').select('id, name, color').eq('organization_id', organizationId).order('name').then(({ data }) => setTags(data ?? []))
    void supabase.from('contact_notes').select('id, note_text, created_at').eq('contact_id', id).order('created_at', { ascending: false }).then(({ data }) => setNotes(data ?? []))
    void supabase.from('orders').select('id, total_amount, currency, payment_status, created_at').eq('organization_id', organizationId).eq('customer_phone', phone).order('created_at', { ascending: false }).limit(4).then(({ data }) => setOrders(data ?? []))
  }, [supabase, organizationId, id, phone])

  const toggle = useCallback(
    async (tag: Tag) => {
      if (!id) return
      const has = mine.some((t) => t.id === tag.id)
      const before = mine
      setMine(has ? mine.filter((t) => t.id !== tag.id) : [...mine, tag])
      const { error } = has ? await supabase.from('contact_tags').delete().eq('contact_id', id).eq('tag_id', tag.id) : await supabase.from('contact_tags').insert({ contact_id: id, tag_id: tag.id })
      if (error) {
        setMine(before)
        notify.failed('Étiquette non enregistrée')
      } else onChanged()
    },
    [id, mine, supabase, onChanged]
  )
  const createTag = async () => {
    const label = newTag.trim()
    if (!label) return
    const known = tags.find((t) => t.name.toLowerCase() === label.toLowerCase())
    setNewTag('')
    setAdding(false)
    if (known) return mine.some((t) => t.id === known.id) ? undefined : toggle(known)
    const { data } = await supabase.from('tags').insert({ organization_id: organizationId, name: label, color: TAG_COLORS[tags.length % TAG_COLORS.length] }).select('id, name, color').single()
    if (!data) return notify.failed('Étiquette non créée')
    setTags((all) => [...all, data])
    await toggle(data)
  }
  const addNote = async () => {
    const text = note.trim()
    if (!id || !text) return
    setNote('')
    const { data } = await supabase.from('contact_notes').insert({ contact_id: id, organization_id: organizationId, note_text: text }).select('id, note_text, created_at').single()
    if (data) setNotes((all) => [data, ...all])
    else {
      setNote(text)
      notify.failed('Note non enregistrée')
    }
  }
  const setMarketing = async (receives: boolean) => {
    setOptOut(!receives)
    const { error } = await supabase.from('contacts').update({ marketing_opt_out: !receives }).eq('id', id!)
    if (error) {
      setOptOut(receives)
      notify.failed('Réglage non enregistré')
    } else onChanged()
  }
  const remove = async () => {
    setBusy(true)
    try {
      await api(`/api/contacts/${id}?deleteConversations=true`, organizationId, { method: 'DELETE' })
      setDeleting(false)
      onDeleted()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const rename = async () => {
    const next = draft.trim()
    if (!next) return setDraft(name ?? '')
    if (next !== name) await onRename(next)
  }

  return (
    <div className="pb-4">
      <div className="flex flex-col items-center px-5 pb-3 pt-7 text-center">
        <Avatar name={name || phone} src={null} size={72} />
        <input
          aria-label="Nom"
          value={draft}
          placeholder="Ajouter un nom"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="mt-3 w-full rounded-lg bg-transparent py-0.5 text-center font-heading text-[18px] font-semibold tracking-tight outline-none transition-colors hover:bg-muted focus:bg-muted"
        />
        {isUserId(phone) ? (
          <>
            <p className="mt-0.5 px-2 py-1 text-[13.5px] text-muted-foreground">Numéro masqué</p>
            {onAskNumber && (
              <Button
                variant="secondary"
                size="sm"
                className="mt-2"
                disabled={asked}
                onClick={() => {
                  setAsked(true)
                  void onAskNumber()
                }}
              >
                {asked ? 'Demande envoyée' : 'Demander son numéro'}
              </Button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(`+${phone}`)
              notify.info('Numéro copié')
            }}
            className="press mt-0.5 flex items-center gap-1.5 rounded-full px-2 py-1 text-[13.5px] tabular-nums text-muted-foreground hover:text-foreground"
          >
            {formatPhone(phone)} <Icon name="copy" size={14} />
          </button>
        )}
      </div>

      {contact && (
        <>
          <Block
            title="Étiquettes"
            action={
              <Button variant="ghost" size="icon-sm" aria-label="Ajouter une étiquette" onClick={() => setAdding(!adding)}>
                <Plus className={cn('size-4 transition-transform duration-200', adding && 'rotate-45')} />
              </Button>
            }
          >
            <div className="flex flex-wrap gap-1.5">
              <AnimatePresence initial={false}>
                {mine.map((t) => (
                  <motion.button key={t.id} type="button" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.16 }} title="Retirer" onClick={() => void toggle(t)} className="group flex h-7 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-[12.5px] font-medium">
                    <span className="size-2 rounded-full group-hover:hidden" style={{ background: t.color }} />
                    <X className="hidden size-2.5 group-hover:block" strokeWidth={3} />
                    {t.name}
                  </motion.button>
                ))}
              </AnimatePresence>
              {!mine.length && !adding && <p className="text-[13.5px] text-muted-foreground">Aucune</p>}
            </div>
            {adding && (
              <div className="mt-3 animate-in-up space-y-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void createTag()
                  }}
                  className="flex items-center gap-1 rounded-full bg-input pl-3.5 pr-1"
                >
                  <input autoFocus value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Nouvelle étiquette" maxLength={40} className="h-9 min-w-0 flex-1 bg-transparent text-[13.5px] outline-none" />
                  <button type="submit" aria-label="Créer" disabled={!newTag.trim()} className="press flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-0">
                    <Check className="size-4" />
                  </button>
                </form>
                <div className="flex flex-wrap gap-1.5">
                  {tags.filter((t) => !mine.some((m) => m.id === t.id) && t.name.toLowerCase().includes(newTag.toLowerCase())).slice(0, 14).map((t) => (
                    <button key={t.id} type="button" onClick={() => void toggle(t)} className="press flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] ring-1 ring-inset ring-border hover:bg-muted">
                      <span className="size-2 rounded-full" style={{ background: t.color }} /> {t.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Block>

          {orders.length > 0 && (
            <Block title="Commandes">
              <ul className="space-y-2">
                {orders.map((o) => (
                  <li key={o.id}>
                    <Link href={`/dashboard/orders?id=${o.id}`} className="flex items-center gap-2 text-[14px] hover:underline">
                      <span className="font-medium tabular-nums">{formatMoney(o.total_amount ?? 0, o.currency)}</span>
                      <span className="text-[13px] text-muted-foreground">{formatDay(o.created_at)}</span>
                      <Chip tone={o.payment_status === 'PAID' ? 'green' : 'gray'} className="ml-auto">{o.payment_status === 'PAID' ? 'Payée' : 'À payer'}</Chip>
                    </Link>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          <Block title="Notes">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey) return
                e.preventDefault()
                void addNote()
              }}
              onBlur={() => void addNote()}
              placeholder="Une note pour l’équipe"
              className="field-sizing-content min-h-10 w-full resize-none rounded-2xl bg-input px-3.5 py-2.5 text-[13.5px] leading-snug outline-none ring-ring placeholder:text-muted-foreground/80 focus:ring-2"
            />
            <ul className="mt-2 space-y-3">
              {notes.map((n) => (
                <li key={n.id} className="group flex animate-in-up items-start gap-2 text-[13.5px] leading-snug">
                  <span className="min-w-0 flex-1">
                    <span className="whitespace-pre-wrap break-words">{n.note_text}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">{formatDateTime(n.created_at)}</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Supprimer la note"
                    onClick={async () => {
                      const { error } = await supabase.from('contact_notes').delete().eq('id', n.id)
                      if (!error) setNotes((all) => all.filter((x) => x.id !== n.id))
                    }}
                    className="press flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 hover:bg-muted focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </Block>

          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <span className="text-[13.5px]">Reçoit les diffusions</span>
            <Switch checked={!optOut} onCheckedChange={(on) => void setMarketing(on)} ariaLabel="Reçoit les diffusions" />
          </div>
          <div className="px-3 pt-1">
            <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDeleting(true)}>
              Supprimer ce client
            </Button>
          </div>
          <Confirm open={deleting} onOpenChange={setDeleting} title={`Supprimer ${name || formatPhone(phone)} ?`} description="Sa fiche, ses notes et toute la conversation seront effacées. Ses commandes restent." action="Supprimer" loading={busy} onConfirm={remove} />
        </>
      )}
    </div>
  )
}
