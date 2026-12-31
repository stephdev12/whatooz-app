import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { collectedAmount, getCheckoutStatus } from '../src/lib/payments/saspay-api.ts'

const asked = { amount: 10000, currency: 'XOF' }
const rates = [{ from_currency: 'XOF', to_currency: 'USD', rate: '0.00160000' }]
process.env.SASPAY_API_KEY = 'sk_test_x'
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

/** Answers like the documented API: the status carries no amount, the transaction does. */
function saspay({ status = 'PAID', transaction, verify = 200, rateList = rates }) {
  globalThis.fetch = async (url) => {
    const reply = (data, code = 200) => new Response(JSON.stringify(code < 300 ? { success: true, data } : { success: false, error: { message: 'non' } }), { status: code })
    if (String(url).endsWith('/status/')) return reply({ status, transaction_id: status === 'PAID' ? 'tx' : null })
    if (String(url).endsWith('/verify/')) return reply({ status: 'SUCCESS', flow_direction: 'INBOUND', ...transaction }, verify)
    return reply({ results: rateList })
  }
}

test('the amount is the one collected, whatever the currency of the payer', () => {
  assert.equal(collectedAmount({ requested_amount: '10000.00', currency: 'XOF' }, asked), 10000)
  assert.equal(collectedAmount({ requested_amount: '100.00', currency: 'XOF' }, asked), 100)
  assert.equal(collectedAmount({ requested_amount: '10000.00', currency: 'XAF' }, asked), 10000)
  assert.equal(collectedAmount({ requested_amount: '15.90', currency: 'USD' }, asked, rates), 10000)
  assert.equal(collectedAmount({ requested_amount: '8.00', currency: 'USD' }, asked, rates), 5000)
})

test('an amount that cannot be read is never taken for a full payment', () => {
  assert.equal(collectedAmount({ requested_amount: null, currency: 'XOF' }, asked), null)
  assert.equal(collectedAmount({ requested_amount: '10000', currency: '' }, asked), null)
  assert.equal(collectedAmount({ requested_amount: '16', currency: 'USD' }, asked, []), null)
})

test('a paid checkout is read from its transaction', async () => {
  saspay({ transaction: { requested_amount: '2500.00', currency: 'XOF' } })
  assert.deepEqual(await getCheckoutStatus('s', asked), { status: 'paid', transactionId: 'tx', amount: 2500 })
  saspay({ transaction: { requested_amount: '16.00', currency: 'USD' } })
  assert.equal((await getCheckoutStatus('s', asked)).amount, 10000)
  saspay({ transaction: { requested_amount: '10000', currency: 'XOF', status: 'PENDING' } })
  assert.equal((await getCheckoutStatus('s', asked)).amount, null)
  saspay({ status: 'EXPIRED' })
  assert.equal((await getCheckoutStatus('s', asked)).status, 'failed')
})

test('a refused check goes to a person, an outage is retried', async () => {
  saspay({ verify: 404 })
  assert.deepEqual(await getCheckoutStatus('s', asked), { status: 'paid', transactionId: 'tx', amount: null })
  saspay({ verify: 503 })
  await assert.rejects(getCheckoutStatus('s', asked))
})
