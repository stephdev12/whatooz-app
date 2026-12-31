import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { afterEach, test } from 'node:test'
import { GET, POST } from '../src/app/api/webhooks/saspay/route.ts'
import { siteUrl } from '../src/lib/site.ts'

afterEach(() => {
  delete process.env.SASPAY_WEBHOOK_SECRET
  delete process.env.NEXT_PUBLIC_SITE_URL
})
const call = async (body, headers) => (await POST(new Request('https://x.test/api/webhooks/saspay', { method: 'POST', body, headers }))).status

test('SasPay can check the address before it gives its signing key', async () => {
  assert.equal(GET().status, 200)
  assert.equal(await call(''), 200)
  assert.equal(await call('{"event":"webhook.test","data":{}}'), 200)
  assert.equal(await call('{"event":"transaction.success","data":{}}'), 200)
})

test('once the key is known, payment news without a valid signature is refused', async () => {
  process.env.SASPAY_WEBHOOK_SECRET = 'key'
  const body = '{"event":"transaction.success","data":{}}'
  const now = String(Math.floor(Date.now() / 1000))
  const sign = (key, at) => ({ 'x-webhook-timestamp': at, 'x-webhook-signature': createHmac('sha256', key).update(`${at}.${body}`).digest('hex') })
  assert.equal(await call(body), 403)
  assert.equal(await call(body, sign('other', now)), 403)
  assert.equal(await call(body, sign('key', String(now - 600))), 403)
})

test('addresses given to other services never go through the redirect', () => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://whatooz.space/'
  assert.equal(siteUrl(), 'https://www.whatooz.space')
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.whatooz.space'
  assert.equal(siteUrl(), 'https://www.whatooz.space')
  process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000'
  assert.equal(siteUrl(), 'http://localhost:3000')
})
