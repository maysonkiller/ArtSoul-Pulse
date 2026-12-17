import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from './worker/index.js'

const base = 'https://maysonkiller.github.io/ArtSoul-Pulse/v09/'
const name = 'pulse_alarm_link'
const alarm = {kind:'alarm', time:'05:00', day:'tomorrow'}
const request = (method,params={},id=1) => ({jsonrpc:'2.0', id, method, params})
const call = (args, tool=name) => request('tools/call', {name:tool, arguments:args})
const send = (payload, headers={}, path='/mcp') => worker.fetch(new Request('https://local.invalid' + path, {
  method:'POST', headers:{'content-type':'application/json; charset=utf-8', ...headers},
  body:typeof payload === 'string' ? payload : JSON.stringify(payload)
}))
async function rpc(input, headers) {
  const response = await send(input, headers)
  assert.equal(response.status,200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  const result = await response.json()
  assert.equal(result.jsonrpc,'2.0')
  return result
}
async function link(args) {
  const {result} = await rpc(call(args))
  assert.ok(!result.isError)
  assert.equal(result.content.length,1)
  assert.equal(result.content[0].type,'text')
  const [label,url,extra] = result.content[0].text.split('\n')
  assert.equal(extra,undefined)
  assert.match(label, args.kind === 'talk' ? /choose whether/ : /No alarm has been scheduled/)
  return url
}

test('discovery and the single read-only tool use the Sites contract',async()=>{
  const discovery = await rpc(request('server/discover',{},'discover'))
  assert.equal(discovery.id,'discover')
  assert.deepEqual(discovery.result.supportedVersions,['2026-07-28'])
  assert.deepEqual(discovery.result.capabilities,{tools:{}})
  const {result:{tools}} = await rpc(request('tools/list'))
  assert.equal(tools.length,1)
  assert.equal(tools[0].name,name)
  assert.equal(tools[0].inputSchema.additionalProperties,false)
  assert.deepEqual(tools[0].inputSchema.properties.kind.enum,['alarm','talk'])
  assert.deepEqual(tools[0].annotations,{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false})
})

test('links use a fixed destination, with times only in the fragment',async()=>{
  assert.equal(await link({kind:'talk'}),base+'#chat')
  assert.equal(await link(alarm),base+'#alarm?time=05%3A00&day=tomorrow')
  for(const time of ['00:00','09:59','12:00','23:59']) {
    for(const day of ['today','tomorrow','next']) {
      const url = new URL(await link({kind:'alarm',time,day}))
      assert.equal(url.search,'')
      assert.equal(url.hash,'#alarm?time='+encodeURIComponent(time)+'&day='+day)
      url.hash=''
      assert.equal(url.href,base)
    }
  }
})

test('rejects malformed, ambiguous or extraneous input without echoing it',async()=>{
  const marker = 'synthetic-marker'
  for(const args of [null, [], {}, 'alarm', {kind:'alarm'}, {kind:'talk',day:'today'},
    {...alarm,kind:'talk'}, {...alarm,kind:'call'}, {...alarm,notes:marker},
    {...alarm,day:'yesterday'}, {...alarm,day:'next&time=00:00'}, {...alarm,day:['next']},
    {...alarm,url:'https://local.invalid/'}, {kind:'talk',url:marker},
    ...['5:00','05:00\n',' 05:00','24:00','00:60','05%3A00','12:99',1234,[]].map(time=>({...alarm,time}))]) {
    const {result} = await rpc(call(args))
    assert.equal(result.isError,true)
    assert.ok(!JSON.stringify(result).includes(marker))
    assert.ok(!JSON.stringify(result).includes('https://'))
  }
  assert.equal((await rpc(call(alarm,'other'))).error.code,-32602)
  assert.equal((await rpc(request('admin/reset'))).error.code,-32601)
})

test('ambiguous JSON, batches, oversized bodies and wrong transport never create links',async()=>{
  const raw = JSON.stringify(call(alarm))
  for(const key of ['time','ti\\u006de']) {
    const duplicate = raw.replace('"time":','"'+key+'":"10:45","time":')
    assert.equal((await rpc(duplicate)).error.code,-32600)
  }
  assert.equal((await rpc([call(alarm),call(alarm)])).error.code,-32600)
  assert.equal((await rpc('{')).error.code,-32700)
  assert.equal((await send(' '.repeat(16400))).status,413)
  assert.equal((await send(raw,{'content-type':'text/plain'})).status,415)
  assert.equal((await send(raw,{},'/mcp?time=01')).status,400)
  assert.equal((await send(raw,{},'/private')).status,404)
  assert.equal((await worker.fetch(new Request('https://local.invalid/mcp'))).status,405)
})

test('no account state, network calls, cookies or changes on retry',async t=>{
  let network=0
  t.mock.method(globalThis,'fetch',()=>{network++; throw Error('External call')})
  const result = await rpc(call(alarm),{'oai-authenticated-user-id':'test-alpha'})
  const other = await rpc(call(alarm),{'oai-authenticated-user-id':'test-beta'})
  assert.deepEqual(result,other)
  assert.deepEqual(result,await rpc(call(alarm)))
  assert.ok(!JSON.stringify(result).includes('test-'))
  const home = await worker.fetch(new Request('https://local.invalid/', {headers:{'accept-language':'ru'}}))
  assert.equal(home.status,200)
  assert.equal(home.headers.get('referrer-policy'),'no-referrer')
  assert.equal(home.headers.get('set-cookie'),null)
  assert.match(await home.text(),/Скажите в ChatGPT/)
  assert.equal(network,0)
})
