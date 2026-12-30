'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { useMedia } from '@/hooks/use-media'

export interface SideContent {
  key: string
  title: React.ReactNode
  heading?: React.ReactNode
  body: React.ReactNode
  footer?: React.ReactNode
}

/** Beside the drawing on a computer, which stays visible; from the bottom on a phone. */
export function Side({ content, onClose }: { content: SideContent | null; onClose: () => void }) {
  const wide = useMedia('(min-width: 1024px)')
  if (!wide)
    return (
      <Sheet open={Boolean(content)} onOpenChange={(open) => !open && onClose()} title={content?.title} footer={content?.footer} className="max-sm:h-[82dvh]">
        <div key={content?.key} className="flex h-full flex-col">{content?.body}</div>
      </Sheet>
    )
  return (
    <AnimatePresence>
      {content && (
        <motion.aside
          key="side"
          initial={{ x: '105%' }}
          animate={{ x: 0 }}
          exit={{ x: '105%' }}
          transition={{ type: 'spring', duration: 0.4, bounce: 0 }}
          aria-label={typeof content.title === 'string' ? content.title : 'Réglages'}
          className="absolute inset-y-3 right-3 z-20 flex w-[380px] flex-col overflow-hidden rounded-3xl bg-popover shadow-float"
        >
          <header className="flex items-center gap-3 px-5 pb-3 pt-4">
            <div className="min-w-0 flex-1">{content.heading ?? <h2 className="text-[16px] font-semibold">{content.title}</h2>}</div>
            <Button variant="ghost" size="icon-sm" aria-label="Fermer" onClick={onClose} className="bg-secondary/60">
              <X className="size-4" />
            </Button>
          </header>
          <motion.div key={content.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 pb-5 pt-1">
            {content.body}
          </motion.div>
          {content.footer && <footer className="flex items-center gap-2 border-t px-5 py-3.5">{content.footer}</footer>}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
