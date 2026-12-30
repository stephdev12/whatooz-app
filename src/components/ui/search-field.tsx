'use client'

import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Icon } from './icon'

export function SearchField({ value, onChange, placeholder = 'Rechercher', className }: { value: string; onChange: (value: string) => void; placeholder?: string; className?: string }) {
  return (
    <label className={cn('flex h-10 items-center gap-2 rounded-full bg-card px-3.5 shadow-card ring-ring transition-shadow focus-within:ring-2 max-lg:h-11', className)}>
      <Icon name="search" size={17} className="text-muted-foreground" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground/80 [&::-webkit-search-cancel-button]:hidden" />
      {value && (
        <button type="button" aria-label="Effacer" onClick={() => onChange('')} className="press -mr-1 flex size-6 items-center justify-center rounded-full text-muted-foreground">
          <X className="size-3.5" />
        </button>
      )}
    </label>
  )
}
