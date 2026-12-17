// Exercise the built Worker through Request/Response. No live Sites, device or account access.
import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
import { makeDB } from './db.mjs'

const ORIGIN = 'https://pulse.example'
const OWNER = 'test-owner'
const OTHER = 'test-neighbour'
const MIN = 60_000
// Synthetic 1 × 1 grayscale JPEG.
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='
const sample = {kind: 'note', value: 'Синтетический текст для проверки'}
const wrongCode = code => (code.startsWith('0') ? '1' : '0') + code.slice(1)
const frames = result => result.content.filter(item => item.type === 'image').map(item => item.data)

function setup(t) {
  const DB = makeDB()
  const env = {DB, TRUSTED_INGRESS:true}
  t.after(() => DB.close())
  let now = Date.UTC(2026, 11, 17)
  t.mock.method(Date, 'now', () => now)
  let nextId = 0

  function fetch(path, user, data, extra = {}) {
    const headers = new Headers({'Content-Type': 'application/json', origin: ORIGIN, ...extra})
    // Simulates identity supplied by trusted ingress, not authentication at the real host.
    if (user) headers.set('oai-authenticated-user-id', user)
    return worker.fetch(new Request(ORIGIN + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers, body: JSON.stringify(data)
    }), env)
  }
  async function rpc(method, params = {}, user = OWNER) {
    const id = 'test-' + ++nextId
    const response = await fetch('/mcp', user, {jsonrpc:'2.0', id, method, params})
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control'), /no-store/)
    const body = await response.json()
    assert.equal(body.jsonrpc, '2.0')
    assert.equal(body.id, id)
    return body
  }
  async function call(name, args, user = OWNER) {
    const body = await rpc('tools/call', {name, arguments: args}, user)
    assert.ok(Array.isArray(body.result?.content), JSON.stringify(body.error))
    return body.result
  }
  async function api(route, user = OWNER, data) {
    const response = await fetch('/api/' + route, user, data, {'x-pulse':'1'})
    assert.match(response.headers.get('cache-control'), /no-store/)
    return { status: response.status, body: await response.json() }
  }
  async function inbox(user = OWNER) {
    const reply = await api('inbox', user)
    assert.equal(reply.status, 200)
    return reply.body
  }
  async function share(user = OWNER, jpeg = JPEG) {
    const result = await api('share-image', user, {jpeg})
    assert.equal(result.status, 200)
    assert.match(result.body.code, /^[A-F0-9]{8}$/)
    assert.equal(result.body.expires, now + 10 * MIN)
    return result.body.code
  }
  return {
    DB, env, api, rpc, call, fetch, inbox, share, advance: ms => { now += ms },
    prepare: (task, user) => call('pulse_prepare', task, user),
    resolve: (id, status, user) => api('resolve', user, {id, status}),
    view: (code, user) => call('pulse_view_image', {code}, user)
  }
}

test('migration and D1 adapter run a batch atomically, including rollback on a later constraint failure', async t => {
  const {DB} = setup(t)
  const insert = DB.prepare('INSERT INTO pulse_media(owner, digest, jpeg, expires) VALUES(?, ?, ?, ?)')
  await assert.rejects(DB.batch([
    insert.bind(OWNER, 'test', JPEG, 10),
    insert.bind(OWNER, 'again', JPEG, 10)
  ]), /UNIQUE/)
  assert.equal(await DB.prepare('SELECT * FROM pulse_media').first(), null)
})

test('MCP discovery, negotiation, notification, ping, tool schemas and unknown method', async t => {
  const {fetch, rpc} = setup(t)
  assert.equal((await fetch('/mcp', OWNER)).status, 405)
  const discovery = (await rpc('server/discover')).result
  assert.ok(discovery.supportedVersions.includes('2026-07-28'))
  const handshake = (await rpc('initialize', {protocolVersion:'2025-11-25', capabilities:{},
    clientInfo:{name:'pulse-test',version:'1'}})).result
  assert.equal(handshake.protocolVersion, '2025-11-25')
  assert.deepEqual(handshake.capabilities.tools, {})
  const notification = await fetch('/mcp', OWNER, {jsonrpc:'2.0',method:'notifications/initialized'})
  assert.equal(notification.status, 202)
  assert.equal(await notification.text(), '')
  assert.deepEqual((await rpc('ping')).result, {})
  const {tools} = (await rpc('tools/list')).result
  assert.deepEqual(tools.map(o=>o.name).sort(), ['pulse_devices','pulse_prepare','pulse_status','pulse_view_image'])
  for (const tool of tools) {
    assert.equal(tool.inputSchema.additionalProperties, false)
    assert.equal(tool.annotations.readOnlyHint, ['pulse_status','pulse_devices'].includes(tool.name))
  }
  assert.equal((await rpc('missing')).error.code, -32601)
})

test('identity required, no authority from arguments, no untrusted cross-origin phone writes', async t => {
  const {api, fetch, call, prepare, inbox} = setup(t)
  assert.equal((await api('inbox', null)).status, 401)
  assert.equal((await api('share-image', null, {jpeg: JPEG})).status, 401)
  assert.equal((await prepare(sample, null)).isError, true)
  assert.equal((await call('pulse_status', {}, null)).isError, true)
  assert.equal((await prepare({...sample, owner:OTHER})).isError, true)
  for (const headers of [{}, {'x-pulse':'1',origin:'https://other.example'},
      {'x-pulse':'1','Content-Type':'text/plain'}]) {
    assert.equal((await fetch('/api/share-image', OWNER, {jpeg: JPEG}, headers)).status, 403)
  }
  assert.deepEqual(await inbox(), {items:[], mediaUntil:0})
  assert.deepEqual(await inbox(OTHER), {items:[], mediaUntil:0})
})

test('a claimed user header grants no access unless trusted ingress is explicitly enabled', async t => {
  const {env, api, call, prepare, resolve, inbox, share, view} = setup(t)
  await prepare(sample)
  const code = await share()
  const before = await inbox()
  const id = before.items[0].id
  for (const flag of [undefined, false, 'true', 1]) {
    if (flag === undefined) delete env.TRUSTED_INGRESS
    else env.TRUSTED_INGRESS = flag
    assert.equal((await api('inbox')).status, 401)
    assert.equal((await resolve(id,'dismissed')).status, 401)
    assert.equal((await api('remove-image', OWNER, {})).status, 401)
    assert.equal((await api('share-image', OWNER, {jpeg: JPEG})).status, 401)
    assert.equal((await prepare({kind:'note',value:'blocked'})).isError, true)
    assert.equal((await call('pulse_status', {})).isError, true)
    const blocked = await view(code)
    assert.equal(blocked.isError, true)
    assert.deepEqual(frames(blocked), [])
  }
  env.TRUSTED_INGRESS = true
  assert.deepEqual(await inbox(), before)
  assert.deepEqual(frames(await view(code)), [JPEG])
})

test('two active owners can neither read nor resolve each other’s tasks, even with a known ID', async t => {
  const {prepare, resolve, api, call, inbox} = setup(t)
  const users = [OWNER, OTHER]
  const notes = [sample, {kind:'note',value:'Вторая тестовая запись'}]
  const states = ['received','dismissed']
  const tasks = await Promise.all(users.map(async (user, i) => {
    await prepare(notes[i], user)
    const {items} = await inbox(user)
    assert.deepEqual(items.map(item => item.value), [notes[i].value])
    return items[0]
  }))
  async function checkStatus(i, status) {
    const {id, kind, created} = tasks[i]
    const response = await call('pulse_status', {}, users[i])
    assert.deepEqual(JSON.parse(response.content[0].text).items, [{id, kind, created, status}])
  }
  for (const [i, user] of users.entries()) {
    const {id} = tasks[1-i]
    for (const status of states) {
      const missing = await resolve('missing-id', status, user)
      assert.equal(missing.status, 409)
      assert.deepEqual(await resolve(id, status, user), missing)
    }
    assert.equal((await api('resolve', user, {id,status:'received',owner:users[1-i]})).status, 400)
    assert.equal((await call('pulse_status', {owner:users[1-i]}, user)).isError, true)
  }
  for (const [i, user] of users.entries()) {
    assert.deepEqual((await inbox(user)).items, [tasks[i]])
    await checkStatus(i, 'pending')
    assert.equal((await resolve(tasks[i].id, states[i], user)).status, 200)
  }
  for (const [i, user] of users.entries()) {
    assert.deepEqual((await inbox(user)).items, [])
    await checkStatus(i, states[i])
  }
})

test('MCP rejects unsupported tools, private or malformed arguments and automatic approvals without mutation', async t => {
  const {prepare, call, inbox} = setup(t)
  for (const args of [
    {...sample, approved:true}, {kind:'payment',value:'10'}, {kind:'call',value:'+123*45#'},
    {kind:'web',value:'http://example.org/'}, {kind:'web',value:'https://127.0.0.1/'},
    {kind:'note',value:'пароль от сайта'}, {kind:'note',value:'Переведи 150 евро'},
    {kind:'x',value:'a'.repeat(281)}, {kind:'note',value:'a'.repeat(2001)},
    {kind:'camera',value:'local-path'}, {kind:'video', value:42}, {kind:'constructor', value:''}
  ]) {
    assert.equal((await prepare(args)).isError, true, args.kind)
  }
  assert.equal((await call('pulse_status', {owner:OTHER})).isError, true)
  assert.equal((await call('unknown', {})).isError, true)
  assert.deepEqual((await inbox()).items, [])
})

test('all supported proposals round-trip as data, owner-scoped inbox and latest 10 statuses only', async t => {
  const {prepare, call, advance,fetch} = setup(t)
  const headers={'x-pulse':'1','x-pulse-device':'a'.repeat(64)}
  const inbox=async(user=OWNER)=> (await fetch('/api/inbox',user,undefined,headers)).json()
  const linked=await (await fetch('/api/link',OWNER,{type:'iphone',name:'Test'},headers)).json()
  assert.ok(linked.current)
  const values = {
    alarm:'07:30',
    x:'Пробный пост', call:'+1 (202) 555-0123', contact:'Саша', note:sample.value, web:'https://example.org',
    form:JSON.stringify({site:'https://example.org/request',fields:{Город:'Варшава'}}),
    youtube:'луна', music:'джаз', apple:'флейта', maps:'Минск', sms:'+12025550123',
    weather:'Вена',wiki:'история',telegram:'example01',translate:'Утро',podcast:'джаз',email:'alex@example.org', photo:'', video:'', audio:'', camera:''
  }
  for (const [kind,value] of Object.entries(values)) {
    assert.ok(!(await prepare({kind,value})).isError, kind)
    advance(1)
  }
  const {items} = await inbox()
  assert.equal(items.length, Object.keys(values).length)
  assert.deepEqual(Object.fromEntries(items.map(o=>[o.kind,o.value])), {
    ...values, call:'+12025550123', web:'https://example.org/'
  })
  assert.ok(items.every(o=>o.expires - o.created === 30 * MIN))
  assert.equal(new Set(items.map(o=>o.id)).size, items.length)
  assert.deepEqual((await inbox(OTHER)).items, [])
  const status = JSON.parse((await call('pulse_status', {})).content[0].text)
  assert.ok(status.items.every(item=>item.target.id===linked.current))
  assert.deepEqual(status.items.map(({target,...rest})=>rest), items.slice(0,10).map(({id,kind,created})=>({id,kind,created,status:'pending'})))
  const otherStatus = JSON.parse((await call('pulse_status', {}, OTHER)).content[0].text)
  assert.deepEqual(otherStatus.items, [])
})

test('concurrent proposal duplicates collapse per owner, one transition wins and clears payload', async t => {
  const {DB, prepare, resolve, inbox, call} = setup(t)
  await Promise.all([prepare(sample), prepare({...sample,value:'  '+sample.value}), prepare(sample, OTHER)])
  const {items} = await inbox()
  assert.equal(items.length, 1)
  assert.equal((await inbox(OTHER)).items.length, 1)
  const {id} = items[0]
  assert.equal((await resolve(id,'received',OTHER)).status, 409)
  assert.equal((await resolve(id,'published')).status, 400)
  const results = await Promise.all([resolve(id,'received'), resolve(id,'dismissed')])
  assert.deepEqual(results.map(r=>r.status).sort(), [200,409])
  assert.equal((await resolve(id,'received')).status, 409)
  assert.deepEqual((await inbox()).items, [])
  assert.equal((await inbox(OTHER)).items.length, 1)
  const row = await DB.prepare('SELECT payload,status FROM pulse_tasks WHERE id=?').bind(id).first()
  assert.equal(row.payload, '')
  assert.ok(['received','dismissed'].includes(row.status))
  const status = JSON.parse((await call('pulse_status', {})).content[0].text)
  assert.equal(status.items[0].status, row.status)
  assert.ok(!JSON.stringify(status).includes(sample.value))
  const other = (await inbox(OTHER)).items[0]
  assert.equal((await resolve(other.id,'dismissed',OTHER)).status, 200)
  assert.equal(await DB.prepare('SELECT payload FROM pulse_tasks WHERE id=?').bind(other.id).first('payload'), '')
})

test('queue cap includes resolved rows, expires at 30 minutes and frees capacity independently per user', async t => {
  const {prepare, inbox, resolve, advance} = setup(t)
  for (let i=0; i<51; i++) await prepare({kind:'note',value:'entry ' + i})
  const {items} = await inbox()
  assert.equal(items.length, 50)
  assert.ok(items.every(task=>task.value !== 'entry 50'))
  await prepare(sample, OTHER)
  assert.equal((await inbox(OTHER)).items.length, 1)
  await resolve(items[0].id,'received')
  await prepare(sample)
  advance(30 * MIN - 1)
  assert.equal((await inbox()).items.length, 49)
  advance(1)
  assert.deepEqual((await inbox()).items, [])
  assert.equal((await resolve(items[1].id,'received')).status, 409)
  await prepare(sample)
  assert.equal((await inbox()).items.length, 1)
})

test('image code is scoped, hashed, case-insensitive, consumed at most once and removed', async t => {
  const {DB, inbox, view, share, call} = setup(t)
  const code = await share()
  const stored = await DB.prepare('SELECT digest FROM pulse_media WHERE owner=?').bind(OWNER).first()
  assert.match(stored.digest, /^[0-9a-f]{64}$/)
  assert.equal((await inbox(OTHER)).mediaUntil, 0)
  assert.equal((await view(code, OTHER)).isError, true)
  assert.equal((await view(code, null)).isError, true)
  const status = JSON.stringify(await call('pulse_status', {}))
  assert.ok(!status.includes(JPEG) && !status.includes(code))
  const calls = await Promise.all([view(code.toLowerCase()), view(code)])
  assert.equal(calls.filter(r=>r.isError).length, 1)
  const images = calls.flatMap(r=>r.content).filter(o=>o.type === 'image')
  assert.deepEqual(images, [{type:'image', mimeType:'image/jpeg', data:JPEG}])
  assert.equal((await view(code)).isError, true)
  assert.equal((await inbox()).mediaUntil, 0)
  assert.equal(await DB.prepare('SELECT * FROM pulse_media').first(), null)
})

test('image expiry, replacement, owner cancellation and attempt limit', async t => {
  const {DB, share, inbox, view, advance, api} = setup(t)
  const old = await share()
  const current = await share()
  assert.equal((await view(old)).isError, true)
  assert.equal((await api('remove-image', OTHER, {})).status, 200)
  assert.ok((await inbox()).mediaUntil)
  assert.equal((await api('remove-image', OWNER, {})).status, 200)
  assert.equal((await view(current)).isError, true)
  const expires = await share()
  advance(10 * MIN - 1)
  assert.ok((await inbox()).mediaUntil)
  advance(1)
  assert.equal((await inbox()).mediaUntil, 0)
  assert.equal((await view(expires)).isError, true)
  const code = await share()
  const neighbour = await share(OTHER)
  for (let i=1; i<=5; i++) {
    assert.equal((await view(wrongCode(code))).isError, true)
    assert.equal(!!(await inbox()).mediaUntil, i < 5)
  }
  assert.equal(await DB.prepare('SELECT * FROM pulse_media WHERE owner=?').bind(OWNER).first(), null)
  assert.equal((await view(code)).isError, true)
  assert.ok(!(await view(neighbour, OTHER)).isError)
})

test('a matching one-time code on two accounts reveals only the signed-in owner’s frame', async t => {
  const {DB, api, inbox, view, share, advance} = setup(t)
  // Force a code collision. Change only a JFIF density byte in the second test frame.
  t.mock.method(crypto, 'randomUUID', () => 'abcdef12-0000-4000-8000-000000000000')
  const frame = Buffer.from(JPEG, 'base64')
  frame[15] = 2
  const second = frame.toString('base64')
  assert.notEqual(second, JPEG)
  const code = await share()
  const before = await inbox()
  advance(MIN)
  assert.equal(await share(OTHER, second), code)
  assert.deepEqual(await inbox(), before)
  assert.equal((await inbox(OTHER)).mediaUntil, before.mediaUntil + MIN)
  const {results} = await DB.prepare('SELECT DISTINCT digest FROM pulse_media').all()
  assert.equal(results.length, 2)
  assert.equal((await api('remove-image', OTHER, {owner:OWNER})).status, 400)
  assert.deepEqual(frames(await view(code, OTHER)), [second])
  for (let i=0; i<5; i++) {
    const replay = await view(code, OTHER)
    assert.equal(replay.isError, true)
    assert.deepEqual(frames(replay), [])
  }
  assert.equal((await inbox(OTHER)).mediaUntil, 0)
  assert.deepEqual(await inbox(), before)
  assert.deepEqual(frames(await view(code)), [JPEG])
  assert.equal((await view(code)).isError, true)
})

test('invalid images and malformed image-view arguments cannot disclose or replace a stored frame', async t => {
  const {share, view, call, api} = setup(t)
  const code = await share()
  for (const data of [{jpeg:'not a jpeg'}, {jpeg:JPEG.slice(0,-4)}, {jpeg:'a'.repeat(400004)},
    {jpeg:JPEG,owner:OTHER}, {jpeg:null}]) {
    assert.equal((await api('share-image', OWNER, data)).status, 400)
  }
  assert.equal((await view('000')).isError, true)
  assert.equal((await call('pulse_view_image', {code,owner:OTHER})).isError, true)
  assert.ok(!(await view(code)).isError)
})
test('requests with missing JSON-RPC fields, foreign browser origins, or non-JSON content cannot enqueue', async t=>{
 const {fetch,inbox}=setup(t)
 const data={method:'tools/call',params:{name:'pulse_prepare',arguments:sample}}
 for (const extra of [{jsonrpc:'2.0'},{id:1}])assert.equal((await fetch('/mcp',OWNER,{...data,...extra})).status,400)
 for (const headers of [{origin:'https://other.example'},{'Content-Type':'text/plain'}])
   assert.equal((await fetch('/mcp',OWNER,{...data,id:1,jsonrpc:'2.0'},headers)).status,403)
 assert.equal((await inbox()).items.length,0)
})
