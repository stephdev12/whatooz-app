'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { api } from '@/lib/api'
import { handled } from '@/components/shell/live'
import { play } from '@/lib/sound'
import { notify } from '@/lib/notify'
import type { Conversation, Line, Member, Message, Scheduled } from './types'

const LIST = '*, contact:contacts(id, name, phone, email, created_at, marketing_opt_out, contact_tags(tags(id, name, color)))'
const PAGE = 60

const shape = (raw: any): Conversation => {
  const contact = Array.isArray(raw.contact) ? raw.contact[0] : raw.contact
  if (!contact) return { ...raw, contact: null }
  const { contact_tags, ...rest } = contact
  return { ...raw, contact: { ...rest, tags: (contact_tags ?? []).map((t: any) => t.tags).filter(Boolean) } }
}
const byRecent = (a: Conversation, b: Conversation) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? '')
/** The database clock and this one differ a little: a message just sent stays last. */
const merge = (known: Message[], incoming: Message[]) => {
  const map = new Map(known.map((m) => [m.id, m]))
  for (const m of incoming) map.set(m.id, m)
  return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

/** Everything the inbox shows, kept up to date, and what can be done with it. */
export function useInbox(organizationId: string, selectedId: string | null) {
  const supabase = useMemo(() => createClient(), [])
  const [conversations, setConversations] = useState<Conversation[] | null>(null)
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [scheduled, setScheduled] = useState<Scheduled[]>([])
  const [hasOlder, setHasOlder] = useState(false)
  const [lines, setLines] = useState<Line[]>([])
  const [members, setMembers] = useState<Member[]>([])
  /** `enabled`: answers everybody at this moment. `ready`: can be given a conversation. */
  const [assistant, setAssistant] = useState<{ enabled: boolean; ready: boolean } | null>(null)
  const [live, setLive] = useState(false)
  const current = useRef(selectedId)
  current.current = selectedId

  const loadList = useCallback(async () => {
    const { data } = await supabase.from('conversations').select(LIST).eq('organization_id', organizationId).order('last_message_at', { ascending: false, nullsFirst: false }).limit(300)
    if (data) setConversations((known) => {
      // Conversations found by the search stay, even when they are older than the list
      const ids = new Set(data.map((c) => c.id))
      return [...data.map(shape), ...(known ?? []).filter((c) => !ids.has(c.id))].sort(byRecent)
    })
  }, [supabase, organizationId])

  const patch = useCallback((id: string, change: Partial<Conversation>) => {
    setConversations((all) => all?.map((c) => (c.id === id ? { ...c, ...change } : c)) ?? all)
  }, [])

  const loadOne = useCallback(
    async (id: string) => {
      const { data } = await supabase.from('conversations').select(LIST).eq('id', id).eq('organization_id', organizationId).maybeSingle()
      if (data) setConversations((all) => [...(all ?? []).filter((c) => c.id !== id), shape(data)].sort(byRecent))
      return data ? shape(data) : null
    },
    [supabase, organizationId]
  )

  const loadScheduled = useCallback(
    async (id: string) => {
      const { data } = await supabase.from('scheduled_messages').select('id, content_text, send_at, status, error_message').eq('conversation_id', id).in('status', ['scheduled', 'failed']).order('send_at')
      if (current.current === id) setScheduled(data ?? [])
    },
    [supabase]
  )

  const loadMessages = useCallback(
    async (id: string, before?: string) => {
      let query = supabase.from('messages').select('*').eq('conversation_id', id).order('created_at', { ascending: false }).limit(PAGE)
      if (before) query = query.lt('created_at', before)
      const { data } = await query
      if (current.current !== id || !data) return
      if (before) setHasOlder(data.length === PAGE)
      else setHasOlder((older) => older || data.length === PAGE)
      setMessages((known) => merge(known ?? [], data as Message[]))
    },
    [supabase]
  )

  const markRead = useCallback(
    (id: string) => {
      patch(id, { unread_count: 0 })
      void api('/api/whatsapp/conversations/assign', organizationId, { method: 'PATCH', body: { conversationId: id, read: true } }).catch(() => {})
    },
    [organizationId, patch]
  )

  // Once per workspace
  useEffect(() => {
    void loadList()
    void supabase.from('whatsapp_config').select('phone_number_id, phone_label, display_phone_number').eq('organization_id', organizationId).then(({ data }) => setLines(data ?? []))
    void api('/api/organization/members', organizationId).then((d) => setMembers(d.members ?? [])).catch(() => {})
    void api('/api/assistant', organizationId).then((d) => setAssistant({ enabled: d.answering, ready: d.ready })).catch(() => {})
  }, [loadList, supabase, organizationId])

  // Opening a conversation
  useEffect(() => {
    setMessages(null)
    setScheduled([])
    setHasOlder(false)
    if (!selectedId) return
    void loadMessages(selectedId)
    void loadScheduled(selectedId)
  }, [selectedId, loadMessages, loadScheduled])

  // Read as soon as it is on screen
  const open = conversations?.find((c) => c.id === selectedId) ?? null
  const unread = open?.unread_count ?? 0
  useEffect(() => {
    if (!selectedId) return
    const seen = () => {
      if (unread > 0 && document.visibilityState === 'visible') markRead(selectedId)
    }
    seen()
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [selectedId, unread, markRead])

  // A link can open a conversation that is not in the list yet
  const known = Boolean(open)
  const loaded = conversations !== null
  useEffect(() => {
    if (selectedId && loaded && !known) void loadOne(selectedId)
  }, [selectedId, loaded, known, loadOne])

  useEffect(() => {
    const filter = `organization_id=eq.${organizationId}`
    const onMessage = (m: Message) => {
      if (m.conversation_id !== current.current) return
      setMessages((all) => merge((all ?? []).filter((x) => !(x.local && m.direction === 'outbound' && x.content_text === m.content_text)), [m]))
    }
    const channel = supabase
      .channel(`inbox-${organizationId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) => onMessage(p.new as Message))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter }, (p) => onMessage(p.new as Message))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations', filter }, (p) => {
        if (p.eventType === 'DELETE') return setConversations((all) => all?.filter((c) => c.id !== (p.old as any).id) ?? all)
        const row = p.new as Conversation
        setConversations((all) => {
          if (!all?.some((c) => c.id === row.id)) {
            void loadOne(row.id)
            return all
          }
          return all.map((c) => (c.id === row.id ? { ...row, contact: c.contact } : c)).sort(byRecent)
        })
        if (row.id === current.current) void loadScheduled(row.id)
      })
      .subscribe((state) => setLive(state === 'SUBSCRIBED'))
    return () => void supabase.removeChannel(channel)
  }, [supabase, organizationId, loadOne, loadScheduled])

  // Without the live channel (weak network, blocked websocket), ask regularly
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      void loadList()
      if (current.current) {
        void loadMessages(current.current)
        void loadScheduled(current.current)
      }
    }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    const poll = live ? undefined : setInterval(refresh, 8000)
    return () => {
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(poll)
    }
  }, [live, loadList, loadMessages, loadScheduled])

  const search = useCallback(
    async (words: string) => {
      const safe = words.replace(/[%,()*\\"']/g, ' ').trim()
      if (safe.length < 2) return
      const digits = safe.replace(/\D/g, '')
      const { data } = await supabase
        .from('conversations')
        .select(LIST)
        .eq('organization_id', organizationId)
        .or(`contact_name.ilike.%${safe}%${digits.length > 2 ? `,contact_phone.ilike.%${digits}%` : ''}`)
        .limit(30)
      if (data?.length) setConversations((all) => {
        const ids = new Set((all ?? []).map((c) => c.id))
        return [...(all ?? []), ...data.filter((c) => !ids.has(c.id)).map(shape)].sort(byRecent)
      })
    },
    [supabase, organizationId]
  )

  const update = useCallback(
    async (id: string, change: { status?: Conversation['status']; contactName?: string; holder?: string }) => {
      const before = conversations?.find((c) => c.id === id)
      patch(id, {
        ...(change.status && { status: change.status }),
        ...(change.contactName && { contact_name: change.contactName }),
        ...(change.holder && {
          assigned_user_id: change.holder === 'assistant' || change.holder === 'none' ? null : change.holder,
          assistant_assigned: change.holder === 'assistant',
          assistant_paused_until: change.holder === 'none' && assistant?.enabled ? new Date(Date.now() + 12 * 3600_000).toISOString() : null,
        }),
      })
      try {
        if (change.holder) {
          handled.add(id)
          setTimeout(() => handled.delete(id), 60_000)
        }
        await api('/api/whatsapp/conversations/assign', organizationId, { method: 'PATCH', body: { conversationId: id, ...change } })
        return true
      } catch (e: any) {
        if (before) patch(id, before)
        notify.failed(e.message)
        return false
      }
    },
    [conversations, assistant, organizationId, patch]
  )

  /** Shows the message at once, then replaces it with the one WhatsApp accepted. */
  const send = useCallback(
    async (conversation: Conversation, body: Record<string, unknown> & { type: string }, shown: { text: string; mediaUrl?: string | null; quoted?: Message | null; prepare?: () => Promise<Record<string, unknown>> }) => {
      const id = `local-${crypto.randomUUID()}`
      const attempt = async () => {
        const mine = (change: Partial<Message>) => setMessages((all) => all?.map((m) => (m.id === id ? { ...m, ...change } : m)) ?? all)
        mine({ status: 'sending', error_message: null })
        try {
          const ready = shown.prepare ? await shown.prepare() : {}
          const { message } = await api('/api/whatsapp/send', organizationId, { body: { conversationId: conversation.id, replyToMessageId: shown.quoted?.id, ...body, ...ready } })
          play('send')
          if (current.current === conversation.id) setMessages((all) => merge((all ?? []).filter((m) => m.id !== id), [message]))
          patch(conversation.id, { last_message_text: message.content_text, last_message_at: message.created_at, has_replied: true, assistant_paused_until: new Date(Date.now() + 12 * 3600_000).toISOString() })
          setConversations((all) => (all ? [...all].sort(byRecent) : all))
        } catch (e: any) {
          play('error')
          mine({ status: 'failed', error_message: e.message })
        }
      }
      setMessages((all) => [
        ...(all ?? []),
        {
          id,
          conversation_id: conversation.id,
          direction: 'outbound',
          message_type: body.type,
          content_text: shown.text,
          media_url: shown.mediaUrl ?? null,
          wamid: null,
          status: 'sending',
          created_at: new Date().toISOString(),
          quoted_content: shown.quoted ? { id: shown.quoted.id, text: shown.quoted.content_text ?? '', type: shown.quoted.message_type } : null,
          local: { retry: () => void attempt() },
        },
      ])
      await attempt()
    },
    [organizationId, patch]
  )

  const schedule = useCallback(
    async (conversation: Conversation, text: string, at: Date) => {
      const { scheduled: row } = await api('/api/whatsapp/scheduled', organizationId, { body: { conversationId: conversation.id, text, sendAt: at.toISOString() } })
      setScheduled((all) => [...all, row].sort((a, b) => a.send_at.localeCompare(b.send_at)))
    },
    [organizationId]
  )
  const cancelScheduled = useCallback(
    async (id: string) => {
      setScheduled((all) => all.filter((s) => s.id !== id))
      await api(`/api/whatsapp/scheduled?id=${id}`, organizationId, { method: 'DELETE' }).catch((e) => {
        notify.failed(e.message)
        if (current.current) void loadScheduled(current.current)
      })
    },
    [organizationId, loadScheduled]
  )

  return {
    conversations, open, messages, scheduled, hasOlder, lines, members, assistant,
    loadOlder: () => (selectedId && messages?.length ? loadMessages(selectedId, messages[0].created_at) : Promise.resolve()),
    refreshOpen: () => (selectedId ? loadOne(selectedId) : Promise.resolve(null)),
    removeOpen: (id: string) => setConversations((all) => all?.filter((c) => c.id !== id) ?? all),
    search, update, send, schedule, cancelScheduled,
  }
}
export type Inbox = ReturnType<typeof useInbox>
