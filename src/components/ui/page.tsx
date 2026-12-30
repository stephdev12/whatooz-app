import * as React from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Icon, type IconName, type Tone } from './icon'
import { Segmented } from './segmented'

/** Frame of a page: title, tabs of the section, one main action, then the content. */
export function Page({
  title, tabs, tab, back, actions, children, width = 'default',
}: {
  title: React.ReactNode
  tabs?: { value: string; label: string; href: string }[]
  tab?: string
  back?: string
  actions?: React.ReactNode
  children: React.ReactNode
  width?: 'narrow' | 'default' | 'wide'
}) {
  return (
    <div className={cn('mx-auto w-full px-4 pb-28 pt-5 sm:px-8 lg:pb-16 lg:pt-9', { narrow: 'max-w-2xl', default: 'max-w-5xl', wide: 'max-w-7xl' }[width])}>
      <header className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-1.5">
          {back && (
            <Link href={back} aria-label="Retour" className="press -ml-2 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/70 hover:text-foreground">
              <ChevronLeft className="size-5" />
            </Link>
          )}
          <h1 className="truncate text-[24px] font-semibold leading-tight lg:text-[26px]">{title}</h1>
        </div>
        <div className="ml-auto flex items-center gap-2">{actions}</div>
        {tabs && <Segmented options={tabs} value={tab!} className="max-sm:order-last max-sm:w-full [&>*]:max-sm:flex-1 [&>*]:max-sm:justify-center" label="Section" />}
      </header>
      {children}
    </div>
  )
}

/** Grouped list, as in a phone's settings. */
export function List({ title, footer, children, className }: { title?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('mb-7', className)}>
      {title && <h2 className="mb-2 px-4 font-sans text-[13px] font-medium tracking-normal text-muted-foreground">{title}</h2>}
      <div className="overflow-hidden rounded-2xl bg-card shadow-card [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:inset-x-4 [&>*+*]:before:top-0 [&>*+*]:before:h-px [&>*+*]:before:bg-border">
        {children}
      </div>
      {footer && <p className="mt-2 px-4 text-[12.5px] leading-relaxed text-muted-foreground">{footer}</p>}
    </section>
  )
}

/** One line of a List: a link, a button or plain content. */
export function Row({
  icon, tone, lead, title, detail, value, children, href, onClick, className, chevron,
}: {
  icon?: IconName
  tone?: Tone
  lead?: React.ReactNode
  title: React.ReactNode
  detail?: React.ReactNode
  value?: React.ReactNode
  children?: React.ReactNode
  href?: string
  onClick?: () => void
  className?: string
  chevron?: boolean
}) {
  const inside = (
    <>
      {lead ?? (icon && <Icon name={icon} tone={tone} size={23} />)}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-medium">{title}</span>
        {detail && <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{detail}</span>}
      </span>
      {value !== undefined && <span className="shrink-0 text-[13.5px] text-muted-foreground">{value}</span>}
      {children}
      {(chevron ?? Boolean(href || onClick)) && <ChevronRight className="-mr-1 size-4 shrink-0 text-muted-foreground/60" />}
    </>
  )
  const base = cn('flex min-h-14 w-full items-center gap-3.5 px-4 py-2.5 text-left', className)
  const active = 'transition-colors duration-100 hover:bg-muted/70 active:bg-muted'
  if (href) return <Link href={href} className={cn(base, active)}>{inside}</Link>
  if (onClick) return <button type="button" onClick={onClick} className={cn(base, active)}>{inside}</button>
  return <div className={base}>{inside}</div>
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl bg-card shadow-card', className)} {...props} />
}

/** Nothing here yet: says what the place is for and offers the first step. */
export function Empty({ icon, tone = 'gray', title, children, action, className }: { icon: IconName; tone?: Tone; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex animate-in-up flex-col items-center px-6 py-16 text-center', className)}>
      <Icon name={icon} tone={tone} size={44} />
      <p className="mt-4 text-[16px] font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-[14px] leading-relaxed text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn('skeleton rounded-xl', className)} />

export function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-card" aria-label="Chargement">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-16 items-center gap-3.5 px-4">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-2/5 rounded-full" />
            <Skeleton className="h-2.5 w-3/5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

type ChipTone = 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'brand'
const CHIPS: Record<ChipTone, string> = {
  gray: 'bg-secondary text-muted-foreground',
  green: 'bg-success/12 text-success',
  amber: 'bg-warning/14 text-warning',
  red: 'bg-destructive/12 text-destructive',
  blue: 'bg-[var(--tone-blue)]/12 text-[var(--tone-blue)]',
  brand: 'bg-accent text-accent-foreground',
}
/** Short state of a thing. */
export function Chip({ tone = 'gray', children, className }: { tone?: ChipTone; children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium', CHIPS[tone], className)}>{children}</span>
}
