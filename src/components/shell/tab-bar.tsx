'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'framer-motion'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'
import { AccountMenu } from './account-menu'
import { useUnreadCount } from './live'
import { isInSection, MOBILE_NAV, NAV } from './nav'

/** Floating bar on phones: the four daily places, the rest behind "Plus". */
export function TabBar() {
  const pathname = usePathname()
  const unread = useUnreadCount()
  const [more, setMore] = useState(false)
  const rest = NAV.filter((s) => !MOBILE_NAV.includes(s))
  const inRest = rest.some((s) => isInSection(s, pathname))

  const thumb = <motion.span layoutId="tab" transition={{ type: 'spring', duration: 0.38, bounce: 0 }} className="absolute inset-0 rounded-full bg-foreground/7" />
  const cell = 'press relative flex h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium'

  return (
    <>
      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md rounded-full bg-popover/80 p-1 shadow-float backdrop-blur-xl backdrop-saturate-150 lg:hidden"
      >
        {MOBILE_NAV.map((s) => {
          const active = isInSection(s, pathname)
          return (
            <Link key={s.href} href={s.href} aria-current={active ? 'page' : undefined} className={cn(cell, active ? 'text-foreground' : 'text-muted-foreground')}>
              {active && thumb}
              <span className="relative">
                <Icon name={s.icon} tone={active ? s.tone : undefined} size={23} />
                {s.icon === 'inbox' && unread > 0 && (
                  <span className="absolute -right-2 -top-1 rounded-full bg-brand px-1 text-[10px] font-semibold leading-[15px] tabular-nums text-white">{unread > 99 ? '99+' : unread}</span>
                )}
              </span>
              <span className="relative">{s.short ?? s.label}</span>
            </Link>
          )
        })}
        <button type="button" onClick={() => setMore(true)} className={cn(cell, inRest ? 'text-foreground' : 'text-muted-foreground')}>
          {inRest && thumb}
          <Icon name="menu" size={23} className="relative" />
          <span className="relative">Plus</span>
        </button>
      </nav>

      <Dialog open={more} onOpenChange={setMore} title="Plus">
        <div className="mb-3 grid grid-cols-2 gap-2">
          {rest.map((s) => (
            <Link key={s.href} href={s.href} onClick={() => setMore(false)} className="press flex flex-col gap-3 rounded-2xl bg-muted p-4 text-[14.5px] font-medium">
              <Icon name={s.icon} tone={s.tone} size={26} />
              {s.label}
            </Link>
          ))}
        </div>
        <AccountMenu className="bg-muted p-3" />
      </Dialog>
    </>
  )
}
