'use client'

import { ArrowUp, RotateCcw } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { format } from '@/components/inbox/text'
import { Icon } from '@/components/ui/icon'
import { api } from '@/lib/api'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'

const IDEAS = ['Bonjour, vous êtes ouverts ?', 'C’est combien ?', 'Vous livrez aujourd’hui ?', 'Je veux parler à quelqu’un']

interface Turn {
  role: 'user' | 'assistant'
  text: string
  handoff?: boolean
}

/** Talk to the assistant as a customer would. Nothing leaves on WhatsApp. */
export function TryIt({ organizationId, ready }: { organizationId: string; ready: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const box = end.current?.parentElement
    box?.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
  }, [turns, busy, error])

  const ask = async (question: string) => {
    if (!question.trim() || busy || !ready) return
    const next: Turn[] = [...turns, { role: 'user', text: question.trim() }]
    setTurns(next)
    setText('')
    setError('')
    setBusy(true)
    play('send')
    try {
      const answer = await api('/api/assistant/test', organizationId, { body: { history: next.slice(-20).map(({ role, text }) => ({ role, text })) } })
      play('receive')
      setTurns([...next, { role: 'assistant', text: answer.text || 'Je transmets à un conseiller.', handoff: answer.handoff }])
    } catch (e: any) {
      play('error')
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-[440px] flex-col">
      <div className="flex items-center justify-between px-5 pb-2 pt-4">
        <p className="text-[15px] font-semibold">Essayer</p>
        {turns.length > 0 && (
          <button type="button" aria-label="Recommencer" onClick={() => setTurns([])} className="press flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary">
            <RotateCcw className="size-4" />
          </button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-4 py-2" aria-live="polite">
        {!turns.length && (
          <div className="m-auto flex flex-col items-center gap-2 py-6">
            <Icon name="chat" tone="violet" size={40} />
            <p className="mb-3 mt-1 text-center text-[14px] text-muted-foreground">{ready ? 'Écrivez comme un client.' : 'Choisissez d’abord un service IA.'}</p>
            {ready &&
              IDEAS.map((idea) => (
                <button key={idea} type="button" onClick={() => ask(idea)} className="press rounded-full bg-secondary px-4 py-2 text-[13.5px] hover:bg-secondary/70">
                  {idea}
                </button>
              ))}
          </div>
        )}
        <AnimatePresence initial={false}>
          {turns.map((t, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', duration: 0.34, bounce: 0 }}
              className={cn('max-w-[86%]', t.role === 'user' ? 'self-start' : 'self-end')}
            >
              <div className={cn('whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[14.5px] leading-relaxed', t.role === 'user' ? 'bg-bubble-in' : 'bg-bubble-out')}>{format(t.text)}</div>
              {t.handoff && <p className="mt-1 text-right text-[12px] text-muted-foreground">Passé à votre équipe</p>}
            </motion.div>
          ))}
        </AnimatePresence>
        {busy && (
          <div className="flex gap-1 self-end rounded-2xl bg-bubble-out px-4 py-3.5" aria-label="Rédaction en cours">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-1.5 animate-pulse rounded-full bg-foreground/45" style={{ animationDelay: `${i * 160}ms` }} />
            ))}
          </div>
        )}
        {error && <p className="self-center px-4 text-center text-[13px] text-destructive">{error}</p>}
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
        }}
        className="m-3 flex items-center gap-1.5 rounded-full bg-secondary p-1.5 pl-4"
      >
        <input aria-label="Message d’essai" value={text} disabled={!ready} onChange={(e) => setText(e.target.value)} placeholder="Message" className="min-w-0 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-muted-foreground max-lg:text-[16px]" />
        <button type="submit" aria-label="Envoyer" disabled={!text.trim() || busy} className="press flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-30">
          <ArrowUp className="size-[18px]" />
        </button>
      </form>
    </div>
  )
}
