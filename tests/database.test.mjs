import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { openDatabase } from './db.mjs'

const OWNER = '00000000-0000-0000-0000-00000000000a'
const AGENT = '00000000-0000-0000-0000-00000000000b'
const STRANGER = '00000000-0000-0000-0000-00000000000c'
let db, org

/** Runs a query as a signed-in browser would. */
async function as(user, sql) {
  await db.exec(`begin; set local role ${user ? 'authenticated' : 'anon'}; set local request.uid='${user ?? ''}'`)
  try {
    const r = await db.query(sql)
    await db.exec('commit')
    return r.rows.length ? r.rows : r.affectedRows
  } catch (e) {
    await db.exec('rollback')
    return e
  }
}
const row = async (sql) => (await db.query(sql)).rows[0]
const balance = async () => Number((await row(`select available_balance b from wallets where organization_id='${org}'`))?.b ?? 0)

async function pendingPayment({ total, asked = total, session, currency = 'XOF' }) {
  const order = (await row(`insert into orders(organization_id,total_amount,currency,status,payment_status) values('${org}',${total},'XOF','PENDING_PAYMENT','PENDING') returning id`)).id
  const tx = (await row(`insert into payment_transactions(organization_id,order_id,provider,provider_transaction_id,amount,currency,status) values('${org}','${order}','saspay','${session}',${asked},'${currency}','pending') returning id`)).id
  return { order, tx }
}
const settle = async (tx, paid) => (await row(`select settle_order_payment('${tx}'${paid === undefined ? '' : `,${paid}`}) r`)).r

before(async () => {
  db = await openDatabase()
  await db.exec(`insert into auth.users(id,email) values('${OWNER}','a@x'),('${AGENT}','b@x'),('${STRANGER}','c@x');
    insert into profiles(user_id,full_name,email) values('${OWNER}','A','a@x'),('${AGENT}','B','b@x'),('${STRANGER}','C','c@x') on conflict do nothing;`)
  org = (await as(OWNER, `select create_organization('Boutique','boutique') id`))[0].id
  await db.exec(`insert into organization_members(organization_id,user_id,role) values('${org}','${AGENT}','AGENT');
    insert into whatsapp_config(organization_id,phone_number_id,waba_id,access_token_encrypted) values('${org}','1','2','secret');
    insert into contacts(organization_id,phone,name) values('${org}','237600','Client');`)
})

test('a full payment credits the wallet once', async () => {
  const start = await balance()
  const { order, tx } = await pendingPayment({ total: 10000, session: 's1' })
  assert.equal(await settle(tx, 10000), 'paid')
  assert.equal(await settle(tx, 10000), 'already_applied')
  assert.equal(await balance(), start + 9750)
  assert.equal((await row(`select payment_status s from orders where id='${order}'`)).s, 'PAID')
})

test('an underpaid order is held for review and credits nothing', async () => {
  const start = await balance()
  const { order, tx } = await pendingPayment({ total: 10000, session: 's2' })
  assert.equal(await settle(tx, 100), 'amount_mismatch')
  const cheap = await pendingPayment({ total: 10000, asked: 100, session: 's3' })
  assert.equal(await settle(cheap.tx, 100), 'amount_mismatch')
  const unknown = await pendingPayment({ total: 10000, session: 's3-unknown' })
  assert.equal(await settle(unknown.tx), 'amount_mismatch')
  assert.equal((await row(`select metadata->>'review_reason' r from payment_transactions where id='${unknown.tx}'`)).r, 'amount_unknown')
  assert.equal(await balance(), start)
  assert.equal((await row(`select payment_status s from orders where id='${order}'`)).s, 'REVIEW')
})

test('an order paid by hand stays paid when a wrong payment arrives later', async () => {
  const start = await balance()
  const { order, tx } = await pendingPayment({ total: 9000, session: 'late' })
  await db.exec(`update orders set status='PAID', payment_status='PAID', payment_provider='cash' where id='${order}'`)
  assert.equal(await settle(tx, 100), 'amount_mismatch')
  assert.equal((await row(`select payment_status s from orders where id='${order}'`)).s, 'PAID')
  assert.equal((await row(`select status s from payment_transactions where id='${tx}'`)).s, 'review')
  assert.equal(await balance(), start)
})

test('one provider session settles one order only', async () => {
  const first = await pendingPayment({ total: 500, session: 'same' })
  assert.equal(await settle(first.tx, 500), 'paid')
  const start = await balance()
  const second = await pendingPayment({ total: 500, session: 'same' }).catch(() => null)
  if (second) assert.equal(await settle(second.tx, 500), 'duplicate_session')
  assert.equal(await balance(), start)
})

test('a withdrawal leaves the balance once, and comes back when refused', async () => {
  const start = await balance()
  const ask = async (amount) => (await row(`select request_withdrawal('${org}',${amount},'237690000000') id`)).id
  const decide = async (id, paid) => (await row(`select settle_withdrawal('${id}',${paid},'ref') r`)).r
  const pending = async () => Number((await row(`select pending_balance b from wallets where organization_id='${org}'`)).b)
  const paid = await ask(1000)
  assert.equal(await balance(), start - 1000)
  assert.equal(await pending(), 1000)
  assert.equal(await decide(paid, true), 'paid')
  assert.equal(await decide(paid, false), 'already_applied')
  assert.equal(await pending(), 0)
  const refused = await ask(500)
  assert.equal(await decide(refused, false), 'refunded')
  assert.equal(await decide(refused, false), 'already_applied')
  assert.equal(await balance(), start - 1000)
  assert.equal(await pending(), 0)
  await assert.rejects(ask(start * 10), /INSUFFICIENT_FUNDS/)
})

test('a plan payment can be kept aside', async () => {
  const plan = (await row(`select id from plans limit 1`))?.id
  assert.ok(plan)
  await db.exec(`insert into subscription_checkouts(session_id,organization_id,plan_id,amount) values('plan-1','${org}','${plan}',15000)`)
  await db.exec(`update subscription_checkouts set status='review', paid_amount=100 where session_id='plan-1'`)
  assert.equal((await row(`select status s from subscription_checkouts where session_id='plan-1'`)).s, 'review')
})

test('a payment under review is credited for what was really paid, once', async () => {
  const start = await balance()
  const { order, tx } = await pendingPayment({ total: 10000, session: 'rev1' })
  assert.equal(await settle(tx, 4000), 'amount_mismatch')
  assert.equal((await row(`select resolve_payment_review('${tx}',true) r`)).r, 'credited')
  assert.equal((await row(`select resolve_payment_review('${tx}',true) r`)).r, 'already_applied')
  assert.equal(await balance(), start + 3900)
  assert.equal((await row(`select payment_status s from orders where id='${order}'`)).s, 'PAID')
  const closed = await pendingPayment({ total: 10000, session: 'rev2' })
  await settle(closed.tx, 1)
  assert.equal((await row(`select resolve_payment_review('${closed.tx}',false) r`)).r, 'closed')
  assert.equal(await balance(), start + 3900)
})

test('the browser cannot write money, or settle it', async () => {
  const start = await balance()
  for (const user of [OWNER, AGENT]) {
    assert.ok((await as(user, `insert into orders(organization_id,total_amount,currency,status) values('${org}',1,'XOF','PAID')`)) instanceof Error)
    assert.ok((await as(user, `insert into payment_transactions(organization_id,provider,amount,status) values('${org}','saspay',1,'paid')`)) instanceof Error)
    const update = await as(user, `update wallets set available_balance=999999 where organization_id='${org}'`)
    assert.ok(update instanceof Error || update === 0)
    assert.ok((await as(user, `select settle_order_payment('${OWNER}')`)) instanceof Error)
    assert.ok((await as(user, `select increment_wallet_balance('${org}',5000)`)) instanceof Error)
    assert.ok((await as(user, `select settle_withdrawal('${OWNER}',false)`)) instanceof Error)
    assert.ok((await as(user, `select resolve_payment_review('${OWNER}',true)`)) instanceof Error)
  }
  assert.equal(await balance(), start)
})

test('nobody can promote themselves', async () => {
  await as(AGENT, `update profiles set platform_role='PLATFORM_ADMIN' where user_id='${AGENT}'`)
  assert.equal((await row(`select platform_role r from profiles where user_id='${AGENT}'`)).r, 'USER')
  await as(AGENT, `update organization_members set role='OWNER' where user_id='${AGENT}'`)
  assert.equal((await row(`select role r from organization_members where user_id='${AGENT}'`)).r, 'AGENT')
})

test('tokens stay on the server, other organizations stay invisible', async () => {
  assert.ok((await as(OWNER, `select access_token_encrypted from whatsapp_config`)) instanceof Error)
  assert.equal((await as(OWNER, `select phone_number_id from whatsapp_config`)).length, 1)
  for (const table of ['contacts', 'conversations', 'messages', 'orders', 'payment_transactions', 'assistant_settings', 'mcp_connections', 'mcp_calls', 'scheduled_messages']) {
    const seen = await as(STRANGER, `select * from ${table}`)
    assert.ok(seen instanceof Error || seen === 0, `${table} is visible to a stranger`)
  }
  for (const table of ['mcp_codes', 'mcp_clients', 'processed_messages', 'rate_limits', 'scheduler_locks', 'verification_codes']) {
    const seen = await as(OWNER, `select * from ${table}`)
    assert.ok(seen instanceof Error || seen === 0, `${table} is readable from the browser`)
  }
})

test('server functions cannot be called from the browser', async () => {
  const { rows } = await db.query(`
    select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
    order by 1`)
  // Each of these checks auth.uid() itself
  const expected = ['create_organization', 'get_user_organizations', 'has_org_role', 'is_platform_admin', 'join_organization_by_code']
  assert.deepEqual(rows.map((r) => r.proname).filter((n) => !expected.includes(n)), [])
})

test('every public table is protected by row security', async () => {
  const { rows } = await db.query(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' and not relrowsecurity`)
  assert.deepEqual(rows, [])
})

test('message statuses never go backwards', async () => {
  const conv = (await row(`insert into conversations(organization_id,contact_phone) values('${org}','237600') returning id`)).id
  await db.exec(`insert into messages(conversation_id,organization_id,direction,message_type,wamid,status) values('${conv}','${org}','outbound','text','w1','sent')`)
  const apply = async (status) => {
    await db.query(`select apply_message_status('1','w1','${status}')`)
    return (await row(`select status s from messages where wamid='w1'`)).s
  }
  assert.equal(await apply('read'), 'read')
  assert.equal(await apply('delivered'), 'read')
})

test('a notice reaches the people concerned, on every device of theirs', async () => {
  await db.exec(`insert into push_devices(user_id,endpoint,p256dh,auth,name) values
    ('${OWNER}','https://fcm.googleapis.com/o1','k','a','Téléphone'),('${OWNER}','https://fcm.googleapis.com/o2','k','a','Ordinateur'),
    ('${AGENT}','https://fcm.googleapis.com/a1','k','a','Téléphone'),('${STRANGER}','https://fcm.googleapis.com/s1','k','a','Téléphone')`)
  const all = `array['OWNER','ADMIN','MANAGER','AGENT','VIEWER']`
  const reached = async (kind, roles = all, only = 'null', except = 'null') =>
    (await db.query(`select endpoint from notice_devices('${org}','${kind}',${roles},${only},${except}) order by 1`)).rows.map((r) => r.endpoint.slice(-2)).join(' ')
  assert.equal(await reached('message'), 'a1 o1 o2', 'the team, nobody else')
  assert.equal(await reached('message', all, `'${AGENT}'`), 'a1', 'the holder alone')
  assert.equal(await reached('message', all, `'${STRANGER}'`), '', 'someone who left hears nothing')
  assert.equal(await reached('turn', all, 'null', `'${OWNER}'`), 'a1', 'not the one who did it')
  assert.equal(await reached('campaign', `array['OWNER','ADMIN','MANAGER']`), 'o1 o2', 'by role')
  await db.exec(`update organization_members set muted_notices='{message}' where organization_id='${org}' and user_id='${OWNER}'`)
  assert.equal(await reached('message'), 'a1')
  assert.equal(await reached('sale'), 'a1 o1 o2', 'the rest still arrives')
})

test('devices stay on the server, a report is read by those it was written for', async () => {
  for (const sql of ['select * from push_devices', `insert into push_devices(user_id,endpoint,p256dh,auth,name) values('${OWNER}','x','k','a','n')`, `select * from notice_devices('${org}','message',array['OWNER'])`])
    assert.match(String((await as(OWNER, sql))?.message), /permission denied/, sql)
  await db.exec(`insert into reports(organization_id,user_id,for_team,source,title,body) values('${org}','${OWNER}',false,'Claude','Privé','x'),('${org}','${OWNER}',true,'Claude','Équipe','x')`)
  const titles = async (user) => { const r = await as(user, 'select title from reports order by title'); return Array.isArray(r) ? r.map((x) => x.title).join(' ') : r }
  assert.equal(await titles(OWNER), 'Privé Équipe')
  assert.equal(await titles(AGENT), 'Équipe')
  assert.equal(await titles(STRANGER), 0)
  assert.equal(await as(AGENT, 'delete from reports'), 0, 'not theirs to delete')
  assert.match(String((await as(AGENT, `insert into reports(organization_id,user_id,source,title,body) values('${org}','${AGENT}','x','x','x')`))?.message), /permission denied/)
  assert.equal(await as(OWNER, 'delete from reports'), 2)
})

test('past messages: one event at a time for a workspace, oldest first, and a cut one is taken again', async () => {
  const other = (await as(STRANGER, `select create_organization('Autre','autre') id`))[0].id
  const add = (o, type, minutes, status = 'received') =>
    row(`insert into meta_webhook_events(organization_id,event_type,payload,status,received_at) values('${o}','${type}','{}','${status}',now()-interval '${minutes} minutes') returning id`).then((r) => r.id)
  const next = async (o) => (await row(`select id from claim_sync_event(${o ? `'${o}'` : ''})`))?.id
  const [second, first, elsewhere] = [await add(org, 'history', 4), await add(org, 'smb_app_state_sync', 5), await add(other, 'history', 1)]
  await add(org, 'order', 9, 'processed')

  assert.equal(await next(org), first, 'oldest first')
  assert.equal(await next(org), undefined, 'the next one waits its turn')
  assert.equal(await next(), elsewhere, 'other workspaces do not wait')
  await db.exec(`update meta_webhook_events set processed_at=now()-interval '2 minutes' where id='${first}'`)
  assert.equal(await next(org), first, 'cut by the server: taken again')
  await db.exec(`delete from meta_webhook_events where id='${first}'`)
  assert.equal(await next(org), second)
  assert.match(String((await as(OWNER, 'select * from claim_sync_event()'))?.message), /permission denied/)
})
