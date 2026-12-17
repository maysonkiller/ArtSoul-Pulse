// ArtSoul Pulse static export
const version = '023083252a4a6dd435188b38bcbb9a120fc9bb2b6d74a3cdcbd34d0de5b5863b'
const hashes = {"alarm.css":"3162c0ad8163e505cee547c443b85b9b5708e2d2bdaa0a05898d3fa1712d1699","alarm.js":"c1346cab2af1c59353b8793a04dcf8020bc338356171cd4ad0b144c8e5cff7c5","app.js":"a0c210250d4a60fe6f79706fa74553aeedb967e5d66bc1250a47422d4797e3c7","app.webmanifest":"298eb197a047550bbbcc14434b6570fb024295fec429d99211cd16d0ead0fa18","companion.css":"233dec3dc6dbc27fd53a073d108236e4c12fc0c04c67d90f7ebb2e691d436835","companion.js":"11e6a69819095dc63b9df26b8e164446689a3ca68c25ab32e3b24779766a44a6","controls.js":"f86c1f40c366fb279aeb174e053bf02fefffe83e759efc1da414d2476516c71c","core.js":"64bbe22b8a35f2de356dd817b7500a09e3d84fe4f93ce7056d8eab2a39feb752","device.css":"91daa438b8a32216b0d6a1e023b49d939b48c78d2d5f10993319b2b6da58c66d","device.js":"9470f1bb95653900841e192ca70ec686bff342d025cd96c8c63bcbd42abbac7c","icon-192.png":"0ea0bf0ab501a2219a6c85c68600205945914cc219b5e821924345ace180fe7a","icon-512.png":"520e6a3f272cb7426f0bee63276da68812f389bbec3ac2f3205c317b2a087a8a","index.html":"21fa918765214e98d71afc007cd8a76537a13c50d478069079d0f0bf01ed767a","locale.js":"620906199bc378fd991c16efa43372585339177d7b551bd23f204b74654c53ba","mark.svg":"fd40536389f3071c12bafa45e314dbdf84caf8c508aafd886558c6b6a526af38","media.css":"9199dd7f8e475c0ded97d87f39fcce58748a1d1576679bb032e06018777ab936","media.js":"bb800e3902d20118b72f3b184b5979581891ecf05a6a1271b984eaaa2e09cc70","phrases.js":"011e8b1504fc34a7a7a19f526ad177322c60239128f72cea3d9b5c08880e4e45","plan.js":"b2ceb13c476f60ec2b4c1822f7a8b1cbae00781d8155596060fc7d5383140345","style.css":"7d56cf6b6f6d36e55a443bba58731ade77412edb9be2de97bce990dc90d849b8","local-listen.js":"f0a42f6f50ba4da1272e70f8310fea0a354b0d93be38d328b8c05bba9e503c8a","mic-test.js":"ca45a544aee010209b81dd98986cd2a8aebfe03f3b78b6885319473b53699a1b","workspace.js":"26c98ca92331a505ecbf079108c3ccb3a9dc1b9fc7b12c64b7afc0f7300b4210","launcher.js":"ad8b969dd94b21d63ba752a5d280e504519ad117d5f3095cab34c2725c7779d7","ui.js":"2cb1d35cceddd530c0547a9cb9d88b03f55932da1b4501bfb3a6739b79c3c10e","vault.js":"72aa84128c329b58e3a161b527e8f25a3e533584d7b5560f128e92a82c1c113b","voice.js":"ae45c37995a2880d8e7ce2469300075d697f66d473273ea9e714c31c208255d2","register.js":"2469a51c244d354999bb04fbe48f99faaede76c299e444722cc3964b217c21b4","apple-touch-icon-152.png":"327236788c6ffda5b31b58a84b4b35a69433cb529e115ca9211409b51c44d77a","apple-touch-icon-167.png":"df31948a94ff4a33b22dc2bdb895bc6ad4403f338a92c8acfcfecfd6a6e30e85","apple-touch-icon-180.png":"91e03b7c78405e8cac86c9f10d9ef44d76ced34085e778b84db1b9a3353dc874"}
const routes = ["install","listen","workspace","device","companion","alarm","voice"]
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
