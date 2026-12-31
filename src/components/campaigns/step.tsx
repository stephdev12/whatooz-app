'use client'

import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown } from 'lucide-react'
import { Icon, type IconName, type Tone } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

const spring = { type: 'spring', duration: 0.38, bounce: 0 } as const

/** One question at a time: the others fold and keep their answer in sight. */
export function Step({ icon, tone, title, answer, open, onOpen, children, className }: { icon: IconName; tone: Tone; title: string; answer?: ReactNode; open: boolean; onOpen: () => void; children: ReactNode; className?: string }) {
  return (
    <section className={cn('overflow-hidden rounded-3xl bg-card shadow-card', className)}>
      <h2 className="font-sans text-[15px]">
        <button type="button" aria-expanded={open} onClick={onOpen} className={cn('flex min-h-16 w-full items-center gap-3.5 px-5 py-3 text-left transition-colors', !open && 'hover:bg-muted/60')}>
          <Icon name={icon} tone={tone} size={26} />
          <span className="shrink-0 font-semibold">{title}</span>
          <span className={cn('ml-auto truncate pl-3 text-[14px] font-normal text-muted-foreground transition-opacity duration-200', open && 'opacity-0')}>{answer}</span>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-250 ease-out', open && 'rotate-180')} />
        </button>
      </h2>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring}>
            <div className="px-5 pb-5 pt-1">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
