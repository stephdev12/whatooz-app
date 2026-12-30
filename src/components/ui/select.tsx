import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fieldClass } from './input'

/** The system's own picker: the best one on a phone. */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { onValueChange?: (value: string) => void }>(
  ({ className, onValueChange, onChange, children, ...props }, ref) => (
    <span className={cn('relative block', className)}>
      <select
        ref={ref}
        className={cn(fieldClass, 'h-10 appearance-none pr-9 max-lg:h-11')}
        onChange={(e) => {
          onChange?.(e)
          onValueChange?.(e.target.value)
        }}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
)
Select.displayName = 'Select'
