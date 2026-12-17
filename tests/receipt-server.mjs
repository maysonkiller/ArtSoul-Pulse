// SQLite and real Web Crypto, without a network or any caller credentials.
// A synthetic key is a stand-in for the signed receipt, not a test of AlarmKit.
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDB } from './db.mjs'

const source = name => readFileSync(new URL('../worker/' + name, import.meta.url), 'utf8')
const moduleText = ['const labels={}',source('receipt.js'),source('index.js'),
  'export {receiptAPI, receiptFor, sweepReceipts, HOME}'].join('\n')
const {receiptAPI, receiptFor, sweepReceipts, HOME} = await import(
  'data:text/javascript;base64,' + Buffer.from(moduleText).toString('base64'))
const host = new URL(HOME).hostname
const owner = 'test-owner', other = 'test-other'
const min = 60000, start = Date.UTC(2026, 11, 17, 20, 30)
const wake = start + 450 * min, check = start + 13000
const hex = raw => Buffer.from(raw).toString('hex')

async function device() {
  const keys = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])
  const raw = await crypto.subtle.exportKey('raw', keys.publicKey)
  const code = hex(await crypto.subtle.digest('SHA-256',raw)).slice(0,8)
  const sign = async ({ticket,at}, {offset=60,checked=check,domain=host}={}) => {
    const fields = [ticket, at, offset, checked, hex(raw)]
    const bytes = Buffer.from(['v1',domain,...fields].join('|'))
    const sig = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,bytes)
    return [...fields,hex(sig)].join('.')
  }
  return {code,sign}
}

function setup(t) {
  const db = makeDB()
  t.after(() => db.close())
  async function add({user=owner,kind='alarm',status='received',expires=start+30*min}={}) {
    const id = crypto.randomUUID()
    await db.prepare(`INSERT INTO pulse_tasks(id,owner,kind,status,created,expires,payload)
      VALUES (?,?,?,?,?,?,'')`).bind(id,user,kind,status,start,expires).run()
    return id
  }
  async function post(name,data,status=200,{user=owner,now=check,store=db}={}) {
    const response = await receiptAPI('/api/'+name,data,store,user,now)
    assert.equal(response.status,status)
    assert.match(response.headers.get('cache-control'), /no-store/)
    return response.json()
  }
  const issue = (id,at=wake,now=start,user=owner) => post('ticket',{id,at},200,{user,now})
  const receive = (proof,code,status=200,args) =>
    post('receipt',code===undefined ? {proof} : {proof,code},status,args)
  const count = table => db.prepare('SELECT count(*) AS n FROM ' + table).first('n')
  const task = id => db.prepare('SELECT status,payload FROM pulse_tasks WHERE id=?').bind(id).first()
  return {db,add,post,issue,receive,count,task}
}

test('ticket only for an accepted, current alarm of the authenticated owner', async t => {
  const {add,post,issue} = setup(t)
  const id = await add()
  for (const data of [{id}, {id,at:wake,owner}, {id,at:String(wake)}, {id,at:start},
                      {id,at:wake+1}, {id,at:start+367*1440*min}, {id:'x',at:wake}])
    await post('ticket',data,400,{now:start})
  await post('ticket',{id,at:wake},401,{user:''})
  await post('ticket',{id,at:wake},409,{user:other})
  for (const opts of [{kind:'note'},{user:other},{status:'pending'},{status:'dismissed'},
                      {status:'scheduled'},{expires:start}])
    await post('ticket',{id:await add(opts),at:wake},409)
  const ticket = await issue(id)
  assert.match(ticket.ticket, /^[0-9a-f-]{36}$/)
  assert.equal(ticket.expires, start+10*min)
  assert.deepEqual(await issue(id,wake,start+min),ticket)
  assert.equal((await issue(await add({expires:start+2*min}))).expires,start+2*min)
  assert.equal((await issue(await add(),start+min)).expires,start+min)
})

test('verified pairing, idempotent commit and expiry independent of the ticket lifetime', async t => {
  const {add,db,issue,receive,post,task,count} = setup(t)
  const id = await add(), ticket = await issue(id)
  const phone = await device(), proof = await phone.sign(ticket)
  const observed = {at:wake,offset:60,checked:check}
  assert.deepEqual(await receive(proof),{pair:true})
  const wrong = phone.code === '00000000' ? '00000001' : '00000000'
  await receive(proof,wrong,403)
  assert.equal(await count('pulse_alarm_keys'),0)
  assert.equal(await receiptFor(db,owner,id,check),null)
  assert.equal((await task(id)).status,'received')
  const replies = await Promise.all([receive(proof,phone.code), receive(proof,phone.code)])
  for (const reply of replies) assert.deepEqual(reply,{ok:true,id,...observed})
  assert.deepEqual(await receive(proof),replies[0])
  assert.deepEqual(await receiptFor(db,owner,id,check),observed)
  assert.equal(await receiptFor(db,other,id,check),null)
  assert.deepEqual(await task(id),{status:'scheduled',payload:''})
  await post('ticket',{id,at:wake+min},409)
  await receive(await phone.sign(ticket,{offset:120}),undefined,409)
  await receive(proof,undefined,409,{now:ticket.expires})
  const pin = await db.prepare('SELECT fingerprint FROM pulse_alarm_keys WHERE owner=?').bind(owner).first()
  assert.match(pin.fingerprint,/^[a-f0-9]{64}$/)
  assert.equal(await count('pulse_alarm_receipts'),1)
  await sweepReceipts(db,start+11*min)
  assert.deepEqual(await receiptFor(db,owner,id,start+11*min),observed)
  assert.equal(await receiptFor(db,owner,id,start+30*min),null)
  await sweepReceipts(db,start+30*min)
  assert.equal(await count('pulse_alarm_receipts'),0)
})

test('strict encoding, host, timing, task, owner, key and signature all matter', async t => {
  const {add,db,post,issue,receive,count} = setup(t)
  const phone = await device(), id = await add(), ticket = await issue(id)
  const proof = await phone.sign(ticket)
  const swap = (i,value) => proof.split('.').map((field,j)=>i===j?value:field).join('.')
  for (const invalid of [null, 1, [], proof+'.x', proof.toUpperCase(), proof+'\n',swap(0,'0'),
      swap(1,'+'+wake),swap(2,'061'),swap(2,'+60'),swap(2,'-0'),swap(2,'-721'),swap(2,'841'),
      swap(3,check+'.5'),swap(4,'03'+'b'.repeat(128)),swap(5,'aa')])
    await receive(invalid,phone.code,400)
  await post('receipt',{proof,owner},400)
  await post('receipt',{proof,code:null},400)
  await receive(proof,phone.code,409,{user:other})
  for (const invalid of [swap(2,0),swap(3,check+1),swap(4,'04'+'0'.repeat(128)),
      swap(5,'0'.repeat(128)),await phone.sign(ticket,{domain:'other.example'})])
    await receive(invalid,phone.code,403)
  for (const invalid of [swap(1,wake+min),swap(0,crypto.randomUUID()),
      await phone.sign(ticket,{checked:check+30001}),await phone.sign(ticket,{checked:start-1})])
    await receive(invalid,phone.code,409)
  await receive(await phone.sign(ticket,{checked:ticket.expires}),phone.code,409,{now:ticket.expires-10})
  await receive(proof,phone.code,409,{now:ticket.expires})
  assert.equal(await count('pulse_alarm_keys'),0)
  assert.equal(await receiptFor(db,owner,id,check),null)
})

test('a change, expiry or unpair cannot restore a previous ticket', async t => {
  const {add,db,issue,post,receive} = setup(t)
  const phone = await device(), id = await add(), first = await issue(id)
  const second = await issue(id,wake+min,start+1)
  assert.notEqual(first.ticket,second.ticket)
  await receive(await phone.sign(first),phone.code,409)
  const third = await issue(id,wake+min,second.expires)
  assert.notEqual(third.ticket,second.ticket)
  await receive(await phone.sign(second),phone.code,409,{now:second.expires})
  const now = second.expires+1000, proof = await phone.sign(third,{checked:now})
  await post('unpair',{},200,{now})
  await receive(proof,phone.code,409,{now})
  assert.equal(await receiptFor(db,owner,id,now),null)
})

test('pinned keys are isolated by owner and survive task expiry until unpaired', async t => {
  const {add,db,issue,post,receive,count} = setup(t)
  const first = await device(), second = await device()
  const mainID = await add()
  await receive(await first.sign(await issue(mainID)), first.code)
  const theirs = await issue(await add({user:other}),wake,start,other)
  await receive(await second.sign(theirs),second.code,200,{user:other})
  const mine = await issue(await add())
  await receive(await second.sign(mine),second.code,403)
  const result = await receive(await first.sign(mine,{offset:-300}))
  assert.equal(result.offset,-300)
  assert.equal(await count('pulse_alarm_keys'),2)
  const old = await issue(await add())
  const pending = await issue(await add({user:other}),wake,start,other)
  await post('unpair',{user:other},400)
  await post('unpair',{})
  assert.equal(await count('pulse_alarm_keys'),1)
  assert.ok(await receiptFor(db,owner,mainID,check))
  await receive(await first.sign(old),first.code,409)
  await receive(await second.sign(pending),undefined,200,{user:other})
  const next = await issue(await add())
  assert.deepEqual(await receive(await second.sign(next)),{pair:true})
})

test('an unpair between signature verification and commit prevents a stale write', async t => {
  const {db,add,issue,post,receive,count,task} = setup(t)
  const phone = await device(), id = await add(), ticket = await issue(id)
  const store = {...db, async batch(ops) {
    await post('unpair',{})
    return db.batch(ops)
  }}
  await receive(await phone.sign(ticket),phone.code,409,{store})
  assert.equal(await count('pulse_alarm_keys'),0)
  assert.equal(await count('pulse_alarm_receipts'),0)
  assert.equal((await task(id)).status,'received')
})

test('pairing and task result roll back together on transaction failure', async t => {
  const {db,add,issue,receive,count,task} = setup(t)
  const phone = await device(), id = await add(), proof = await phone.sign(await issue(id))
  const store = {...db, batch(ops) {
    return db.batch([...ops,db.prepare('INSERT INTO pulse_alarm_keys(owner,fingerprint) VALUES (?,?)').bind(owner,'x')])
  }}
  await assert.rejects(receive(proof,phone.code,200,{store}),/UNIQUE/)
  assert.equal(await count('pulse_alarm_keys'),0)
  assert.equal((await task(id)).status,'received')
  assert.equal(await receiptFor(db,owner,id,check),null)
  assert.deepEqual(await receive(proof),{pair:true})
})

test('two first pairings racing on separate alarms cannot replace each other', async t => {
  const {db,add,issue,receive,count,task} = setup(t)
  const phone = await device(), rival = await device()
  const id = await add(), secondID = await add()
  const proof = await phone.sign(await issue(id))
  const rivalProof = await rival.sign(await issue(secondID))
  const store = {...db, async batch(ops) {
    await receive(proof,phone.code)
    return db.batch(ops)
  }}
  await receive(rivalProof,rival.code,403,{store})
  assert.equal(await count('pulse_alarm_keys'),1)
  assert.equal((await task(id)).status,'scheduled')
  assert.equal((await task(secondID)).status,'received')
  assert.equal(await receiptFor(db,owner,secondID,check),null)
})
