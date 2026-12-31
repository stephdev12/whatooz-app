'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'framer-motion'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/hooks/use-permissions'
import { AccountMenu } from './account-menu'
import { useLines, useUnreadCount } from './live'
import { isInSection, NAV, SECTIONS } from './nav'

export function Sidebar() {
  const pathname = usePathname()
  const unread = useUnreadCount()
  const lines = useLines()
  const { isAdmin } = usePermissions()

  return (
    <aside className="hidden w-60 shrink-0 flex-col p-3 lg:flex">
      <AccountMenu className="mb-4" />
      <nav className="flex flex-1 flex-col gap-0.5" aria-label="Navigation principale">
        {NAV.map((section) => {
          const active = isInSection(section, pathname)
          return (
            <Link
              key={section.href}
              href={section.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'press relative flex h-10 items-center gap-3 rounded-xl px-3 text-[14px]',
                active ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground hover:text-foreground',
                section.href === SECTIONS.settings.href && 'mt-auto'
              )}
            >
              {active && (
                <motion.span layoutId="nav" transition={{ type: 'spring', duration: 0.38, bounce: 0 }} className="absolute inset-0 rounded-xl bg-card shadow-card" />
              )}
              <Icon name={section.icon} tone={active ? section.tone : undefined} size={21} className="relative transition-colors duration-200" />
              <span className="relative">{section.label}</span>
              {section.href === SECTIONS.inbox.href && unread > 0 && (
                <span key={unread} className="relative ml-auto animate-pop rounded-full bg-brand px-1.5 text-[11.5px] font-semibold leading-[18px] tabular-nums text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Link>
          )
        })}
      </nav>
      {isAdmin && (lines === 'none' || lines === 'cut') && !pathname.startsWith('/dashboard/settings/numbers') && (
        <Link href="/dashboard/settings/numbers" className="press mt-2 flex h-11 animate-in-up items-center gap-3 rounded-xl bg-card px-3 text-[13.5px] font-medium shadow-card">
          <Icon name={lines === 'none' ? 'phoneAdd' : 'warning'} tone={lines === 'none' ? 'green' : 'amber'} size={21} />
          {lines === 'none' ? 'Relier WhatsApp' : 'WhatsApp à vérifier'}
        </Link>
      )}
    </aside>
  )
}
