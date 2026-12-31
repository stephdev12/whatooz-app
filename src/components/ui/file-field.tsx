'use client'

import { useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { useOrganization } from '@/hooks/use-organization'
import { acceptFor, type FileFamily } from '@/lib/files'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { uploadFile } from '@/lib/upload'
import { cn } from '@/lib/utils'
import { Icon, type IconName } from './icon'

const HINT: Record<FileFamily, { icon: IconName; text: string }> = {
  image: { icon: 'image', text: 'Choisir une photo' },
  video: { icon: 'video', text: 'Choisir une vidéo MP4' },
  audio: { icon: 'mic', text: 'Choisir un audio' },
  document: { icon: 'file', text: 'Choisir un document' },
}

/** One file: click, drop or paste. Gives back its public address. */
export function FileField({ kind, value, onChange, className }: { kind: FileFamily; value?: string | null; onChange: (url: string, name?: string) => void; className?: string }) {
  const { activeOrganization } = useOrganization()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [name, setName] = useState('')

  const take = async (file?: File | null) => {
    if (!file || !activeOrganization) return
    setBusy(true)
    try {
      const { url, name } = await uploadFile(file, activeOrganization.id)
      setName(name)
      onChange(url, name)
      play('drop')
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div
      className={cn('relative', className)}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void take(e.dataTransfer.files[0])
      }}
      onPaste={(e) => void take(e.clipboardData.files[0])}
    >
      <input ref={input} type="file" accept={acceptFor(kind)} className="sr-only" tabIndex={-1} onChange={(e) => void take(e.target.files?.[0])} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className={cn(
          'press flex w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-input text-[14px] text-muted-foreground ring-1 ring-inset ring-transparent transition-shadow hover:text-foreground',
          over && 'ring-2 ring-ring',
          value && (kind === 'image' || kind === 'video') ? 'max-h-56' : 'h-24'
        )}
      >
        {busy ? (
          <Loader2 className="size-5 animate-spin" />
        ) : value && kind === 'image' ? (
          <img src={value} alt="" className="max-h-56 w-full object-cover" />
        ) : value && kind === 'video' ? (
          <video src={value} muted playsInline preload="metadata" className="max-h-56 w-full object-cover" />
        ) : (
          <>
            <Icon name={HINT[kind].icon} size={22} />
            <span className="truncate">{value ? name || decodeURIComponent(value.split('/').pop() ?? 'Fichier') : HINT[kind].text}</span>
          </>
        )}
      </button>
      {value && !busy && (
        <button type="button" aria-label="Retirer" onClick={() => onChange('')} className="press absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
          <X className="size-4" />
        </button>
      )}
    </div>
  )
}
