'use client'

import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from './input'

/** Password that can be read back before it is sent. */
export function PasswordInput({ className, ...props }: Omit<React.ComponentProps<typeof Input>, 'type'>) {
  const [shown, setShown] = useState(false)
  const Glyph = shown ? EyeOff : Eye
  return (
    <span className="relative block">
      <Input {...props} data-secret="" type={shown ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} className={cn('pr-12', className)} />
      <button
        type="button"
        aria-label={shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        // The field keeps the cursor, and the phone its keyboard
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setShown(!shown)}
        className="press absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
      >
        <Glyph className="size-4.5" />
      </button>
    </span>
  )
}
