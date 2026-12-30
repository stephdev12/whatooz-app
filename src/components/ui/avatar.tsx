import { cn } from '@/lib/utils'

const TONES = ['blue', 'orange', 'green', 'rose', 'violet', 'amber', 'sky', 'teal']

const initials = (name: string) => {
  const words = name.replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).filter(Boolean)
  return words.length ? (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase() : '#'
}

/** Initials on a soft colour that stays the same for the same person. */
export function Avatar({ name, src, size = 40, className }: { name?: string | null; src?: string | null; size?: number; className?: string }) {
  const label = name || '?'
  const tone = TONES[[...label].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
  if (src) return <img src={src} alt="" width={size} height={size} className={cn('shrink-0 rounded-full object-cover', className)} style={{ width: size, height: size }} />
  return (
    <span
      aria-hidden
      className={cn('flex shrink-0 select-none items-center justify-center rounded-full font-semibold', className)}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        color: `color-mix(in oklab, var(--tone-${tone}) 78%, var(--foreground))`,
        background: `color-mix(in oklab, var(--tone-${tone}) 16%, var(--card))`,
      }}
    >
      {initials(label)}
    </span>
  )
}
