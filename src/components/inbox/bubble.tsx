'use client'

import { memo, useRef } from 'react'
import { Check, CheckCheck, Clock3, CornerUpLeft } from 'lucide-react'
import { Icon } from '@/components/ui/icon'
import { formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { AudioPlayer, FileLine, Photo } from './media'
import { format, isEmojiOnly, kindOf, readable } from './text'
import type { Message } from './types'

const SENDER: Record<string, string> = { assistant: 'Assistant', automation: 'Automatisation', campaign: 'Diffusion', mcp: 'Votre IA' }

function Ticks({ status }: { status: string }) {
  if (status === 'sending') return <Clock3 className="size-3 animate-pulse" aria-label="Envoi" />
  if (status === 'read') return <CheckCheck className="size-3.5 text-[var(--tone-blue)]" aria-label="Lu" />
  if (status === 'delivered') return <CheckCheck className="size-3.5" aria-label="Distribué" />
  return status === 'sent' ? <Check className="size-3.5" aria-label="Envoyé" /> : null
}

const REACH = 56
/** On a phone, a bubble pulled to the right answers it. It resists, then snaps back. */
function useSwipe(done: () => void, enabled: boolean) {
  const from = useRef<{ x: number; y: number; armed: boolean; moving: boolean } | null>(null)
  if (!enabled) return {}
  const settle = (el: HTMLElement) => {
    el.style.transition = 'transform 0.28s var(--ease-out)'
    el.style.transform = ''
    from.current = null
  }
  return {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, armed: false, moving: false }
      e.currentTarget.style.transition = 'none'
    },
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
      const s = from.current
      if (!s) return
      const dx = e.touches[0].clientX - s.x
      if (!s.moving && Math.abs(e.touches[0].clientY - s.y) > 10) return void (from.current = null)
      if (dx < 8) return
      s.moving = true
      e.currentTarget.style.transform = `translateX(${dx < REACH ? dx : REACH + (dx - REACH) * 0.2}px)`
      if (dx >= REACH && !s.armed) navigator.vibrate?.(8)
      s.armed = dx >= REACH
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      const armed = from.current?.armed
      settle(e.currentTarget)
      if (armed) done()
    },
    onTouchCancel: (e: React.TouchEvent<HTMLElement>) => settle(e.currentTarget),
  }
}

interface Props {
  message: Message
  quoted?: { text: string; type: string; mine: boolean; id?: string } | null
  organizationId: string
  /** Position in a run of messages from the same side */
  first: boolean
  last: boolean
  fresh: boolean
  sender?: string
  onReply: (m: Message) => void
  onJump: (id: string) => void
}

export const Bubble = memo(function Bubble({ message: m, quoted, organizationId, first, last, fresh, sender, onReply, onJump }: Props) {
  const mine = m.direction === 'outbound'
  const failed = m.status === 'failed'
  const src = m.media_url && (/^(https?:|blob:|\/)/.test(m.media_url) ? m.media_url : `/api/whatsapp/media/${m.media_url}?orgId=${organizationId}`)
  const body = readable(m.content_text)
  const type = m.message_type
  const visual = src && (type === 'image' || type === 'sticker' || type === 'video' || type === 'product')
  const emoji = !quoted && !src && isEmojiOnly(body.text)
  const text = type === 'document' && body.text === m.media_caption ? '' : body.text
  const gone = type === 'deleted'
  const card = !src && (kindOf(type) ?? body.kind)
  const by = SENDER[m.sent_by ?? ''] ?? sender
  const swipe = useSwipe(() => onReply(m), !m.local && !gone)
  const place = type === 'location' && body.text.match(/(-?\d+\.\d+), ?(-?\d+\.\d+)/)

  return (
    <div id={`m-${m.id}`} className={cn('group flex flex-col', mine ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-0.5', fresh && (mine ? 'animate-bubble-out' : 'animate-bubble-in'))}>
      <div {...swipe} className={cn('flex max-w-[86%] touch-pan-y items-center gap-1 sm:max-w-[72%]', mine && 'flex-row-reverse')}>
        <div
          className={cn(
            'min-w-0 text-[14.5px] leading-[1.45] transition-[box-shadow] duration-200',
            emoji
              ? 'py-1 text-[38px] leading-none'
              : cn(
                  'overflow-hidden rounded-[20px]',
                  mine ? 'bg-bubble-out' : 'bg-bubble-in',
                  mine ? !last && 'rounded-br-[7px]' : !last && 'rounded-bl-[7px]',
                  mine ? !first && 'rounded-tr-[7px]' : !first && 'rounded-tl-[7px]'
                )
          )}
        >
          {quoted && (
            <button type="button" onClick={() => quoted.id && onJump(quoted.id)} className="mx-2 mt-2 block max-w-full rounded-xl bg-foreground/5 px-3 py-1.5 text-left">
              <span className="block text-[12px] font-medium text-muted-foreground">{quoted.mine ? 'Vous' : 'Client'}</span>
              <span className="line-clamp-2 text-[13px]">{readable(quoted.text).text || kindOf(quoted.type)?.label || 'Message'}</span>
            </button>
          )}
          {visual &&
            (type === 'video' ? (
              <video src={src} controls playsInline preload="metadata" className="max-h-80 max-w-full bg-black" />
            ) : (
              <Photo src={src} alt={text || 'Photo'} className={type === 'sticker' ? 'w-32 bg-transparent' : undefined} />
            ))}
          {src && !visual && <div className="px-3.5 pt-2.5">{type === 'audio' ? <AudioPlayer src={src} /> : <FileLine src={src} name={m.media_caption || text || 'Document'} />}</div>}
          {card && (
            <p className="flex items-center gap-1.5 px-3.5 pt-2.5 text-[12.5px] font-medium text-muted-foreground">
              <Icon name={card.icon} size={16} /> {card.label}
            </p>
          )}
          {place ? (
            <a href={`https://www.google.com/maps?q=${place[1]},${place[2]}`} target="_blank" rel="noopener noreferrer" className="block px-3.5 pb-2.5 pt-1 underline underline-offset-2">
              Ouvrir la carte
            </a>
          ) : text ? (
            <p className={cn('whitespace-pre-wrap break-words', gone && 'italic text-muted-foreground', !emoji && 'px-3.5 py-2', card && 'pt-1')}>{emoji ? text : format(text)}</p>
          ) : (
            !visual && <span className="block h-2.5" />
          )}
        </div>
        {!m.local && !gone && (
          <button
            type="button"
            aria-label="Répondre à ce message"
            title="Répondre"
            onClick={() => onReply(m)}
            className="press flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity duration-100 hover:bg-secondary focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:hidden"
          >
            <CornerUpLeft className="size-4" />
          </button>
        )}
      </div>
      {m.reaction && <span className="relative z-10 mx-2.5 -mt-2 animate-pop rounded-full bg-card px-1.5 py-0.5 text-[13px] leading-none shadow-card">{m.reaction}</span>}
      {failed ? (
        <p className="mt-1 flex max-w-[80%] items-center gap-2 px-1.5 text-right text-[12px] text-destructive">
          <span>{m.error_message || 'Non envoyé'}</span>
          {m.local && (
            <button type="button" onClick={m.local.retry} className="press shrink-0 font-semibold underline underline-offset-2">
              Réessayer
            </button>
          )}
        </p>
      ) : (
        last && (
          <p className="mt-1 flex items-center gap-1 px-1.5 text-[11.5px] tabular-nums text-muted-foreground">
            {mine && by && <span>{by} ·</span>}
            {m.edited_at && !gone && <span>Modifié ·</span>}
            {formatTime(m.created_at)}
            {mine && <Ticks status={m.status} />}
          </p>
        )
      )}
    </div>
  )
})
