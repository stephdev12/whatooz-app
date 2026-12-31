'use client'

import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { SlidersHorizontal, X } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { Empty, Skeleton } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { Segmented } from '@/components/ui/segmented'
import { formatPhone, formatWhen } from '@/lib/format'
import { cn } from '@/lib/utils'
import { preview } from './text'
import { answering, HolderMark, memberName } from './holder'
import { displayName, type Conversation, type Line, type Member, type Tag } from './types'

type View = 'all' | 'todo' | 'mine'
interface Narrow {
  label: string
  test: (c: Conversation) => boolean
  key: string
}

const Item = memo(function Item({ c, holder, active, onOpen, animate }: { c: Conversation; holder?: Member | 'assistant'; active: boolean; onOpen: (id: string) => void; animate: boolean }) {
  const last = preview(c.last_message_text)
  const unread = c.unread_count > 0
  return (
    <motion.li layout={animate ? 'position' : false} transition={{ type: 'spring', duration: 0.4, bounce: 0 }}>
      <button
        type="button"
        onClick={() => onOpen(c.id)}
        aria-current={active || undefined}
        className={cn('flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors duration-100', active ? 'bg-card shadow-card' : 'hover:bg-foreground/4 active:bg-foreground/7')}
      >
        <span className="relative">
          <Avatar name={displayName(c)} size={44} />
          <HolderMark holder={holder} className={cn('absolute -bottom-0.5 -right-1 ring-2', active ? 'ring-card' : 'ring-background')} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('truncate text-[14.5px]', unread ? 'font-semibold' : 'font-medium')}>{displayName(c)}</span>
            {c.contact?.tags.slice(0, 3).map((t) => (
              <span key={t.id} title={t.name} className="size-1.5 shrink-0 -translate-y-0.5 rounded-full" style={{ background: t.color }} />
            ))}
            <span className={cn('ml-auto shrink-0 text-[12px] tabular-nums', unread ? 'text-accent-foreground' : 'text-muted-foreground')}>{formatWhen(c.last_message_at)}</span>
          </span>
          <span className="mt-0.5 flex h-5 items-center gap-1.5">
            {last.icon && <Icon name={last.icon} size={15} className="text-muted-foreground" />}
            <span className={cn('truncate text-[13.5px]', unread ? 'text-foreground' : 'text-muted-foreground')}>{last.text}</span>
            {unread && <span className="ml-auto min-w-5 shrink-0 rounded-full bg-brand px-1.5 text-center text-[11.5px] font-semibold leading-5 tabular-nums text-white">{c.unread_count > 99 ? '99+' : c.unread_count}</span>}
          </span>
        </span>
      </button>
    </motion.li>
  )
})

export function ConversationList({
  conversations, selectedId, userId, members, who, lines, onOpen, onNew, onSearch,
}: {
  conversations: Conversation[] | null
  selectedId: string | null
  userId?: string
  members: Member[]
  /** Opens on the conversations of this person, or of the assistant */
  who?: string | null
  lines: Line[]
  onOpen: (id: string) => void
  onNew: () => void
  onSearch: (words: string) => Promise<void>
}) {
  const [view, setView] = useState<View>('all')
  const [narrow, setNarrow] = useState<Narrow | null>(null)
  const [search, setSearch] = useState('')
  const words = useDeferredValue(search.trim().toLowerCase())

  useEffect(() => {
    if (words.length < 2) return
    const wait = setTimeout(() => void onSearch(words), 250)
    return () => clearTimeout(wait)
  }, [words, onSearch])

  const held = useMemo(() => {
    const all: Narrow[] = answering(members)
      .filter((m) => m.user_id !== userId)
      .map((m) => ({ key: m.user_id, label: memberName(m), test: (c) => c.assigned_user_id === m.user_id }))
    return [...all, { key: 'assistant', label: 'Assistant', test: (c: Conversation) => c.assistant_assigned }, { key: 'free', label: 'Personne', test: (c: Conversation) => !c.assigned_user_id && !c.assistant_assigned }]
  }, [members, userId])
  useEffect(() => {
    if (!who || !members.length) return
    if (who === userId) setView('mine')
    else setNarrow(held.find((n) => n.key === who) ?? null)
  }, [who, held, members.length, userId])
  const faces = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])

  const tags = useMemo(() => {
    const all = new Map<string, Tag>()
    for (const c of conversations ?? []) for (const t of c.contact?.tags ?? []) all.set(t.id, t)
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [conversations])

  const todo = (conversations ?? []).filter((c) => c.status !== 'closed' && !c.has_replied).length
  const shown = useMemo(() => {
    const digits = words.replace(/\D/g, '')
    return (conversations ?? []).filter((c) => {
      // A search looks everywhere, closed conversations included
      if (words) return c.contact_name?.toLowerCase().includes(words) || (digits.length > 2 && c.contact_phone.includes(digits)) || c.last_message_text?.toLowerCase().includes(words) || c.contact?.tags.some((t) => t.name.toLowerCase().includes(words))
      if (narrow && !narrow.test(c)) return false
      if (c.status === 'closed' && narrow?.key !== 'closed') return false
      return view === 'all' || (view === 'mine' ? c.assigned_user_id === userId : !c.has_replied)
    })
  }, [conversations, words, narrow, view, userId])

  const pick = (n: Narrow) => setNarrow((now) => (now?.key === n.key ? null : n))
  const item = (n: Narrow, lead?: React.ReactNode) => (
    <MenuItem key={n.key} checked={narrow?.key === n.key} onClick={() => pick(n)}>
      {lead}
      <span className="truncate">{n.label}</span>
    </MenuItem>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 px-4 pb-3 pt-5 lg:px-3 lg:pt-6">
        <div className="flex items-center justify-between pl-2">
          <h1 className="text-[24px] font-semibold leading-tight">Messages</h1>
          <Button size="icon" variant="ghost" aria-label="Nouvelle conversation" title="Nouvelle conversation" onClick={onNew}>
            <Icon name="edit" size={21} />
          </Button>
        </div>
        <SearchField value={search} onChange={setSearch} placeholder="Nom, numéro, étiquette" />
        <div className="flex items-center gap-1.5">
          <Segmented<View>
            label="Conversations"
            value={view}
            onChange={setView}
            options={[
              { value: 'all', label: 'Toutes' },
              { value: 'todo', label: 'À répondre', count: todo },
              { value: 'mine', label: 'Moi' },
            ]}
          />
          <Menu
            trigger={
              <Button size="icon-sm" variant="ghost" aria-label="Filtrer" title="Filtrer" className={cn('ml-auto', narrow && 'text-brand')}>
                <SlidersHorizontal className="size-4" />
              </Button>
            }
          >
            <MenuLabel>Confiées à</MenuLabel>
            {held.map((n) => item(n))}
            <MenuSeparator />
            {item({ key: 'pending', label: 'En attente', test: (c) => c.status === 'pending' })}
            {item({ key: 'closed', label: 'Terminées', test: (c) => c.status === 'closed' })}
            {lines.length > 1 && (
              <>
                <MenuSeparator />
                <MenuLabel>Numéro</MenuLabel>
                {lines.map((l) => item({ key: l.phone_number_id, label: l.phone_label || formatPhone(l.display_phone_number), test: (c) => c.phone_number_id === l.phone_number_id }))}
              </>
            )}
            {tags.length > 0 && (
              <>
                <MenuSeparator />
                <MenuLabel>Étiquette</MenuLabel>
                {tags.map((t) => item({ key: t.id, label: t.name, test: (c) => Boolean(c.contact?.tags.some((x) => x.id === t.id)) }, <span className="size-2 rounded-full" style={{ background: t.color }} />))}
              </>
            )}
          </Menu>
        </div>
        {narrow && !words && (
          <button type="button" onClick={() => setNarrow(null)} className="press flex h-7 animate-pop items-center gap-1.5 rounded-full bg-accent pl-3 pr-2 text-[12.5px] font-medium text-accent-foreground">
            {narrow.label} <X className="size-3.5" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-28 lg:pb-4">
        {!conversations ? (
          <div className="space-y-1" aria-label="Chargement">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                <Skeleton className="size-11 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-1/2 rounded-full" />
                  <Skeleton className="h-2.5 w-4/5 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ) : shown.length ? (
          <ul className="space-y-0.5">
            {shown.map((c) => (
              <Item key={c.id} c={c} holder={c.assistant_assigned ? 'assistant' : faces.get(c.assigned_user_id ?? '')} active={c.id === selectedId} onOpen={onOpen} animate={shown.length <= 80} />
            ))}
          </ul>
        ) : words ? (
          <Empty icon="search" title="Aucun résultat" className="py-12" />
        ) : view === 'todo' && !narrow ? (
          <Empty icon="success" tone="green" title="Tout est répondu" className="py-12" />
        ) : conversations.length ? (
          <Empty icon="chat" title="Rien ici" className="py-12" />
        ) : (
          <Empty icon="chat" tone="blue" title="Aucun message" className="py-12" action={<Button variant="secondary" onClick={onNew}>Écrire à un client</Button>}>
            Les messages de vos clients arrivent ici.
          </Empty>
        )}
      </div>
    </div>
  )
}
