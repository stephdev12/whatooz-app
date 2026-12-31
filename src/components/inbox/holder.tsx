'use client'

import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { Avatar } from '@/components/ui/avatar'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { usePermissions } from '@/hooks/use-permissions'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { isPaused, type Conversation, type Member } from './types'
import type { Inbox } from './use-inbox'

export const memberName = (m: Member) => m.full_name || m.email?.split('@')[0] || 'Collègue'
/** People who can answer: a reader only looks. */
export const answering = (members: Member[]) => members.filter((m) => m.role !== 'VIEWER')

/** Who answers this customer right now: a person, the assistant, or nobody yet. */
export function holderOf(c: Conversation, assistant: Inbox['assistant']): 'assistant' | 'none' | (string & {}) {
  if (c.assigned_user_id) return c.assigned_user_id
  if ((c.assistant_assigned || assistant?.enabled) && !isPaused(c)) return 'assistant'
  return 'none'
}

const Robot = ({ size }: { size: number }) => (
  <span className="flex shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground" style={{ width: size, height: size }}>
    <Icon name="assistant" size={Math.round(size * 0.66)} />
  </span>
)

/** Small mark on a conversation of the list */
export function HolderMark({ holder, className }: { holder?: Member | 'assistant'; className?: string }) {
  if (!holder) return null
  return (
    <span title={holder === 'assistant' ? 'Confiée à l’assistant' : `Confiée à ${memberName(holder)}`} className={cn('animate-pop rounded-full', className)}>
      {holder === 'assistant' ? <Robot size={20} /> : <Avatar name={memberName(holder)} src={holder.avatar_url} size={20} />}
    </span>
  )
}

export function HolderMenu({ conversation: c, inbox, userId }: { conversation: Conversation; inbox: Inbox; userId?: string }) {
  const router = useRouter()
  const { isAdmin, role } = usePermissions()
  const { members, assistant } = inbox
  const now = holderOf(c, assistant)
  const person = members.find((m) => m.user_id === now)
  const label = now === 'assistant' ? 'Assistant' : person ? (person.user_id === userId ? 'Vous' : memberName(person).split(' ')[0]) : 'Confier'
  const give = (holder: string) => {
    if (holder === now) return
    play(holder === 'none' ? 'off' : 'on')
    void inbox.update(c.id, { holder })
  }
  const people = answering(members)
  const me = people.find((m) => m.user_id === userId)

  return (
    <Menu
      className="w-64"
      trigger={
        <button
          type="button"
          disabled={role === 'VIEWER'}
          aria-label={now === 'none' ? 'Confier la conversation' : person?.user_id === userId ? 'Vous répondez. Changer.' : `${label} répond. Changer.`}
          title="Qui répond ?"
          className={cn('press flex h-9 items-center gap-1.5 overflow-hidden rounded-full pl-1.5 pr-3 text-[13px] font-medium max-sm:px-1.5', now === 'none' ? 'text-muted-foreground hover:bg-muted' : 'bg-secondary')}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={now} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ type: 'spring', duration: 0.32, bounce: 0 }} className="flex items-center gap-1.5">
              {now === 'assistant' ? <Robot size={24} /> : person ? <Avatar name={memberName(person)} src={person.avatar_url} size={24} /> : <span className="flex size-6 items-center justify-center"><Icon name="userPlus" size={19} /></span>}
              <span className="max-w-28 truncate max-sm:sr-only">{label}</span>
            </motion.span>
          </AnimatePresence>
        </button>
      }
    >
      <p className="px-2.5 pb-1.5 pt-1 text-[13px] font-semibold">Qui répond ?</p>
      <MenuItem checked={now === 'assistant'} onClick={() => (assistant?.ready ? give('assistant') : router.push('/dashboard/assistant'))}>
        <Robot size={24} />
        <span className="min-w-0">
          <span className="block">Assistant</span>
          {!assistant?.ready && <span className="block text-[12px] text-muted-foreground">À régler d’abord</span>}
        </span>
      </MenuItem>
      {me && (
        <MenuItem checked={now === me.user_id} onClick={() => give(me.user_id)}>
          <Avatar name={memberName(me)} src={me.avatar_url} size={24} /> Vous
        </MenuItem>
      )}
      {people.filter((m) => m !== me).map((m) => (
        <MenuItem key={m.user_id} checked={now === m.user_id} onClick={() => give(m.user_id)}>
          <Avatar name={memberName(m)} src={m.avatar_url} size={24} /> <span className="truncate">{memberName(m)}</span>
        </MenuItem>
      ))}
      {isAdmin && (
        <MenuItem onClick={() => router.push('/dashboard/team?inviter=1')} className="text-muted-foreground">
          <span className="flex size-6 items-center justify-center"><Icon name="userPlus" size={18} /></span> Inviter un collègue
        </MenuItem>
      )}
      {now !== 'none' && (
        <>
          <MenuSeparator />
          <MenuItem onClick={() => give('none')}>
            <span className="flex size-6 items-center justify-center"><Icon name="inbox" size={18} /></span>
            <span className="min-w-0">
              <span className="block">Personne</span>
              <span className="block text-[12px] text-muted-foreground">{assistant?.enabled ? 'L’assistant se tait 12 h' : 'Libre pour toute l’équipe'}</span>
            </span>
          </MenuItem>
        </>
      )}
    </Menu>
  )
}
