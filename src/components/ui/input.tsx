import * as React from 'react'
import { cn } from '@/lib/utils'

export const fieldClass =
  'w-full rounded-xl bg-input px-3.5 text-[14px] text-foreground outline-none ring-1 ring-transparent ring-inset transition-shadow duration-150 placeholder:text-muted-foreground/70 focus:bg-card focus:ring-2 focus:ring-ring disabled:opacity-50 aria-invalid:ring-destructive'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input ref={ref} className={cn(fieldClass, 'h-10 max-lg:h-11', className)} {...props} />
))
Input.displayName = 'Input'
