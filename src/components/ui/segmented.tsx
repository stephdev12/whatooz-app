'use client'

import * as React from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'

interface Option<T extends string> {
  value: T
  label: React.ReactNode
  count?: number
  href?: string
}

/** A few exclusive choices. The thumb slides to the one picked. */
export function Segmented<T extends string>({ options, value, onChange, className, label }: { options: Option<T>[]; value: T; onChange?: (value: T) => void; className?: string; label?: string }) {
  const id = React.useId()
  return (
    <div role={onChange ? 'tablist' : undefined} aria-label={label} className={cn('no-scrollbar flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-full bg-secondary/70 p-[3px]', className)}>
      {options.map((o) => {
        const active = o.value === value
        const className = cn(
          'relative flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-150 max-lg:h-9',
          active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
        )
        const inside = (
          <>
            {active && <motion.span layoutId={id} transition={{ type: 'spring', duration: 0.32, bounce: 0 }} className="absolute inset-0 rounded-full bg-card shadow-[0_1px_3px_rgb(0_0_0/0.1)] dark:bg-foreground/12" />}
            <span className="relative">{o.label}</span>
            {o.count ? <span className="relative text-[12px] tabular-nums text-muted-foreground">{o.count}</span> : null}
          </>
        )
        return o.href ? (
          <Link key={o.value} href={o.href} aria-current={active ? 'page' : undefined} className={className}>
            {inside}
          </Link>
        ) : (
          <button key={o.value} type="button" role="tab" aria-selected={active} className={className} onClick={() => onChange?.(o.value)}>
            {inside}
          </button>
        )
      })}
    </div>
  )
}
