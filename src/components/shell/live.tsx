'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useOrganization } from '@/hooks/use-organization'
import { play } from '@/lib/sound'

const UnreadContext = createContext(0)
export const useUnreadCount = () => useContext(UnreadContext)

/**
 * What happens while the app is open: unread badge, sound and notification on a new
 * message, and the minute beat that starts scheduled work on time.
 */
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const { activeOrganization } = useOrganization()
  const [unread, setUnread] = useState(0)
  const pathname = usePathname()
  const where = useRef(pathname)
  const id = activeOrganization?.id

  useEffect(() => {
    where.current = pathname
  }, [pathname])

  useEffect(() => {
    if (!id) return
    const supabase = createClient()
    const refresh = async () => {
      const { data } = await supabase.from('conversations').select('unread_count').eq('organization_id', id).gt('unread_count', 0)
      if (data) setUnread(data.reduce((n, c) => n + (c.unread_count || 0), 0))
    }
    const beat = () => {
      if (document.visibilityState === 'visible') void fetch('/api/tick', { method: 'POST' }).catch(() => {})
    }
    const announce = async (message: any) => {
      if (message.direction !== 'inbound') return
      play('receive')
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return
      const { data } = await supabase.from('conversations').select('contact_name, contact_phone').eq('id', message.conversation_id).maybeSingle()
      new Notification(data?.contact_name || data?.contact_phone || 'Nouveau message', { body: message.content_text || 'Média reçu', tag: message.conversation_id })
    }
    void refresh()
    beat()
    const filter = `organization_id=eq.${id}`
    const channel = supabase
      .channel(`live-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations', filter }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) => void announce(p.new))
      .subscribe()
    const poll = setInterval(refresh, 30_000)
    const tick = setInterval(beat, 60_000)
    return () => {
      void supabase.removeChannel(channel)
      clearInterval(poll)
      clearInterval(tick)
    }
  }, [id])

  return <UnreadContext.Provider value={unread}>{children}</UnreadContext.Provider>
}
