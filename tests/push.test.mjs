import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost'
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test'
const { isPushService, pushKeys } = await import('../src/lib/push/send.ts')
const { KINDS, NOTICE_KINDS, rolesFor } = await import('../src/lib/push/kinds.ts')

test('the server only calls the push services of browsers', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Qx', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(isPushService(ok), ok)
  for (const no of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://169.254.169.254/latest', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://xpush.apple.com.evil/x', 'https://notgoogleapis.com/x', 'https://a@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'x', '']) assert.ok(!isPushService(no), no)
})

test('one private key is enough to identify Whatooz', () => {
  assert.equal(pushKeys(), null)
  const pair = crypto.createECDH('prime256v1')
  pair.generateKeys()
  process.env.VAPID_PRIVATE_KEY = pair.getPrivateKey().toString('base64url')
  assert.equal(pushKeys().publicKey, pair.getPublicKey().toString('base64url'))
  delete process.env.VAPID_PRIVATE_KEY
})

test('each notice goes to roles that can act on it', () => {
  assert.ok(NOTICE_KINDS.every((k) => rolesFor(k).includes('OWNER')))
  assert.deepEqual(rolesFor('campaign'), ['OWNER', 'ADMIN', 'MANAGER'])
  assert.ok(!rolesFor('message').includes('VIEWER'))
  assert.equal(KINDS.report.minRole, 'VIEWER')
})
