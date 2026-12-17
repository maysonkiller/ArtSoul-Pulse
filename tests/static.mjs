import {after, before, test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {webcrypto} from 'node:crypto'
import {exportStatic} from '../scripts/static.mjs'

const scope = 'https://example.org/project/v1/'
const launch = ['device', 'companion', 'alarm', 'voice'].map(key => '?open=' + key)
const dir = mkdtempSync(join(tmpdir(), 'pulse-static-'))
const files = new Map()
after(() => rmSync(dir, {recursive:true, force:true}))
before(async () => {
  await exportStatic(dir)
  for (const name of readdirSync(dir)) files.set(name, readFileSync(join(dir, name)))
})

test('voice build includes the quick-unlock modules and restricts fetch to the approved origin',async t=>{
  const speech=mkdtempSync(join(tmpdir(),'pulse-voice-'))
  t.after(()=>rmSync(speech,{recursive:true,force:true}))
  await exportStatic(speech,true)
  const html=readFileSync(join(speech,'index.html'),'utf8')
  assert.match(html,/\bconnect-src https:\/\/api64\.ipify\.org;/)
  assert.match(html,/name="pulse-asr"/)
  assert.doesNotMatch(html,/dns-prefetch|preconnect/)
  const worker=readFileSync(join(speech,'sw.js'),'utf8')
  for(const module of ['network.js','netwatch.js'])assert.ok(worker.includes('"'+module+'"'))
  for(const name of ['chat','account','protect','settings'])assert.ok(worker.includes('"'+name+'"'))
  assert.ok(!worker.includes('ipify.org'))
})

test('portable Pulse export has standalone launch links, restrictive CSP and iOS icons', () => {
  for (const name of files.keys()) assert.match(name, /^[\w-]+\.(?:html|css|js|webmanifest|svg|png)$/)
  const html = files.get('index.html').toString()
  assert.match(html, /<meta name="pulse-static"/)
  assert.match(html, /<script [^>]*src="\.\/register\.js"/)
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i)[1]
  assert.match(policy, /\bscript-src 'self'(?:;|$)/)
  assert.match(policy, /\bconnect-src 'none'(?:;|$)/)
  const manifest = JSON.parse(files.get('app.webmanifest'))
  assert.equal(manifest.display, 'standalone')
  for (const url of [manifest.start_url, manifest.scope]) assert.equal(new URL(url, scope).href, scope)
  assert.equal(manifest.id, undefined)
  assert.deepEqual(manifest.shortcuts.map(({url}) => new URL(url, scope).href), launch.map(path => scope + path))
  for (const size of [152, 167, 180]) {
    const name = 'apple-touch-icon-' + size + '.png'
    assert.ok(html.includes('href="./' + name + '"'))
    const png = files.get(name)
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
  }
})

test('only secure web installs register and only their own worker can mark offline readiness', async () => {
  async function register(base, native = {}) {
    const calls = []
    let receive
    const active = {scriptURL:base + 'sw.js', postMessage:value => calls.push(value)}
    const serviceWorker = {
      register:(script, {scope, updateViaCache}) => calls.push(script, scope, updateViaCache),
      ready:Promise.resolve({scope:base, active}),
      addEventListener(type, fn) { if (type === 'message') receive = fn },
      removeEventListener() { receive = undefined }
    }
    const window = {isSecureContext:true, ...native}
    window.top = window
    const document = {documentElement:{classList:{add:name => calls.push(name)}}}
    await runInNewContext(files.get('register.js').toString(), {
      URL, window, document, navigator:{serviceWorker}, location:new URL('?open=install', base)
    })
    const send = source => receive?.({source, data:'pulse-offline-ready'})
    send({})
    return {calls, confirm:() => send(active)}
  }
  for (const base of [scope, 'http://localhost:4173/demo/']) {
    const app = await register(base)
    assert.deepEqual(app.calls, [base + 'sw.js', base, 'none', 'pulse-check-offline'])
    app.confirm()
    assert.equal(app.calls.at(-1), 'offline-ready')
  }
  assert.deepEqual((await register('http://example.org/')).calls, [])
  assert.deepEqual((await register('file:///www/')).calls, [])
  assert.deepEqual((await register(scope, {PulseAndroid:{}})).calls, [])
  assert.deepEqual((await register(scope, {webkit:{messageHandlers:{pickPhone:{}}}})).calls, [])
})

// Only generated files are available to the worker. Never call the host's fetch.
function worker({base=scope, stores=new Map(), failure}={}) {
  const handlers = {}
  const self = {registration:{scope:base}, clients:{claim:async () => {}},
    addEventListener(type, fn) { handlers[type] = fn }}
  const key = request => request.url ?? String(request)
  const caches = {
    keys:async () => [...stores.keys()],
    delete:async name => stores.delete(name),
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map())
      const entries = stores.get(name)
      return {
        put:async (request, response) => entries.set(key(request), response.clone()),
        match:async request => entries.get(key(request))?.clone(),
        keys:async () => [...entries.keys()].map(url => new Request(url))
      }
    }
  }
  let online = true
  async function fetch(input, options) {
    assert.ok(online, 'network attempt while offline')
    const request = new Request(input, options)
    assert.equal(request.credentials, 'omit')
    assert.equal(request.redirect, 'error')
    const url = request.url
    const name = url.slice(base.length)
    assert.ok(url.startsWith(base) && files.has(name), url)
    const fault = name === 'app.js' && failure
    const response = new Response(fault === 'changed' ? 'changed' : files.get(name), {
      headers:{'Cache-Control':fault === 'private' ? 'private' : 'public'}
    })
    return Object.defineProperties(response, {url:{value:url}, type:{value:'basic'}})
  }
  runInNewContext(files.get('sw.js').toString(), {
    self, caches, fetch, URL, Request, Response, Headers, crypto:webcrypto, btoa
  })
  function dispatch(type, fields) {
    let result
    const capture = promise => { result = promise }
    handlers[type]({...fields, waitUntil:capture, respondWith:capture})
    return result
  }
  return {
    install:() => dispatch('install'),
    activate:() => dispatch('activate'),
    offline() { online = false },
    async checkOffline() {
      let reply
      await dispatch('message', {data:'pulse-check-offline', source:{postMessage:value => { reply = value }}})
      return reply
    },
    get:(path, mode='navigate', method='GET', headers) => dispatch('fetch', {
      request:{url:new URL(path, base).href, mode, method, headers:new Headers(headers)}
    })
  }
}

test('offline navigation and assets stay within the public allowlist', async () => {
  const sw = worker()
  await sw.install()
  await sw.activate()
  sw.offline()
  for (const path of ['./', 'index.html', '?open=install', 'index.html?open=install', ...launch]) {
    assert.equal(await (await sw.get(path)).text(), files.get('index.html').toString(), path)
  }
  for (const [name, bytes] of files) {
    if (['sw.js', 'index.html'].includes(name)) continue
    assert.deepEqual(Buffer.from(await (await sw.get(name, 'cors')).arrayBuffer()), bytes, name)
  }
  for (const path of ['api/inbox', '../app.js', '/app.js', 'https://other.example/app.js',
    'app.js?token=x', '?open=install&token=x', '?open=inbox', 'account', 'model.gguf']) {
    for (const mode of ['navigate', 'cors']) assert.equal(sw.get(path, mode), undefined, path)
  }
  assert.equal(sw.get('app.js', 'cors', 'POST'), undefined)
  assert.equal(sw.get('app.js', 'cors', 'GET', {Authorization:'Bearer fixture'}), undefined)
  assert.equal(sw.get('app.js', 'cors', 'GET', {Range:'bytes=0-9'}), undefined)
})

test('offline readiness requires a complete cache', async () => {
  const stores = new Map()
  const sw = worker({stores})
  await sw.install()
  await sw.activate()
  assert.equal(await sw.checkOffline(), 'pulse-offline-ready')
  const [cache] = stores.values()
  cache.delete(scope + 'app.js')
  assert.equal(await sw.checkOffline(), undefined)
})

test('activation only retires stale versions under this registration scope', async () => {
  const stores = new Map()
  const sw = worker({stores})
  await sw.install()
  const [current] = stores.keys()
  await worker({base:scope + 'nested/', stores}).install()
  assert.equal(stores.size, 2)
  const keep = [...stores.keys()]
  const stale = current.slice(0, -1) + (current.endsWith('0') ? '1' : '0')
  stores.set(stale, new Map())
  await sw.activate()
  assert.deepEqual([...stores.keys()], keep)
})

for (const failure of ['changed', 'private']) {
  test('installation rejects a ' + failure + ' response', async () => {
    const stores = new Map()
    await assert.rejects(worker({stores, failure}).install())
    for (const cache of stores.values()) assert.equal(cache.has(scope + 'app.js'), false)
  })
}
