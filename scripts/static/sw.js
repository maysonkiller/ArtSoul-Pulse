// The build supplies version, hashes and routes. Isolate multiple installs
// sharing a Pages origin, including installs on nested paths.
const scope = self.registration.scope
const prefix = 'pulse-static:' + encodeURIComponent(scope) + ':'
const cacheName = prefix + version
const assets = new Map(Object.entries(hashes).map(([name, hash]) => [new URL(name, scope).href, hash]))
const index = new URL('index.html', scope).href
const pages = new Set([scope, index])
for (const route of routes) {
  pages.add(scope + '?open=' + route)
  pages.add(index + '?open=' + route)
}

async function download(url) {
  const response = await fetch(url, {
    mode:'same-origin', credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer'
  })
  if (response.status !== 200 || response.redirected || response.url !== url ||
      /\b(private|no-store)\b/i.test(response.headers.get('Cache-Control') || '') ||
      /\b(authorization|cookie)\b/i.test(response.headers.get('Vary') || '')) {
    throw Error('Expected a public static file')
  }
  // Reject login pages, error pages and mixed versions during deployment.
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  if (hash !== assets.get(url)) throw Error('Static file checksum mismatch')
  return response
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const files = await Promise.all([...assets.keys()].map(async url => [url, await download(url)]))
    const cache = await caches.open(cacheName)
    try {
      await Promise.all(files.map(([url, response]) => cache.put(url, response)))
    } catch (error) {
      await caches.delete(cacheName)
      throw error
    }
  })())
})

// Let any open tabs finish with their own version before removing it.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (event.data !== 'pulse-check-offline') return
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    const saved = new Set((await cache.keys()).map(request => request.url))
    if ([...assets.keys()].every(url => saved.has(url))) event.source.postMessage('pulse-offline-ready')
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('authorization') || request.headers.has('range')) return
  const url = request.mode === 'navigate' && pages.has(request.url) ? index : request.url
  if (!assets.has(url)) return
  // No query strings, user requests or dynamically chosen responses enter the cache.
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    return await cache.match(url) || download(url)
  })())
})
