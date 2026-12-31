'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { ContactPanel } from '@/components/inbox/contact-panel'
import { ConversationList } from '@/components/inbox/conversation-list'
import { NewConversation } from '@/components/inbox/new-conversation'
import { Thread } from '@/components/inbox/thread'
import { useInbox } from '@/components/inbox/use-inbox'
import { Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { useAuth } from '@/hooks/use-auth'
import { useMedia } from '@/hooks/use-media'
import { useOrganization } from '@/hooks/use-organization'
import { createClient } from '@/lib/supabase/client'
import { addressOf, isUserId } from '@/lib/format'
import { ASK_NUMBER } from '@/lib/whatsapp/texts'
import { cn } from '@/lib/utils'

const PATH = '/dashboard/inbox'

function Inbox({ organizationId }: { organizationId: string }) {
  const { user } = useAuth()
  const params = useSearchParams()
  const selected = params.get('c')
  const inbox = useInbox(organizationId, selected)
  const wide = useMedia('(min-width: 1280px)')
  const [details, setDetails] = useState(false)
  const [composing, setComposing] = useState(false)

  // In the address: a conversation can be linked, and the phone's back gesture closes it
  const go = (id: string | null) => {
    const url = id ? `${PATH}?c=${id}` : PATH
    if (id && !selected) window.history.pushState(null, '', url)
    else window.history.replaceState(null, '', url)
  }
  const open = selected ? inbox.open : null

  // Coming from a contact, an order or an answer: their conversation if there is one, else a first message
  const to = params.get('to')
  useEffect(() => {
    if (!to) return
    let gone = false
    void createClient()
      .from('conversations')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('contact_phone', addressOf(to))
      .order('last_message_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (gone) return
        if (data?.[0]) window.history.replaceState(null, '', `${PATH}?c=${data[0].id}`)
        else setComposing(true)
      })
    return () => {
      gone = true
    }
  }, [to, organizationId])

  const panel = open && (
    <ContactPanel
      key={`${open.id}-${open.contact?.id}`}
      organizationId={organizationId}
      contact={open.contact}
      phone={open.contact_phone}
      name={open.contact_name}
      onRename={(contactName) => inbox.update(open.id, { contactName })}
      onChanged={() => void inbox.refreshOpen()}
      onAskNumber={isUserId(open.contact_phone) ? () => inbox.send(open, { type: 'contact_request' }, { text: ASK_NUMBER }) : undefined}
      onDeleted={() => {
        setDetails(false)
        go(null)
        inbox.removeOpen(open.id)
      }}
    />
  )

  return (
    <div className="flex h-full min-h-0">
      <div className={cn('w-full shrink-0 lg:w-[336px]', selected && 'max-lg:hidden')}>
        <ConversationList conversations={inbox.conversations} selectedId={selected} userId={user?.id} members={inbox.members} who={params.get('who')} lines={inbox.lines} onOpen={go} onNew={() => setComposing(true)} onSearch={inbox.search} />
      </div>
      <div className={cn('flex min-w-0 flex-1 bg-card lg:my-3 lg:mr-3 lg:rounded-3xl lg:shadow-card', !selected && 'max-lg:hidden', selected && 'max-lg:fixed max-lg:inset-0 max-lg:z-[45]')}>
        {open ? (
          <>
            <div className="min-w-0 flex-1">
              <Thread key={open.id} organizationId={organizationId} userId={user?.id} conversation={open} inbox={inbox} detailsOpen={details} onDetails={() => setDetails(!details)} onBack={() => go(null)} />
            </div>
            <AnimatePresence initial={false}>
              {details && wide && (
                <motion.aside key="details" initial={{ width: 0, opacity: 0 }} animate={{ width: 312, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ type: 'spring', duration: 0.38, bounce: 0 }} className="shrink-0 overflow-hidden border-l">
                  <div className="h-full w-[312px] overflow-y-auto overscroll-contain">{panel}</div>
                </motion.aside>
              )}
            </AnimatePresence>
            {!wide && (
              <Sheet open={details} onOpenChange={setDetails} title="Client">
                <div className="-mx-5 -mt-6">{panel}</div>
              </Sheet>
            )}
          </>
        ) : (
          !selected && (
            <div className="m-auto flex flex-col items-center gap-3 text-muted-foreground">
              <Icon name="chat" size={44} className="opacity-60" />
              <p className="text-[14px]">Choisissez une conversation</p>
            </div>
          )
        )}
      </div>
      <NewConversation
        organizationId={organizationId}
        lines={inbox.lines}
        phone={to ?? ''}
        open={composing}
        onOpenChange={setComposing}
        onStarted={(id) => {
          setComposing(false)
          go(id)
        }}
      />
    </div>
  )
}

export default function InboxPage() {
  const { activeOrganization } = useOrganization()
  if (!activeOrganization) return null
  return (
    <Suspense>
      <Inbox key={activeOrganization.id} organizationId={activeOrganization.id} />
    </Suspense>
  )
}
