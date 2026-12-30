'use client'

import { useEffect, useRef, useState } from 'react'
import { Dialog as Base } from '@base-ui/react/dialog'
import { Download, Pause, Play, X } from 'lucide-react'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function AudioPlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  const [length, setLength] = useState(0)
  const [rate, setRate] = useState(1)
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate
  }, [rate])

  if (broken) return <p className="flex items-center gap-2 py-1 text-[13.5px] text-muted-foreground"><Icon name="mic" size={18} /> Message vocal indisponible</p>
  return (
    <div className="flex w-[min(260px,62vw)] items-center gap-3 py-0.5">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
        onTimeUpdate={(e) => {
          setAt(e.currentTarget.currentTime)
          if (!length && Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setAt(0)}
        onError={() => setBroken(true)}
      />
      <button
        type="button"
        aria-label={playing ? 'Pause' : 'Écouter'}
        onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => setBroken(true)))}
        className="press flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
      >
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="size-4 translate-x-px fill-current" />}
      </button>
      <span className="relative h-1 flex-1 rounded-full bg-foreground/12">
        <span className="absolute inset-y-0 left-0 rounded-full bg-foreground/70" style={{ width: `${length ? (at / length) * 100 : 0}%` }} />
        <input
          type="range"
          aria-label="Position"
          min={0}
          max={length || 1}
          step={0.1}
          value={at}
          onChange={(e) => {
            if (audio.current) audio.current.currentTime = Number(e.target.value)
            setAt(Number(e.target.value))
          }}
          className="absolute -inset-y-3 inset-x-0 h-7 w-full cursor-pointer opacity-0"
        />
      </span>
      {playing || rate !== 1 ? (
        <button type="button" aria-label="Vitesse" onClick={() => setRate(rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1)} className="press w-9 rounded-full bg-foreground/8 py-0.5 text-[12px] font-medium tabular-nums">
          {rate === 1.5 ? '1,5' : rate}×
        </button>
      ) : (
        <span className="w-9 text-right text-[12px] tabular-nums text-muted-foreground">{clock(length)}</span>
      )}
    </div>
  )
}

/** Photo in the thread; opens full screen on a click. */
export function Photo({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <p className="flex items-center gap-2 px-3 py-2 text-[13.5px] text-muted-foreground"><Icon name="image" size={18} /> Photo indisponible</p>
  return (
    <Base.Root>
      <Base.Trigger render={<button type="button" aria-label="Agrandir la photo" className={cn('block cursor-zoom-in overflow-hidden', className)} />}>
        <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} className="max-h-80 min-h-24 w-auto max-w-full object-cover" />
      </Base.Trigger>
      <Base.Portal>
        <Base.Backdrop className="fixed inset-0 z-50 bg-black/85 transition-opacity duration-250 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Base.Popup className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none transition-[opacity,transform] duration-250 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:scale-95 data-starting-style:opacity-0">
          <Base.Close render={<button type="button" aria-label="Fermer" className="absolute inset-0 cursor-zoom-out" />} />
          <img src={src} alt={alt} className="pointer-events-none relative max-h-[88dvh] max-w-full rounded-xl object-contain" />
          <div className="absolute right-4 top-4 flex gap-2 text-white">
            <a href={src} download aria-label="Télécharger" className="press flex size-11 items-center justify-center rounded-full bg-white/15 backdrop-blur-md"><Download className="size-5" /></a>
            <Base.Close aria-label="Fermer" className="press flex size-11 items-center justify-center rounded-full bg-white/15 backdrop-blur-md"><X className="size-5" /></Base.Close>
          </div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}

export function FileLine({ src, name }: { src: string; name: string }) {
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="press flex min-w-48 items-center gap-3 rounded-xl py-0.5">
      <Icon name="file" tone="blue" size={28} />
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{name}</span>
      <Download className="size-4 text-muted-foreground" />
    </a>
  )
}
