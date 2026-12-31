const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 })

export const formatNumber = (n: number) => number.format(n)
export const formatCompact = (n: number) => (Math.abs(n) >= 100_000 ? compact.format(n) : number.format(n))
export const currencyLabel = (code?: string | null) => (code === 'XOF' || code === 'XAF' || !code ? 'FCFA' : code)
export const formatMoney = (n: number, currency?: string | null) => `${number.format(n)} ${currencyLabel(currency)}`
export const plural = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n > 1 ? many : one}`

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' })
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const dayMonthYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

export const formatTime = (d: string | Date) => time.format(new Date(d))
export const formatDay = (d: string | Date) => {
  const date = new Date(d)
  return (date.getFullYear() === new Date().getFullYear() ? dayMonth : dayMonthYear).format(date)
}
export const formatDateTime = (d: string | Date) => `${formatDay(d)} à ${formatTime(d)}`

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const daysAgo = (d: Date) => Math.round((dayStart(new Date()) - dayStart(d)) / 86_400_000)

/** Time today, then "Hier", the weekday, the date. */
export function formatWhen(d?: string | Date | null) {
  if (!d) return ''
  const date = new Date(d)
  const n = daysAgo(date)
  if (n <= 0) return time.format(date)
  if (n === 1) return 'Hier'
  return n < 7 ? weekday.format(date) : formatDay(date)
}

export function formatDaySeparator(d: string | Date) {
  const date = new Date(d)
  const n = daysAgo(date)
  if (n <= 0) return 'Aujourd’hui'
  if (n === 1) return 'Hier'
  const label = n < 7 ? longDay.format(date) : formatDay(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Someone who hides their number behind a username: WhatsApp gives an id such as "CM.13491208655" */
export const isUserId = (address?: string | null) => /^[A-Z]{2}\.[A-Za-z0-9.]{4,}$/.test(address ?? '')

/** What identifies a customer: digits of a number, or their WhatsApp id as it is */
export const addressOf = (raw?: string | null) => (isUserId(raw) ? raw! : (raw ?? '').replace(/\D/g, ''))

/** 237690001122 → +237 690 00 11 22 */
export function formatPhone(raw?: string | null) {
  if (isUserId(raw)) return 'Numéro masqué'
  const digits = (raw ?? '').replace(/\D/g, '')
  if (digits.length < 8) return raw ?? ''
  const code = digits.match(/^(33|1|2\d\d|3[0-24-9]\d?|4\d)/)?.[0] ?? ''
  const rest = digits.slice(code.length)
  const head = rest.length % 2 ? rest.slice(0, 3) : rest.slice(0, 2)
  return `+${code} ${head} ${rest.slice(head.length).replace(/(\d{2})(?=\d)/g, '$1 ')}`.trim()
}
