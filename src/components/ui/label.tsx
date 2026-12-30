import * as React from 'react'
import { cn } from '@/lib/utils'

export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(({ className, ...props }, ref) => (
  <label ref={ref} className={cn('text-[13px] font-medium text-foreground', className)} {...props} />
))
Label.displayName = 'Label'

/** Label, control and hint in one block. */
export function Field({ label, hint, error, children, className }: { label?: React.ReactNode; hint?: React.ReactNode; error?: string | null; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      {label && <span className="text-[13px] font-medium">{label}</span>}
      {children}
      {error ? <span className="text-[12.5px] text-destructive">{error}</span> : hint && <span className="text-[12.5px] leading-snug text-muted-foreground">{hint}</span>}
    </label>
  )
}
