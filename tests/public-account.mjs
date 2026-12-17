// The simulated ingress below supplies synthetic Sites identities. No live
// accounts, external requests or storage are needed for these checks.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {accountSource} from '../scripts/public-account.mjs'
import {publicFiles} from '../scripts/static.mjs'
import {verifySite} from '../www/handoff.js'

const source=await accountSource()
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const site='https://pulse.example'
const alice='synthetic-id-alpha'
const bob='synthetic-id-beta'
const identity='oai-authenticated-user-id'
const profileTag=/<meta name="pulse-account" content="([a-f0-9]{64})">/

async function request(path='/',{user,headers={},method='GET',origin=site}={}) {
  const incoming=new Headers(headers)
  if (user) incoming.set(identity,user)
  const response=await worker.fetch(new Request(origin+path,{method,headers:incoming}))
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(response.headers.get('referrer-policy'),'no-referrer')
  assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.equal(response.headers.get('x-content-type-options'),'nosniff')
  for (const header of ['set-cookie','location','access-control-allow-origin','www-authenticate']) {
    assert.ok(!response.headers.has(header))
  }
  const policy=response.headers.get('content-security-policy')
  assert.match(policy,/connect-src 'self' https:\/\/api64\.ipify\.org;/)
  assert.match(policy,/frame-ancestors 'none'/)
  assert.doesNotMatch(policy,/unsafe-inline|unsafe-eval|\*/)
  if (method==='HEAD') assert.equal(response.body,null)
  return response
}

test('anonymous landing uses only a normal, top-level ChatGPT Sites sign-in link in the chosen language',async()=>{
  for (const [preferred,lang] of [['ru-RU, en;q=0.3','ru'],['fr,ru;q=0.6,en-US;q=0.8','en'],['ru;q=0','en']]) {
    const r=await request('/index.html?returnTo=https://foreign.example&profile=abc',{headers:{'accept-language':preferred}})
    const page=await r.text()
    assert.equal(r.status,200)
    assert.equal(r.headers.get('content-language'),lang)
    assert.ok(page.includes('<html lang="'+lang+'">'))
    assert.ok(page.includes(lang==='ru'?'Продолжить с ChatGPT':'Continue with ChatGPT'))
    assert.match(page,/<a href="\/signin-with-chatgpt" target="_top" data-oai-siwc-button>/)
    assert.match(page,/Dot.+Live/)
    assert.doesNotMatch(page,/pulse-account|foreign\.example|<input|<form|<script|<iframe|https?:\/\//i)
  }
})

test('no account can be selected using URL parameters, cookies, or optional display headers',async()=>{
  for (const user of [null,' ',alice+', '+bob,'x'.repeat(513)]) {
    const headers={'oai-authenticated-user-email':'synthetic@example.org',
      'oai-authenticated-user-full-name':'Synthetic Name',cookie:'profile='+alice,
      'x-forwarded-user':alice,authorization:'Bearer synthetic'}
    const params='?user='+alice+'&profile='+bob
    const r=await request('/api/session'+params,{headers,user})
    assert.equal(r.status,401)
    assert.deepEqual(await r.json(),{})
    const html=await (await request('/'+params,{headers,user})).text()
    assert.doesNotMatch(html,/synthetic|pulse-account|example\.org/i)
  }
})

test('HTML and session API agree, isolated by both account and origin, without personal fields',async()=>{
  const headers={'oai-authenticated-user-email':'synthetic@example.org',
    'oai-authenticated-user-full-name':'Synthetic Name','x-forwarded-host':'spoof.example'}
  async function check(user,origin=site) {
    const options={user,origin,headers}
    const page=await (await request('/?open=chat',options)).text()
    const profile=profileTag.exec(page)?.[1]
    assert.ok(profile)
    assert.ok(page.includes('<meta name="pulse-static" content="yes">'))
    assert.ok(page.indexOf('pulse-account')<page.indexOf('<script type="module"'))
    assert.doesNotMatch(page,/synthetic|signup|spoof\.example|example\.org|register\.js/i)
    const r=await request('/api/session?user=other',options)
    assert.equal(r.status,200)
    assert.match(r.headers.get('content-type'),/^application\/json/)
    assert.deepEqual(await r.json(),{profile})
    return profile
  }
  const [a,b,other]=await Promise.all([check(alice),check(bob),check(alice,'https://second.example')])
  assert.equal(new Set([a,b,other]).size,3)
  assert.equal((await (await request('/api/session',{user:alice})).json()).profile,a)
  assert.equal((await request('/api/session')).status,401)
  assert.equal((await request('/api/session',{user:alice,headers:{origin:'https://external.example'}})).status,403)
  assert.equal((await request('/api/session',{user:alice,headers:{'sec-fetch-site':'cross-site'}})).status,403)
})

test('only allowlisted static assets are served and platform authentication stays outside the worker',async()=>{
  for (const name of publicFiles.filter(name=>name!=='index.html')) {
    const r=await request('/'+name)
    assert.equal(r.status,200)
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),await readFile(new URL('../www/'+name,import.meta.url)))
  }
  assert.match((await request('/signin.css')).headers.get('content-type'),/^text\/css/)
  for (const path of ['/signin-with-chatgpt','/signout-with-chatgpt','/callback','/mcp','/api/inbox','/.env','/sw.js','/register.js']) {
    assert.equal((await request(path,{user:alice})).status,404)
  }
  for (const method of ['POST','PATCH','DELETE','OPTIONS']) {
    const response=await request('/api/session',{method,user:alice})
    assert.equal(response.status,405)
    assert.equal(response.headers.get('allow'),'GET, HEAD')
  }
  assert.equal((await request('/api/session',{method:'HEAD'})).status,401)
  for (const path of ['/','/app.js','/api/session']) {
    assert.equal((await request(path,{method:'HEAD',user:bob})).status,200)
  }
})

test('browser revalidation fails closed after a switch or expiry without sending a profile value',async()=>{
  const page=await (await request('/',{user:alice})).text()
  const active=profileTag.exec(page)[1]
  for (const user of [alice,bob,null]) {
    let checked
    const valid=await verifySite(active,async(path,options)=>{
      checked={path,options}
      return request(path,{user})
    })
    assert.equal(checked.path,'/api/session')
    assert.equal(checked.options.credentials,'same-origin')
    assert.equal(checked.options.cache,'no-store')
    assert.equal(checked.options.redirect,'error')
    assert.equal(checked.options.body,undefined)
    assert.equal(valid,user===alice)
  }
})

test('managed identity handler has no persistence, secret, logging or outgoing transport dependency',async t=>{
  const handler=source.slice(0,source.indexOf(')({"/signin.css"'))
  assert.ok(handler.length>1000&&handler.length<source.length/2)
  assert.doesNotMatch(handler,/console\.|localStorage|sessionStorage|indexedDB|caches\.|\.put\(|\.prepare\(|oauth_token|client_secret|oai-authenticated-user-(email|full-name)/i)
  const outbound=t.mock.method(globalThis,'fetch',()=>{throw Error('Network disabled')})
  const noBindings=new Proxy({},{get(){throw Error('No external bindings')}})
  const req=new Request(site+'/api/session',{headers:{[identity]:alice}})
  assert.equal((await worker.fetch(req,noBindings)).status,200)
  assert.equal(outbound.mock.callCount(),0)
})
