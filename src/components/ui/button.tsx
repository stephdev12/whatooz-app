import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type Variant = 'default' | 'secondary' | 'ghost' | 'outline' | 'destructive' | 'brand' | 'link'
type Size = 'default' | 'sm' | 'lg' | 'icon' | 'icon-sm'

const VARIANTS: Record<Variant, string> = {
  default: 'bg-primary text-primary-foreground hover:opacity-85',
  brand: 'bg-brand text-white hover:opacity-90',
  secondary: 'bg-secondary text-foreground hover:bg-secondary/70',
  ghost: 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground',
  outline: 'bg-card text-foreground ring-1 ring-border ring-inset hover:bg-muted',
  destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/15',
  link: 'text-foreground underline-offset-4 hover:underline',
}
const SIZES: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-3 text-[13px] max-lg:h-9',
  default: 'h-9 gap-2 px-4 text-[13.5px] max-lg:h-11',
  lg: 'h-11 gap-2 px-5 text-[15px]',
  icon: 'size-9 max-lg:size-11',
  'icon-sm': 'size-8 max-lg:size-9',
}

export const buttonClass = (variant: Variant = 'default', size: Size = 'default', className?: string) =>
  cn(
    'press inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-full font-medium',
    'disabled:pointer-events-none disabled:opacity-45',
    VARIANTS[variant],
    SIZES[size],
    className
  )

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  /** Keeps the width and shows a spinner */
  loading?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, disabled, children, type = 'button', ...props }, ref) => (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={buttonClass(variant, size, cn('relative', className))} {...props}>
      {loading && <Loader2 className="absolute size-4 animate-spin" />}
      <span className={cn('contents', loading && 'invisible')}>{children}</span>
    </button>
  )
)
Button.displayName = 'Button'
