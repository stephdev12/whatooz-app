import { formatPhone } from './format'

/** Written the way WhatsApp wants it: with the country code, only digits. */
export function international(phone: string, code: string) {
  const plain = phone.replace(/[^\d+]/g, '')
  if (plain.startsWith('+')) return plain.slice(1)
  if (plain.startsWith('00')) return plain.slice(2)
  // Local numbers have at most ten digits
  return plain.length <= 10 && !(code && plain.startsWith(code) && plain.length > 10) ? `${code}${plain.replace(/^0/, '')}` : plain
}

/** Country code of a number written in full: "+237 6 90 00 11 22" gives 237 */
export const countryCode = (phone?: string | null) => formatPhone(phone).match(/^\+(\d+) /)?.[1] ?? ''
