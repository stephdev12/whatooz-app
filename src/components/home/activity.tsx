'use client'

import { useState } from 'react'
import type { DayActivity } from '@/lib/analytics'
import { Card } from '@/components/ui/page'
import { formatCompact, formatDay, formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

type Metric = 'received' | 'sent' | 'new_contacts' | 'revenue'
const METRICS: { key: Metric; label: string }[] = [
  { key: 'received', label: 'Reçus' },
  { key: 'sent', label: 'Envoyés' },
  { key: 'new_contacts', label: 'Contacts' },
  { key: 'revenue', label: 'Ventes' },
]

interface Props {
  days: DayActivity[]
  totals: Record<Metric, number>
  previous: Record<Metric, number>
  currency: string
}

/** Four figures; the one picked is drawn day by day (week by week over 90 days). */
export function Activity({ days, totals, previous, currency }: Props) {
  const [metric, setMetric] = useState<Metric>('received')
  const [hover, setHover] = useState<number | null>(null)

  const step = days.length > 45 ? 7 : 1
  const bars: { from: string; to: string; value: number }[] = []
  for (let end = days.length; end > 0; end -= step) {
    const slice = days.slice(Math.max(0, end - step), end)
    bars.unshift({ from: slice[0].day, to: slice[slice.length - 1].day, value: slice.reduce((n, d) => n + d[metric], 0) })
  }
  const max = Math.max(...bars.map((b) => b.value), 1)
  const show = (n: number) => (metric === 'revenue' ? formatMoney(n, currency) : formatNumber(n))
  const shown = hover === null ? null : bars[hover]

  return (
    <Card className="p-2 pb-4">
      <div role="tablist" aria-label="Mesure" className="grid grid-cols-2 gap-1 sm:grid-cols-4">
        {METRICS.map(({ key, label }) => {
          const change = previous[key] ? Math.round(((totals[key] - previous[key]) / previous[key]) * 100) : null
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={metric === key}
              onClick={() => setMetric(key)}
              className={cn('press rounded-xl px-4 py-3 text-left', metric === key ? 'bg-muted' : 'hover:bg-muted/60')}
            >
              <span className="block text-[13px] text-muted-foreground">{label}</span>
              <span className="mt-1 flex items-baseline gap-2">
                <span className="font-heading text-[23px] font-semibold tabular-nums tracking-tight">{formatCompact(totals[key])}</span>
                {change !== null && change !== 0 && (
                  <span className={cn('text-[12.5px] font-medium tabular-nums', change > 0 ? 'text-success' : 'text-muted-foreground')}>
                    {change > 0 ? '+' : '−'}
                    {Math.abs(change)} %
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      <div className="px-3 pt-5 sm:px-4">
        <div className="flex h-5 items-center justify-between text-[12.5px] text-muted-foreground" aria-live="polite">
          {shown ? (
            <>
              <span>{shown.from === shown.to ? formatDay(shown.from) : `Du ${formatDay(shown.from)} au ${formatDay(shown.to)}`}</span>
              <span className="font-semibold tabular-nums text-foreground">{show(shown.value)}</span>
            </>
          ) : (
            <span className="ml-auto tabular-nums">max. {show(max === 1 && !bars.some((b) => b.value) ? 0 : max)}</span>
          )}
        </div>
        <div className="mt-2 flex h-40 items-end border-b" onPointerLeave={() => setHover(null)}>
          {bars.map((b, i) => (
            <div key={b.from} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} className="flex h-full flex-1 items-end justify-center overflow-hidden px-px">
              <div
                className={cn('h-full w-full max-w-6 rounded-t-[4px] bg-brand transition-[transform,opacity] duration-500 ease-out', hover !== null && hover !== i && 'opacity-30')}
                style={{ transform: `translateY(${b.value ? 100 - Math.max(2, (b.value / max) * 100) : 100}%)`, transitionDelay: hover === null ? `${Math.min(i * 6, 160)}ms` : '0ms', transitionDuration: hover === null ? undefined : '150ms' }}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[12px] text-muted-foreground">
          <span>{formatDay(days[0].day)}</span>
          <span>Aujourd’hui</span>
        </div>
        <table className="sr-only">
          <caption>{METRICS.find((m) => m.key === metric)!.label}</caption>
          <tbody>
            {bars.map((b) => (
              <tr key={b.from}>
                <th scope="row">{formatDay(b.from)}</th>
                <td>{show(b.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
