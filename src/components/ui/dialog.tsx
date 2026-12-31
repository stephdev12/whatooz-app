'use client'

import * as React from 'react'
import { Dialog as Base } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { buttonClass } from './button'

const backdrop = 'fixed inset-0 z-50 bg-black/25 transition-opacity duration-250 data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:opacity-0 dark:bg-black/55'

const Close = ({ className }: { className?: string }) => (
  <Base.Close aria-label="Fermer" className={buttonClass('ghost', 'icon-sm', cn('bg-secondary/60', className))}>
    <X className="size-4" />
  </Base.Close>
)

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
  footer?: React.ReactNode
  className?: string
}

const Head = ({ title, description }: Pick<Props, 'title' | 'description'>) => (
  <div className="flex items-start justify-between gap-4 px-5 pb-1 pt-5">
    <div>
      <Base.Title className="font-heading text-[17px] font-semibold tracking-tight">{title}</Base.Title>
      {description && <Base.Description className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{description}</Base.Description>}
    </div>
    <Close className="-mr-1.5 -mt-1" />
  </div>
)

/** Centred on a computer, rises from the bottom on a phone. */
export function Dialog({ open, onOpenChange, title, description, children, footer, className }: Props) {
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Portal>
        <Base.Backdrop className={backdrop} />
        <Base.Popup
          className={cn(
            'fixed z-50 flex max-h-[min(86dvh,760px)] w-full flex-col overflow-hidden bg-popover shadow-float outline-none',
            'left-1/2 top-1/2 max-w-md -translate-x-1/2 -translate-y-1/2 rounded-3xl transition-[opacity,transform] duration-250 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:scale-[0.96] data-starting-style:opacity-0',
            'max-sm:inset-x-0 max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)] max-sm:duration-400 max-sm:ease-drawer max-sm:data-ending-style:translate-y-full max-sm:data-ending-style:scale-100 max-sm:data-ending-style:opacity-100 max-sm:data-ending-style:duration-250 max-sm:data-starting-style:translate-y-full max-sm:data-starting-style:scale-100 max-sm:data-starting-style:opacity-100',
            className
          )}
        >
          <Head title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 px-5 pb-5 pt-1">{footer}</div>}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}

/** Slides from the right on a computer, from the bottom on a phone. */
export function Sheet({ open, onOpenChange, title, description, children, footer, className }: Props) {
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Portal>
        <Base.Backdrop className={backdrop} />
        <Base.Popup
          className={cn(
            'fixed z-50 flex flex-col overflow-hidden bg-popover shadow-float outline-none transition-transform duration-400 ease-drawer data-ending-style:duration-250',
            'inset-y-3 right-3 w-[min(440px,calc(100vw-24px))] rounded-3xl data-ending-style:translate-x-[calc(100%+16px)] data-starting-style:translate-x-[calc(100%+16px)]',
            'max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:max-h-[90dvh] max-sm:w-full max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)] max-sm:data-ending-style:translate-x-0 max-sm:data-ending-style:translate-y-full max-sm:data-starting-style:translate-x-0 max-sm:data-starting-style:translate-y-full',
            className
          )}
        >
          <Head title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t px-5 py-4">{footer}</div>}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}

/** Question before something that cannot be undone. */
export function Confirm({
  open, onOpenChange, title, description, action, onConfirm, loading, danger = true,
}: Omit<Props, 'children' | 'footer' | 'className'> & { action: string; onConfirm: () => void; loading?: boolean; danger?: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      className="max-w-sm"
      footer={
        <>
          <button type="button" className={buttonClass('secondary')} onClick={() => onOpenChange(false)}>
            Annuler
          </button>
          <button type="button" disabled={loading} className={buttonClass(danger ? 'destructive' : 'default')} onClick={onConfirm}>
            {action}
          </button>
        </>
      }
    />
  )
}
