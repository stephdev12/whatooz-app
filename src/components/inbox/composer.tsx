'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUp, Plus, X } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { Empty, Skeleton } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { api } from '@/lib/api'
import { acceptFor, familyOf } from '@/lib/files'
import { formatDateTime, formatMoney } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'
import type { Filling } from '@/lib/templates/fill'
import { prepareFile, uploadForMessage } from '@/lib/upload'
import { cn } from '@/lib/utils'
import { TemplatePicker, type ReadyTemplate } from './template-picker'
import { kindOf, readable } from './text'
import { displayName, windowEnd, type Conversation, type Message } from './types'
import type { Inbox } from './use-inbox'

/** What was being written stays there when going from one conversation to another. */
const drafts = new Map<string, string>()

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const at = (hour: number, days = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  d.setHours(hour, 0, 0, 0)
  return d
}

type Sheet = 'template' | 'product' | 'form' | 'schedule' | null

export function Composer({
  organizationId, conversation, inbox, reply, onReplyDone, file, onFile, onSent,
}: {
  organizationId: string
  conversation: Conversation
  inbox: Inbox
  reply: Message | null
  onReplyDone: () => void
  file: File | null
  onFile: (f: File | null) => void
  onSent: () => void
}) {
  const [text, setText] = useState(() => drafts.get(conversation.id) ?? '')
  const [sheet, setSheet] = useState<Sheet>(null)
  const [thinking, setThinking] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  const end = windowEnd(conversation)
  const [open, setOpen] = useState(end > Date.now())
  useEffect(() => {
    setOpen(end > Date.now())
    if (end <= Date.now()) return
    const close = setTimeout(() => setOpen(false), Math.min(end - Date.now(), 2 ** 31 - 1))
    return () => clearTimeout(close)
  }, [end])

  const write = (value: string) => {
    setText(value)
    if (value) drafts.set(conversation.id, value)
    else drafts.delete(conversation.id)
  }

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = '0'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [text, open])

  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches || reply) box.current?.focus()
  }, [conversation.id, reply])

  useEffect(() => {
    if (!file) return setPreviewUrl(null)
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    box.current?.focus()
    // Kept a little: the message on screen shows this copy until WhatsApp's is there
    return () => void setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }, [file])

  const done = () => {
    onReplyDone()
    onSent()
  }
  const submit = () => {
    const message = text.trim()
    if (file) {
      const type = familyOf(file.type)
      const sending = file
      void inbox.send(conversation, { type, caption: message || undefined, filename: type === 'document' ? file.name : undefined }, {
        text: message || (type === 'document' ? file.name : `[${type}]`),
        mediaUrl: previewUrl,
        quoted: reply,
        prepare: () => uploadForMessage(sending, organizationId, conversation.phone_number_id),
      })
      onFile(null)
    } else if (message) {
      void inbox.send(conversation, { type: 'text', text: message }, { text: message, quoted: reply })
    } else return
    write('')
    done()
  }

  const suggest = async () => {
    setThinking(true)
    try {
      const { text: draft } = await api('/api/assistant/suggest', organizationId, { body: { conversationId: conversation.id } })
      write(draft)
      box.current?.focus()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setThinking(false)
    }
  }

  const plan = async (when: Date) => {
    try {
      await inbox.schedule(conversation, text.trim(), when)
      write('')
      setSheet(null)
      play('success')
      onSent()
    } catch (e: any) {
      notify.failed(e.message)
    }
  }

  const template = async (t: ReadyTemplate, filling: Filling, shown: string) => {
    setSheet(null)
    done()
    await inbox.send(conversation, { type: 'template', templateName: t.name, languageCode: t.language, variables: filling }, { text: shown })
  }

  const slots = [
    { label: 'Dans une heure', when: new Date(Date.now() + 3600_000) },
    { label: 'Ce soir à 18 h', when: at(18) },
    { label: 'Demain à 9 h', when: at(9, 1) },
  ].filter((s) => s.when.getTime() > Date.now() + 60_000 && s.when.getTime() < end)

  const sheets = (
    <>
      <Dialog open={sheet === 'template'} onOpenChange={(o) => !o && setSheet(null)} title="Envoyer un modèle">
        <TemplatePicker organizationId={organizationId} contactName={conversation.contact_name} onSend={template} />
      </Dialog>
      <Dialog open={sheet === 'product'} onOpenChange={(o) => !o && setSheet(null)} title="Envoyer un produit">
        <ProductPicker
          organizationId={organizationId}
          onPick={(p) => {
            setSheet(null)
            done()
            void inbox.send(conversation, { type: 'product', productId: p.id }, { text: p.name, mediaUrl: p.image_url, quoted: reply })
          }}
        />
      </Dialog>
      <Dialog open={sheet === 'form'} onOpenChange={(o) => !o && setSheet(null)} title="Envoyer un formulaire">
        <FormPicker
          organizationId={organizationId}
          onPick={(f) => {
            setSheet(null)
            done()
            void inbox.send(conversation, { type: 'flow', flowId: f.id }, { text: f.body_text || f.name, quoted: reply })
          }}
        />
      </Dialog>
      <Dialog open={sheet === 'schedule'} onOpenChange={(o) => !o && setSheet(null)} title="Programmer l’envoi" description={`Possible jusqu’au ${formatDateTime(new Date(end))} : ensuite, WhatsApp demande un modèle.`} className="max-w-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const value = new FormData(e.currentTarget).get('when') as string
            if (value) void plan(new Date(value))
          }}
          className="space-y-4"
        >
          <Input name="when" type="datetime-local" aria-label="Date et heure" min={localInput(new Date())} max={localInput(new Date(end))} defaultValue={localInput(new Date(Math.min(Date.now() + 3600_000, end - 60_000)))} required />
          <Button type="submit" size="lg" className="w-full">Programmer</Button>
        </form>
      </Dialog>
    </>
  )

  if (!open)
    return (
      <div className="px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-1 sm:px-4 sm:pb-4">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-[26px] bg-muted px-4 py-3">
          <Icon name="hourglass" tone="amber" size={24} />
          <p className="min-w-0 flex-1 text-[13.5px] leading-snug">
            {conversation.last_customer_message_at ? 'Dernier message il y a plus de 24 h.' : `${displayName(conversation)} ne vous a pas encore écrit.`}
            <span className="block text-muted-foreground">Reprenez la discussion avec un modèle approuvé.</span>
          </p>
          <Button onClick={() => setSheet('template')} className="max-sm:w-full">Choisir un modèle</Button>
        </div>
        {sheets}
      </div>
    )

  const ready = Boolean(text.trim() || file)
  return (
    <div className="px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-1 sm:px-4 sm:pb-4">
      <div className="mx-auto max-w-3xl rounded-[26px] bg-muted ring-1 ring-inset ring-transparent transition-shadow duration-150 focus-within:ring-border">
        <AnimatePresence initial={false}>
          {(reply || file) && (
            <motion.div key="top" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden">
              <div className="flex items-center gap-3 px-4 pt-3">
                {file ? (
                  <>
                    {familyOf(file.type) === 'image' && previewUrl ? <img src={previewUrl} alt="" className="size-14 rounded-xl object-cover" /> : <Icon name={familyOf(file.type) === 'video' ? 'video' : familyOf(file.type) === 'audio' ? 'mic' : 'file'} tone="blue" size={30} />}
                    <p className="min-w-0 flex-1 truncate text-[13.5px]">{file.name}</p>
                  </>
                ) : (
                  <p className="min-w-0 flex-1 border-l-2 border-brand pl-3 text-[13px]">
                    <span className="block text-muted-foreground">{reply!.direction === 'outbound' ? 'Votre message' : displayName(conversation)}</span>
                    <span className="block truncate">{readable(reply!.content_text).text || kindOf(reply!.message_type)?.label}</span>
                  </p>
                )}
                <Button variant="ghost" size="icon-sm" aria-label="Annuler" onClick={() => (file ? onFile(null) : onReplyDone())}>
                  <X className="size-4" />
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex items-end gap-1 p-1.5">
          <input
            ref={picker}
            type="file"
            className="hidden"
            onChange={async (e) => {
              const chosen = e.target.files?.[0]
              e.target.value = ''
              if (!chosen) return
              try {
                onFile(await prepareFile(chosen))
              } catch (error: any) {
                notify.failed(error.message)
              }
            }}
          />
          <Menu
            side="top"
            align="start"
            trigger={
              <Button variant="ghost" size="icon" aria-label="Joindre" title="Joindre">
                <Plus className="size-5 transition-transform duration-200 [[data-popup-open]>&]:rotate-45" />
              </Button>
            }
          >
            {(
              [
                ['image', 'blue', 'Photo ou vidéo', acceptFor('image', 'video')],
                ['file', 'violet', 'Document ou audio', acceptFor('document', 'audio')],
              ] as const
            ).map(([icon, tone, label, accept]) => (
              <MenuItem
                key={icon}
                onClick={() => {
                  picker.current!.accept = accept
                  picker.current!.click()
                }}
              >
                <Icon name={icon} tone={tone} /> {label}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem onClick={() => setSheet('product')}><Icon name="product" tone="teal" /> Produit</MenuItem>
            <MenuItem onClick={() => setSheet('form')}><Icon name="form" tone="sky" /> Formulaire</MenuItem>
            <MenuItem onClick={() => setSheet('template')}><Icon name="template" tone="rose" /> Modèle</MenuItem>
          </Menu>
          <textarea
            ref={box}
            rows={1}
            value={text}
            maxLength={file ? 1024 : 4096}
            aria-label="Message"
            placeholder={thinking ? 'L’assistant rédige…' : file ? 'Ajouter une légende' : 'Message'}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onReplyDone()
              // On a phone, Enter goes to the next line
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return
              e.preventDefault()
              submit()
            }}
            className={cn('no-scrollbar max-h-[180px] min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-[7px] text-[15px] leading-[22px] outline-none placeholder:text-muted-foreground max-lg:min-h-11 max-lg:py-[11px]', thinking && 'placeholder:animate-pulse')}
          />
          {inbox.assistant?.ready && !file && (
            <Button variant="ghost" size="icon" aria-label="Proposer une réponse" title="Proposer une réponse" loading={thinking} onClick={suggest}>
              <Icon name="assistant" size={20} />
            </Button>
          )}
          {text.trim() && !file && !reply && (
            <Menu
              side="top"
              trigger={
                <Button variant="ghost" size="icon" aria-label="Programmer" title="Programmer" className="animate-pop">
                  <Icon name="clock" size={20} />
                </Button>
              }
            >
              <MenuLabel>Envoyer plus tard</MenuLabel>
              {slots.map((s) => (
                <MenuItem key={s.label} onClick={() => void plan(s.when)}>{s.label}</MenuItem>
              ))}
              <MenuItem onClick={() => setSheet('schedule')}>Choisir l’heure…</MenuItem>
            </Menu>
          )}
          <button type="button" aria-label="Envoyer" disabled={!ready} onClick={submit} className={buttonClass('default', 'icon', 'disabled:bg-foreground/15 disabled:opacity-100')}>
            <ArrowUp className="size-5" strokeWidth={2.4} />
          </button>
        </div>
      </div>
      {sheets}
    </div>
  )
}

interface Product {
  id: string
  name: string
  price: number | null
  currency: string | null
  image_url: string | null
}

function ProductPicker({ organizationId, onPick }: { organizationId: string; onPick: (p: Product) => void }) {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [search, setSearch] = useState('')
  useEffect(() => {
    void createClient().from('meta_catalog_products').select('id, name, price, currency, image_url').eq('organization_id', organizationId).order('name').limit(500).then(({ data }) => setProducts(data ?? []))
  }, [organizationId])
  if (!products) return <Skeleton className="h-40 rounded-2xl" />
  if (!products.length)
    return (
      <Empty icon="product" tone="teal" title="Catalogue vide" className="py-6" action={<Link href="/dashboard/products" className={buttonClass('secondary')}>Ouvrir le catalogue</Link>}>
        Reliez votre catalogue Meta pour envoyer vos produits.
      </Empty>
    )
  const shown = products.filter((p) => p.name?.toLowerCase().includes(search.toLowerCase()))
  return (
    <>
      {products.length > 6 && <SearchField value={search} onChange={setSearch} placeholder="Chercher un produit" className="mb-3 bg-input shadow-none" />}
      <ul className="-mx-2 max-h-[50dvh] overflow-y-auto">
        {shown.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => onPick(p)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors hover:bg-muted">
              {p.image_url ? <img src={p.image_url} alt="" className="size-11 rounded-xl object-cover" /> : <span className="flex size-11 items-center justify-center rounded-xl bg-muted"><Icon name="product" tone="teal" /></span>}
              <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{p.name}</span>
              {p.price != null && <span className="text-[13.5px] text-muted-foreground">{formatMoney(p.price, p.currency)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function FormPicker({ organizationId, onPick }: { organizationId: string; onPick: (f: { id: string; name: string; body_text: string | null }) => void }) {
  const [forms, setForms] = useState<{ id: string; name: string; body_text: string | null }[] | null>(null)
  useEffect(() => {
    void createClient().from('whatsapp_flows').select('id, name, body_text:flow_json->_ui_meta->>body_text').eq('organization_id', organizationId).eq('status', 'PUBLISHED').order('updated_at', { ascending: false }).then(({ data }) => setForms(data ?? []))
  }, [organizationId])
  if (!forms) return <Skeleton className="h-32 rounded-2xl" />
  if (!forms.length)
    return (
      <Empty icon="form" tone="sky" title="Aucun formulaire publié" className="py-6" action={<Link href="/dashboard/flows" className={buttonClass('secondary')}>Créer un formulaire</Link>} />
    )
  return (
    <ul className="-mx-2">
      {forms.map((f) => (
        <li key={f.id}>
          <button type="button" onClick={() => onPick(f)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-muted">
            <Icon name="form" tone="sky" size={24} />
            <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{f.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
