'use client'

import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'

export interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  className?: string
  ariaLabel?: string
}

export function Switch({ checked, onCheckedChange, disabled, className, ariaLabel = 'Activer' }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        play(checked ? 'off' : 'on')
        onCheckedChange(!checked)
      }}
      className={cn(
        'group relative inline-flex h-[26px] w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200',
        // The visible switch is small, the touch area is not
        'after:absolute after:-inset-2.5',
        checked ? 'bg-[#34c759]' : 'bg-foreground/15',
        disabled && 'opacity-40',
        className
      )}
    >
      <span
        className={cn(
          'block h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.2)] transition-[transform,width] duration-200 ease-out group-active:w-[26px]',
          checked && 'translate-x-[18px] group-active:translate-x-[14px]'
        )}
      />
    </button>
  )
}
