export interface Row { name: string; phone: string; email: string }

/** Two files people really have: contacts from a phone (.vcf), a table (.csv). */
export function parseContacts(text: string): Row[] {
  return /BEGIN:VCARD/i.test(text) ? fromVcf(text) : fromCsv(text)
}

const decode = (value: string, quoted: boolean) => {
  if (!quoted) return value
  try {
    return decodeURIComponent(value.replace(/%/g, '%25').replace(/=([0-9A-F]{2})/gi, '%$1').replace(/=$/, ''))
  } catch {
    return value
  }
}

function fromVcf(text: string): Row[] {
  const out: Row[] = []
  // Long lines are cut: the rest starts with a space, or follows a final "="
  const lines = text.replace(/=\r?\n(?=[=\w])/g, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  let name = ''
  let email = ''
  let phones: string[] = []
  for (const line of lines) {
    const at = line.indexOf(':')
    const [key, ...options] = line.slice(0, at).toUpperCase().replace(/^ITEM\d+\./, '').split(';')
    const value = decode(line.slice(at + 1), options.some((o) => o.includes('QUOTED-PRINTABLE'))).replace(/\\([,;])/g, '$1').trim()
    if (key === 'BEGIN') [name, email, phones] = ['', '', []]
    else if (key === 'FN') name = value
    else if (key === 'N' && !name) name = value.split(';').slice(0, 2).reverse().filter(Boolean).join(' ')
    else if (key === 'TEL') phones.push(value.replace(/^tel:/i, ''))
    else if (key === 'EMAIL') email ||= value
    else if (key === 'END') for (const phone of new Set(phones)) out.push({ name, phone, email })
  }
  return out
}

function table(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0]
  const separator = [';', '\t', ','].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a))
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') cell += text[++i]
      else quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === separator || ch === '\n') {
      rows[rows.length - 1].push(cell.trim())
      cell = ''
      if (ch === '\n') rows.push([])
    } else if (ch !== '\r') cell += ch
  }
  rows[rows.length - 1].push(cell.trim())
  return rows.filter((r) => r.some(Boolean))
}

const digits = (v?: string) => (v ?? '').replace(/\D/g, '').length
function fromCsv(text: string): Row[] {
  const rows = table(text.replace(/^\ufeff/, ''))
  if (!rows.length) return []
  const head = rows[0].map((h) => h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
  const find = (re: RegExp) => head.findIndex((h) => re.test(h))
  const hasHead = !rows[0].some((c) => digits(c) >= 8)
  const body = hasHead ? rows.slice(1) : rows
  let phone = hasHead ? find(/tel|phone|numero|mobile|whatsapp|portable/) : -1
  // No clear title: the column where numbers are
  if (phone < 0) phone = (body[0] ?? []).findIndex((c) => digits(c) >= 8)
  if (phone < 0) return []
  const first = find(/prenom|first|given/)
  let last = find(/^(nom|name|full name|nom complet|client|contact|last name|family name)\b/)
  if (last < 0 && first < 0) last = (body[0] ?? []).findIndex((c, i) => i !== phone && /\p{L}/u.test(c) && !c.includes('@'))
  const email = hasHead ? find(/mail/) : (body[0] ?? []).findIndex((c) => /@/.test(c))
  return body.map((r) => ({ phone: r[phone] ?? '', name: [r[first], r[last]].filter(Boolean).join(' '), email: r[email] ?? '' })).filter((r) => digits(r.phone))
}

/** Written the way WhatsApp wants it: with the country code, only digits. */
export function international(phone: string, code: string) {
  const plain = phone.replace(/[^\d+]/g, '')
  if (plain.startsWith('+')) return plain.slice(1)
  if (plain.startsWith('00')) return plain.slice(2)
  // Local numbers have at most ten digits
  return plain.length <= 10 && !(code && plain.startsWith(code) && plain.length > 9 + 1) ? `${code}${plain.replace(/^0/, '')}` : plain
}
