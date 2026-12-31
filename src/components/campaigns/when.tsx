'use client'

import { Plus, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { formatTime } from '@/lib/format'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { WEEK } from './shared'

export interface When {
  mode: 'now' | 'later' | 'weekly'
  /** Local "2027-01-04T09:00" */
  at: string
  days: string[]
  times: string[]
}

const two = (n: number) => String(n).padStart(2, '0')
export const local = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`

function suggestions() {
  const now = new Date()
  const at = (days: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour)
  const monday = (8 - now.getDay()) % 7 || 7
  return [
    { label: 'Ce soir', date: at(0, 18) },
    { label: 'Demain matin', date: at(1, 9) },
    { label: 'Demain soir', date: at(1, 18) },
    { label: 'Lundi matin', date: at(monday, 9) },
  ].filter((s, i, all) => s.date.getTime() > now.getTime() + 15 * 60_000 && all.findIndex((o) => +o.date === +s.date) === i)
}

export function Schedule({ value, onChange }: { value: When; onChange: (value: When) => void }) {
  const set = (next: Partial<When>) => onChange({ ...value, ...next })
  const [date, time] = value.at.split('T')
  return (
    <div className="space-y-4">
      <Segmented
        label="Moment de l’envoi"
        options={[{ value: 'now', label: 'Maintenant' }, { value: 'later', label: 'Plus tard' }, { value: 'weekly', label: 'Chaque semaine' }]}
        value={value.mode}
        onChange={(mode) => set({ mode, ...(mode === 'later' && !value.at && { at: local(suggestions()[0].date) }) })}
      />
      {value.mode === 'later' && (
        <div className="animate-in-up space-y-3">
          <div className="flex flex-wrap gap-2">
            {suggestions().map((s) => {
              const on = value.at === local(s.date)
              return (
                <button key={s.label} type="button" aria-pressed={on} onClick={() => { play('on'); set({ at: local(s.date) }) }} className={cn('press flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium transition-colors', on ? 'bg-foreground text-background' : 'bg-input hover:bg-secondary')}>
                  {s.label}
                  <span className="font-normal opacity-60">{formatTime(s.date)}</span>
                </button>
              )
            })}
          </div>
          <div className="flex max-w-sm gap-2">
            <Input type="date" aria-label="Date" value={date ?? ''} min={local(new Date()).slice(0, 10)} onChange={(e) => set({ at: `${e.target.value}T${time || '09:00'}` })} />
            <Input type="time" aria-label="Heure" value={time ?? ''} onChange={(e) => set({ at: `${date}T${e.target.value}` })} className="w-36 shrink-0" />
          </div>
        </div>
      )}
      {value.mode === 'weekly' && (
        <div className="animate-in-up space-y-4">
          <div className="flex justify-between gap-1 sm:justify-start sm:gap-2" role="group" aria-label="Jours">
            {WEEK.map(([day, label]) => {
              const on = value.days.includes(day)
              return (
                <button key={day} type="button" aria-pressed={on} aria-label={label} onClick={() => { play(on ? 'off' : 'on'); set({ days: on ? value.days.filter((d) => d !== day) : [...value.days, day] }) }} className={cn('press flex size-11 items-center justify-center rounded-full text-[14px] font-semibold uppercase transition-colors', on ? 'bg-foreground text-background' : 'bg-input text-muted-foreground hover:text-foreground')}>
                  {label[0]}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {value.times.map((t, i) => (
              <span key={i} className="relative flex animate-pop items-center">
                <Input type="time" aria-label={`Heure ${i + 1}`} value={t} onChange={(e) => set({ times: value.times.map((x, j) => (j === i ? e.target.value : x)) })} className={value.times.length > 1 ? 'w-44 pr-10' : 'w-36'} />
                {value.times.length > 1 && (
                  <button type="button" aria-label="Retirer cette heure" onClick={() => set({ times: value.times.filter((_, j) => j !== i) })} className="press absolute right-1.5 flex size-7 items-center justify-center rounded-full bg-input text-muted-foreground"><X className="size-3.5" /></button>
                )}
              </span>
            ))}
            {value.times.length < 4 && (
              <button type="button" onClick={() => set({ times: [...value.times, '18:00'] })} className="press flex h-10 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><Plus className="size-4" />Heure</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
