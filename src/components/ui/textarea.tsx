import * as React from 'react'
import { cn } from '@/lib/utils'
import { fieldClass } from './input'

/** Grows with its content. */
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(fieldClass, 'field-sizing-content min-h-20 resize-none py-2.5 leading-relaxed', className)} {...props} />
))
Textarea.displayName = 'Textarea'
