'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { keepLinked } from '@/lib/push/device'
import type { Notice } from '@/lib/push/send'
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
 * What happens while the app is open: unread badge, sound on a new message, what
 * notifications bring, and the minute beat that starts scheduled work on time.
 */
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const { activeOrganization, setActiveOrganization } = useOrganization()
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
      }
      mine = new Set(held.map((c) => c.id))
    }
    const look = async () => {
      const { data } = await supabase.from('whatsapp_config').select('connected').eq('organization_id', id)
      if (data) setLines(!data.length ? 'none' : data.every((n) => n.connected) ? 'ok' : 'cut')
    }
    const beat = () => {
      if (document.visibilityState === 'visible') void fetch('/api/tick', { method: 'POST' }).catch(() => {})
    }
    void refresh()
    void look()
    window.addEventListener('whatooz:numbers', look)
    beat()
    const filter = `organization_id=eq.${id}`
    const channel = supabase
      .channel(`live-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations', filter }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) => {
        if (p.new.direction === 'inbound') play('receive')
      })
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

  // The icon of the installed app carries the count
  useEffect(() => {
    void (unread ? navigator.setAppBadge?.(unread) : navigator.clearAppBadge?.())?.catch(() => undefined)
  }, [unread])

  useEffect(() => {
    if (id && me) void keepLinked(id)
  }, [id, me])

  // From the worker: a notification was tapped, or arrived while the app was in front
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const go = (to: string) => {
      const url = new URL(to, window.location.origin)
      const space = url.searchParams.get('espace')
      url.searchParams.delete('espace')
      if (space && space !== id) setActiveOrganization(space)
      router.push(url.pathname + url.search)
    }
    const hear = ({ data, ports }: MessageEvent<{ type: 'open'; url: string } | { type: 'notice'; notice: Notice }>) => {
      if (data.type === 'open') return go(data.url)
      if (data.type !== 'notice') return
      ports[0]?.postMessage(true)
      const { title, body, url, quiet } = data.notice
      // Already visible on this page, unless it concerns another workspace
      if (quiet && new URL(url, window.location.origin).searchParams.get('espace') === id) return
      play('receive')
      notify.info(title, body, { label: 'Ouvrir', onClick: () => go(url) })
    }
    navigator.serviceWorker.addEventListener('message', hear)
    return () => navigator.serviceWorker.removeEventListener('message', hear)
  }, [id, router, setActiveOrganization])

  return (
    <UnreadContext.Provider value={unread}>
      <LinesContext.Provider value={lines}>{children}</LinesContext.Provider>
    </UnreadContext.Provider>
  )
}
