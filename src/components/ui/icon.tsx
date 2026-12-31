import type { IconName } from '@/components/icons/solar'
import { cn } from '@/lib/utils'

export type { IconName }
export type Tone = 'blue' | 'orange' | 'green' | 'rose' | 'violet' | 'amber' | 'sky' | 'teal' | 'gray'

/** Two-tone icon. With a tone it is coloured, without one it follows the text. */
export function Icon({ name, tone, size = 20, className }: { name: IconName; tone?: Tone; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} aria-hidden className={cn('shrink-0', tone && `tone-${tone}`, className)}>
      <use href={`/solar.svg#${name}`} />
    </svg>
  )
}
