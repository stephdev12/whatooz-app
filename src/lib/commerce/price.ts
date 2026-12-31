/**
 * Meta writes prices the way the catalog's owner reads them: "$1,234.50", "25 000,00 F CFA",
 * "XOF25,000". The last separator is a decimal one only when one or two digits follow it.
 */
export function parsePrice(raw: unknown): number {
  const run = String(raw ?? '').match(/\d[\d\s.,'’]*/)?.[0].replace(/[\s'’]/g, '').replace(/[.,]+$/, '')
  if (!run) return 0
  const last = Math.max(run.lastIndexOf('.'), run.lastIndexOf(','))
  const after = last < 0 ? 0 : run.length - last - 1
  const digits = (s: string) => s.replace(/\D/g, '')
  return after === 1 || after === 2 ? Number(`${digits(run.slice(0, last))}.${run.slice(last + 1)}`) : Number(digits(run))
}
