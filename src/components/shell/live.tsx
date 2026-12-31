'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

/** Conversations given from this window: nobody needs telling about their own gesture */
export const handled = new Set<string>()

type Lines = 'none' | 'cut' | 'ok' | null
const UnreadContext = createContext(0)
const LinesContext = createContext<Lines>(null)
export const useUnreadCount = () => useContext(UnreadContext)
/** Is WhatsApp linked? null until known */
export const useLines = () => useContext(LinesContext)

/**
 * What happens while the app is open: unread badge, sound and notification on a new
 * message, and the minute beat that starts scheduled work on time.
 */
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const { activeOrganization } = useOrganization()
  const [unread, setUnread] = useState(0)
  const [lines, setLines] = useState<Lines>(null)
  const pathname = usePathname()
  const router = useRouter()
  const where = useRef(pathname)
  const { user } = useAuth()
  const id = activeOrganization?.id
  const me = user?.id

  useEffect(() => {
    where.current = pathname
  }, [pathname])

  useEffect(() => {
    if (!id) return
    const supabase = createClient()
    /** Conversations in my hands. Unknown until the first look: those already there are not news. */
    let mine: Set<string> | null = null
    const refresh = async () => {
      const { data } = await supabase
        .from('conversations')
        .select('id, unread_count, assigned_user_id, contact_name, contact_phone')
        .eq('organization_id', id)
        .or(`unread_count.gt.0${me ? `,assigned_user_id.eq.${me}` : ''}`)
      if (!data) return
      setUnread(data.reduce((n, c) => n + (c.unread_count || 0), 0))
      const held = data.filter((c) => me && c.assigned_user_id === me)
      for (const c of held) {
        if (!mine || mine.has(c.id) || handled.delete(c.id)) continue
        const name = c.contact_name || formatPhone(c.contact_phone)
        play('receive')
        notify.info('Une conversation pour vous', name, { label: 'Ouvrir', onClick: () => router.push(`/dashboard/inbox?c=${c.id}`) })
        tell('Une conversation pour vous', name, c.id)
      }
      mine = new Set(held.map((c) => c.id))
    }
    const tell = (title: string, body: string, tag: string) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return
      new Notification(title, { body, tag })
    }
    const look = async () => {
      const { data } = await supabase.from('whatsapp_config').select('connected').eq('organization_id', id)
      if (data) setLines(!data.length ? 'none' : data.every((n) => n.connected) ? 'ok' : 'cut')
    }
    const beat = () => {
      if (document.visibilityState === 'visible') void fetch('/api/tick', { method: 'POST' }).catch(() => {})
    }
    const announce = async (message: any) => {
      if (message.direction !== 'inbound') return
      play('receive')
      if (document.visibilityState === 'visible') return
      const { data } = await supabase.from('conversations').select('contact_name, contact_phone').eq('id', message.conversation_id).maybeSingle()
      tell(data?.contact_name || (data && formatPhone(data.contact_phone)) || 'Nouveau message', message.content_text || 'Média reçu', message.conversation_id)
    }
    void refresh()
    void look()
    window.addEventListener('whatooz:numbers', look)
    beat()
    const filter = `organization_id=eq.${id}`
    const channel = supabase
      .channel(`live-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations', filter }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) => void announce(p.new))
      .subscribe()
    const poll = setInterval(refresh, 30_000)
    const tick = setInterval(() => {
      beat()
      void look()
    }, 60_000)
    return () => {
      void supabase.removeChannel(channel)
      window.removeEventListener('whatooz:numbers', look)
      clearInterval(poll)
      clearInterval(tick)
    }
  }, [id, me, router])

  return (
    <UnreadContext.Provider value={unread}>
      <LinesContext.Provider value={lines}>{children}</LinesContext.Provider>
    </UnreadContext.Provider>
  )
}
