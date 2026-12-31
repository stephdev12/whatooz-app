import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePrice } from '../src/lib/commerce/price.ts'

test('catalog prices are read right in every notation', () => {
  const cases = {
    '25 000,00 F CFA': 25000, '25\u202f000\u00a0F\u202fCFA': 25000, 'XOF25,000': 25000, 'XOF 25.000': 25000, '25 000 F.CFA': 25000,
    '$1,234.50': 1234.5, '1.234,50 €': 1234.5, '€12,5': 12.5, '1,234,567': 1234567, '1.234.567,89 €': 1234567.89, "CHF 1'200.00": 1200, 9000: 9000, '': 0,
  }
  for (const [text, value] of Object.entries(cases)) assert.equal(parsePrice(text), value, text)
  assert.equal(parsePrice(null), 0)
})
