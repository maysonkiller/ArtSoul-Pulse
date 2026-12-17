// ArtSoul Pulse static export
const version = '09a5fe53ff8387b3324a9fc60aa4b36595e919d00d943a3b0c0f5d2f623b0190'
const hashes = {"alarm.css":"6456e0358c89b0911a1d31da7d431b4959646273a5a05822255bc047c1ca7094","alarm.js":"2734103a04b9a7926a33f99583bee35f5a395d7f2a25c69213b7b07f02c95747","app.js":"f4528d8b1068095b7abad1889095931c87b060d7863fc94284104ad2cd75b24e","app.webmanifest":"298eb197a047550bbbcc14434b6570fb024295fec429d99211cd16d0ead0fa18","companion.css":"25d2f76b18c22c80bc8d988496d63474059cb311ed567372836da146207df03d","companion.js":"ac963823f3b055443538e3221b6a93b2b146a46191c191971d737549f78d6ddd","controls.js":"f86c1f40c366fb279aeb174e053bf02fefffe83e759efc1da414d2476516c71c","core.js":"c254b6ee8b9d2fa0fbc5fa32e6d64d206c6fae5894d254e4614cbf43761af743","device.css":"294f39b9edb91ad623c7041e84c8234e9d7fe070fdf906086491b3e8bd6b6411","device.js":"a95a4762473499a804b0e5adeda5e624f1bb415b99885c41948885eb8c5bda30","icon-192.png":"0ea0bf0ab501a2219a6c85c68600205945914cc219b5e821924345ace180fe7a","icon-512.png":"520e6a3f272cb7426f0bee63276da68812f389bbec3ac2f3205c317b2a087a8a","index.html":"caf2c3a07aec3c34e5a2f1d8f83fd5cab28947f6b0c8ad3159ba8327e509067a","locale.js":"16b844464fc7654c4606443f56bcdc21362fab2e200652ad841a823096bc377d","mark.svg":"fd40536389f3071c12bafa45e314dbdf84caf8c508aafd886558c6b6a526af38","media.css":"9199dd7f8e475c0ded97d87f39fcce58748a1d1576679bb032e06018777ab936","media.js":"bb800e3902d20118b72f3b184b5979581891ecf05a6a1271b984eaaa2e09cc70","phrases.js":"011e8b1504fc34a7a7a19f526ad177322c60239128f72cea3d9b5c08880e4e45","plan.js":"b2ceb13c476f60ec2b4c1822f7a8b1cbae00781d8155596060fc7d5383140345","style.css":"7d56cf6b6f6d36e55a443bba58731ade77412edb9be2de97bce990dc90d849b8","ui.js":"2cb1d35cceddd530c0547a9cb9d88b03f55932da1b4501bfb3a6739b79c3c10e","vault.js":"72aa84128c329b58e3a161b527e8f25a3e533584d7b5560f128e92a82c1c113b","voice.js":"8a207e5a804725ac35456ba72104e799bbff3dc3d6b3123d868e5d55a4b4d0f2","register.js":"2469a51c244d354999bb04fbe48f99faaede76c299e444722cc3964b217c21b4","apple-touch-icon-152.png":"327236788c6ffda5b31b58a84b4b35a69433cb529e115ca9211409b51c44d77a","apple-touch-icon-167.png":"df31948a94ff4a33b22dc2bdb895bc6ad4403f338a92c8acfcfecfd6a6e30e85","apple-touch-icon-180.png":"91e03b7c78405e8cac86c9f10d9ef44d76ced34085e778b84db1b9a3353dc874"}
const routes = ["install","device","companion","alarm","voice"]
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
