'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, Check, ChevronLeft, MoreHorizontal, X } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { Skeleton } from '@/components/ui/page'
import { formatDateTime, formatDaySeparator, formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { prepareFile } from '@/lib/upload'
import { cn } from '@/lib/utils'
import { Bubble } from './bubble'
import { Composer } from './composer'
import { displayName, isPaused, type Conversation, type Message } from './types'
import type { Inbox } from './use-inbox'

const RUN_MS = 5 * 60_000
const sameRun = (a?: Message, b?: Message) =>
  Boolean(a && b && a.direction === b.direction && (a.sent_by ?? a.sender_user_id) === (b.sent_by ?? b.sender_user_id) && Math.abs(Date.parse(a.created_at) - Date.parse(b.created_at)) < RUN_MS && new Date(a.created_at).toDateString() === new Date(b.created_at).toDateString())

export function Thread({
  organizationId, userId, conversation: c, inbox, detailsOpen, onDetails, onBack,
}: {
  organizationId: string
  userId?: string
  conversation: Conversation
  inbox: Inbox
  detailsOpen: boolean
  onDetails: () => void
  onBack: () => void
}) {
  const { messages, scheduled, hasOlder, members, assistant } = inbox
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const height = useRef(0)
  const opened = useRef(Date.now())
  const [reply, setReply] = useState<Message | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [away, setAway] = useState(false)
  const [older, setOlder] = useState(false)

  const toEnd = useCallback((smooth = true) => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: smooth ? 'smooth' : 'instant' }), [])

  // Stays on the last message, unless the person is reading further up
  const lastId = messages?.at(-1)?.id
  const ready = messages !== null
  useLayoutEffect(() => {
    if (ready && pinned.current) toEnd(false)
  }, [ready, lastId, scheduled.length, toEnd])
  useEffect(() => {
    const el = scroller.current?.firstElementChild
    if (!el) return
    // Photos load late, the keyboard opens: keep the end in view
    const watch = new ResizeObserver(() => pinned.current && toEnd(false))
    watch.observe(el)
    watch.observe(scroller.current!)
    return () => watch.disconnect()
  }, [ready, toEnd])
  // Older messages are added above without moving what is being read
  const firstId = messages?.[0]?.id
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && height.current) el.scrollTop += el.scrollHeight - height.current
    height.current = 0
  }, [firstId])

  const onScroll = async () => {
    const el = scroller.current!
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight
    pinned.current = gap < 80
    setAway(gap > 400)
    if (el.scrollTop < 120 && hasOlder && !older) {
      setOlder(true)
      height.current = el.scrollHeight
      await inbox.loadOlder()
      setOlder(false)
    }
  }

  const byWamid = useMemo(() => new Map((messages ?? []).filter((m) => m.wamid).map((m) => [m.wamid!, m])), [messages])
  const byId = useMemo(() => new Map((messages ?? []).map((m) => [m.id, m])), [messages])
  const names = useMemo(() => new Map(members.map((m) => [m.user_id, m.full_name?.split(' ')[0]])), [members])
  const quotedOf = (m: Message) => {
    const source = byId.get(m.reply_to_message_id ?? '') ?? byWamid.get(m.context_wamid ?? '')
    if (source) return { id: source.id, text: source.content_text ?? '', type: source.message_type, mine: source.direction === 'outbound' }
    return m.quoted_content?.text ? { text: m.quoted_content.text, type: m.quoted_content.type ?? 'text', mine: false, id: m.quoted_content.id } : null
  }
  const jump = useCallback((id: string) => {
    const el = document.getElementById(`m-${id}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.025)' }, { transform: 'scale(1)' }], { duration: 420, delay: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
  }, [])

  const take = async (chosen?: File | null) => {
    if (!chosen) return
    try {
      setFile(await prepareFile(chosen))
      play('drop')
    } catch (e: any) {
      notify.failed(e.message)
    }
  }

  const paused = isPaused(c)
  const closed = c.status === 'closed'
  const follower = members.find((m) => m.user_id === c.assigned_user_id)
  const status = async (next: Conversation['status']) => {
    if ((await inbox.update(c.id, { status: next })) && next === 'closed') play('success')
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragEnter={(e) => e.dataTransfer.types.includes('Files') && setDragging(true)}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void take(e.dataTransfer.files[0])
      }}
      onPaste={(e) => {
        if (!e.clipboardData.files.length) return
        e.preventDefault()
        void take(e.clipboardData.files[0])
      }}
    >
      <header className="flex h-16 shrink-0 items-center gap-1 pl-2 pr-3 lg:pl-4">
        <Button variant="ghost" size="icon" aria-label="Retour" onClick={onBack} className="lg:hidden">
          <ChevronLeft className="size-6" />
        </Button>
        <button type="button" onClick={onDetails} aria-expanded={detailsOpen} title="Fiche du client" className="press flex min-w-0 items-center gap-3 rounded-full py-1 pl-1 pr-3 text-left hover:bg-muted">
          <Avatar name={displayName(c)} size={38} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold leading-tight">{c.contact_name || formatPhone(c.contact_phone)}</span>
            <span className="block truncate text-[12.5px] text-muted-foreground">{follower ? `Suivi par ${follower.user_id === userId ? 'vous' : follower.full_name}` : formatPhone(c.contact_phone)}</span>
          </span>
        </button>
        <div className="ml-auto flex items-center gap-1">
          {assistant?.enabled && !closed && (
            <button
              type="button"
              role="switch"
              aria-checked={!paused}
              title={paused ? 'L’assistant vous laisse répondre. Le relancer ?' : 'L’assistant répond à ce client. Le mettre en pause ?'}
              onClick={() => {
                play(paused ? 'on' : 'off')
                void inbox.update(c.id, { assistantPaused: !paused })
              }}
              className={cn('press flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium max-sm:px-2.5', paused ? 'text-muted-foreground hover:bg-muted' : 'bg-accent text-accent-foreground')}
            >
              <Icon name="assistant" size={18} />
              <span className="max-sm:sr-only">{paused ? 'En pause' : 'Assistant'}</span>
            </button>
          )}
          {closed ? (
            <Button variant="secondary" size="sm" onClick={() => status('open')}>Rouvrir</Button>
          ) : (
            <Button variant="ghost" size="icon" aria-label="Marquer comme terminée" title="Terminer" onClick={() => status('closed')}>
              <Check className="size-5" />
            </Button>
          )}
          <Menu
            trigger={
              <Button variant="ghost" size="icon" aria-label="Plus d’actions">
                <MoreHorizontal className="size-5" />
              </Button>
            }
          >
            <MenuItem onClick={onDetails}><Icon name="user" /> Fiche du client</MenuItem>
            <MenuItem checked={c.status === 'pending'} onClick={() => status(c.status === 'pending' ? 'open' : 'pending')}><Icon name="hourglass" /> En attente</MenuItem>
            {members.length > 0 && (
              <>
                <MenuSeparator />
                <MenuLabel>Suivi par</MenuLabel>
                {members.map((m) => (
                  <MenuItem key={m.user_id} checked={m.user_id === c.assigned_user_id} onClick={() => void inbox.update(c.id, { assignedUserId: m.user_id === c.assigned_user_id ? null : m.user_id })}>
                    <Avatar name={m.full_name || m.email} size={22} /> <span className="truncate">{m.full_name || m.email}</span>
                  </MenuItem>
                ))}
              </>
            )}
          </Menu>
        </div>
      </header>

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 [mask-image:linear-gradient(to_bottom,transparent,black_20px)] sm:px-6">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end py-4">
          {!messages ? (
            <div className="space-y-3" aria-label="Chargement">
              {['w-2/5', 'w-1/2', 'ml-auto w-3/5', 'w-1/3', 'ml-auto w-2/5'].map((w, i) => <Skeleton key={i} className={cn('h-11 rounded-[20px]', w)} />)}
            </div>
          ) : (
            <>
              {older && <p className="py-2 text-center text-[12.5px] text-muted-foreground">Chargement…</p>}
              {!messages.length && <p className="pb-10 text-center text-[14px] text-muted-foreground">Aucun message pour l’instant.</p>}
              {messages.map((m, i) => {
                const before = messages[i - 1]
                const newDay = !before || new Date(before.created_at).toDateString() !== new Date(m.created_at).toDateString()
                return (
                  <div key={m.id}>
                    {newDay && <p className="py-4 text-center text-[12px] font-medium text-muted-foreground">{formatDaySeparator(m.created_at)}</p>}
                    <Bubble
                      message={m}
                      quoted={quotedOf(m)}
                      organizationId={organizationId}
                      first={!sameRun(before, m)}
                      last={!sameRun(m, messages[i + 1])}
                      fresh={Boolean(m.local) || (m.direction === 'inbound' && Date.parse(m.created_at) > opened.current)}
                      sender={m.sender_user_id && m.sender_user_id !== userId ? names.get(m.sender_user_id) : undefined}
                      onReply={setReply}
                      onJump={jump}
                    />
                  </div>
                )
              })}
              <AnimatePresence initial={false}>
                {scheduled.map((s) => (
                  <motion.div key={s.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }} className="mt-3 flex flex-col items-end">
                    <div className="max-w-[86%] whitespace-pre-wrap rounded-[20px] px-3.5 py-2 text-[14.5px] leading-[1.45] text-muted-foreground ring-1 ring-inset ring-border sm:max-w-[72%]">{s.content_text}</div>
                    <p className={cn('mt-1 flex items-center gap-1.5 px-1.5 text-[11.5px]', s.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
                      <Icon name="clock" size={13} />
                      {s.status === 'failed' ? s.error_message || 'Non envoyé' : `Part ${formatDaySeparator(s.send_at) === formatDaySeparator(new Date()) ? 'aujourd’hui' : 'le'} ${formatDateTime(s.send_at)}`.replace(/aujourd’hui .* à/, 'aujourd’hui à')}
                      <button type="button" aria-label="Annuler cet envoi" onClick={() => void inbox.cancelScheduled(s.id)} className="press -my-2 flex size-8 items-center justify-center rounded-full hover:bg-muted">
                        <X className="size-3.5" />
                      </button>
                    </p>
                  </motion.div>
                ))}
              </AnimatePresence>
            </>
          )}
        </div>
      </div>

      <div className="relative">
        <AnimatePresence>
          {away && (
            <motion.button
              type="button"
              aria-label="Aller au dernier message"
              onClick={() => toEnd()}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18 }}
              className="absolute -top-12 left-1/2 z-10 -ml-[18px] flex size-9 items-center justify-center rounded-full bg-popover shadow-float"
            >
              <ArrowDown className="size-4" />
            </motion.button>
          )}
        </AnimatePresence>
        <Composer
          key={c.id}
          organizationId={organizationId}
          conversation={c}
          inbox={inbox}
          reply={reply}
          onReplyDone={() => setReply(null)}
          file={file}
          onFile={setFile}
          onSent={() => {
            pinned.current = true
            requestAnimationFrame(() => toEnd())
          }}
        />
      </div>

      <AnimatePresence>
        {dragging && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-3 rounded-[22px] bg-card/90 ring-2 ring-inset ring-ring backdrop-blur-sm">
            <Icon name="image" tone="orange" size={44} />
            <p className="text-[15px] font-medium">Déposez le fichier ici</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
