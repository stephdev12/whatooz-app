'use client'

import * as React from 'react'
import { Menu as Base } from '@base-ui/react/menu'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Opens from the button that called it. */
export function Menu({ trigger, children, align = 'end', side = 'bottom', className, finalFocus }: { trigger: React.ReactElement; children: React.ReactNode; align?: 'start' | 'center' | 'end'; side?: 'top' | 'bottom' | 'right' | 'left'; className?: string; finalFocus?: React.RefObject<HTMLElement | null> }) {
  return (
    <Base.Root modal={false}>
      <Base.Trigger render={trigger} />
      <Base.Portal>
        <Base.Positioner align={align} side={side} sideOffset={6} className="z-50 outline-none">
          <Base.Popup
            finalFocus={finalFocus}
            className={cn(
              'max-h-[min(420px,var(--available-height))] min-w-48 origin-[var(--transform-origin)] overflow-y-auto rounded-2xl bg-popover p-1.5 shadow-float outline-none',
              'transition-[opacity,transform] duration-180 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:scale-95 data-starting-style:opacity-0',
              className
            )}
          >
            {children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  )
}

const item =
  'flex w-full cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[13.5px] outline-none data-highlighted:bg-muted data-disabled:opacity-45 max-lg:py-2.5'

export function MenuItem({ danger, checked, className, children, ...props }: React.ComponentProps<typeof Base.Item> & { danger?: boolean; checked?: boolean }) {
  return (
    <Base.Item className={cn(item, danger && 'text-destructive', className as string)} {...props}>
      {children}
      {checked && <Check className="ml-auto size-4 text-brand" />}
    </Base.Item>
  )
}

export const MenuSeparator = () => <Base.Separator className="mx-2 my-1.5 h-px bg-border" />
export const MenuLabel = ({ children }: { children: React.ReactNode }) => <p className="px-2.5 pb-1 pt-1.5 text-[12px] text-muted-foreground">{children}</p>
