/** Start and end of a calendar event, from "2026-05-04", "2026-05-04T14:30", a timestamp (WhatsApp forms) or "04/05/2026 14h30". */
export function eventSlot(start: string, end: string, minutes: number, timeZone: string) {
  const local = (raw: string) => {
    const text = raw.trim()
    if (/^\d{13}$/.test(text)) return new Date(Number(text)).toISOString().slice(0, 10)
    const fr = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\D+(\d{1,2})\s*[h:]\s*(\d{2})?)?/)
    if (fr) return `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}${fr[4] ? `T${fr[4].padStart(2, '0')}:${fr[5] ?? '00'}` : ''}`
    const iso = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s]+(\d{1,2})\s*[:h]\s*(\d{2})?)?/)
    return iso ? `${iso[1]}${iso[2] ? `T${iso[2].padStart(2, '0')}:${iso[3] ?? '00'}` : ''}` : null
  }
  const from = local(start)
  if (!from) throw new Error(start ? `Date non comprise : ${start}` : 'La date du rendez-vous est vide')
  const add = (stamp: string, m: number, length: number) => new Date(Date.parse(`${stamp}${stamp.length === 10 ? 'T00:00' : ''}:00Z`) + m * 60_000).toISOString().slice(0, length)
  if (from.length === 10) return { start: { date: from }, end: { date: add(from, 1440, 10) } }
  const to = end ? local(end) : null
  return {
    start: { dateTime: `${from}:00`, timeZone },
    end: { dateTime: `${to && to.length > 10 ? to : add(from, minutes, 16)}:00`, timeZone },
  }
}

/** Values typed as text, in the format each Notion column expects. */
export function notionProperties(schema: Record<string, { type: string }>, title: string, values: Record<string, string>) {
  const out: Record<string, unknown> = {}
  const rich = (text: string) => [{ text: { content: text.slice(0, 2000) } }]
  for (const [name, { type }] of Object.entries(schema)) {
    const value = type === 'title' ? title : values[name]?.trim()
    if (!value) continue
    if (type === 'title') out[name] = { title: rich(value) }
    else if (type === 'rich_text') out[name] = { rich_text: rich(value) }
    else if (type === 'number') out[name] = { number: Number(value.replace(/[^\d.,-]/g, '').replace(',', '.')) || 0 }
    else if (type === 'select' || type === 'status') out[name] = { [type]: { name: value } }
    else if (type === 'multi_select') out[name] = { multi_select: value.split(',').map((v) => ({ name: v.trim() })).filter((v) => v.name) }
    else if (type === 'checkbox') out[name] = { checkbox: /^(oui|true|1|x)$/i.test(value) }
    else if (type === 'date') out[name] = { date: { start: /^\d{13}$/.test(value) ? new Date(Number(value)).toISOString().slice(0, 10) : value } }
    else if (['email', 'phone_number', 'url'].includes(type)) out[name] = { [type]: value }
  }
  return out
}

/** Accepts the address of a Notion page as well as its bare id. */
export const notionId = (raw: string) => raw.split('?')[0].replace(/-/g, '').match(/[0-9a-f]{32}(?![0-9a-f])/i)?.[0] ?? raw.trim()
