// ArtSoul Pulse static export
const version = 'c6a61812d464cbbae7f11b8e48a0391902ca868626a413576add7fb037ff2a98'
const hashes = {"alarm.css":"3c4f0387ee6ca3f615f4a046cd925e2d85aa54731fa700f79687e9371fdafffc","alarm.js":"86b0b3455e39d59d5ff281bd7a6a9d60dbbcf893d8681d84eae8c05e6fc2bf83","app.js":"7b7e0bd731d4388018298fc0c07d5fcef429247fd100fd21167c519353057d67","app.webmanifest":"298eb197a047550bbbcc14434b6570fb024295fec429d99211cd16d0ead0fa18","companion.css":"5bf06ecbff77809d461c428a9320ee2b1a811f2fbddcfe05033cc01ed9645bf5","companion.js":"4d14ba7b1c019bfab0c608e2f921d61e5a8628fa6435f379132d54510f6ce937","controls.js":"f86c1f40c366fb279aeb174e053bf02fefffe83e759efc1da414d2476516c71c","core.js":"3c6a6d7549a33170dcc9ffaa5f42d23aa979b61eff6a4c658b9d3e45a0a0cb65","device.css":"91daa438b8a32216b0d6a1e023b49d939b48c78d2d5f10993319b2b6da58c66d","device.js":"2b86a03adb56b86eb34272eefaf06a908b76bef5a421d854a01a4ab4c8e87c47","icon-192.png":"0ea0bf0ab501a2219a6c85c68600205945914cc219b5e821924345ace180fe7a","icon-512.png":"520e6a3f272cb7426f0bee63276da68812f389bbec3ac2f3205c317b2a087a8a","index.html":"cd42505c48452dcfe7359a1b44817de2d3d4c777406abd2f486bbc684f4fa822","linked-devices.js":"db47048b48070cfdd3a7198cf8e42a778498ba8d7b2c2295ae9633faf61349cd","linked-devices.css":"63db426fe2efeaab5865953f7e0fc75684c6c0bb8e093a649059a9b0aa209d15","receiver.js":"365f8be1be357eed17486c37719b9fa2a48af2a828de80030932e11b076a9cbb","receiver.css":"6ee543c718c6f0c585bf759d36db6f30d1c8a0f20216489bb35ce6f5d316a6be","linked-hub.js":"e3f1020a7a7e76a645c1ed657473721be54e14e263205d7325d3d12b31060d18","remote-voice.js":"c397c42d19de3d17bf4469ba975928625e3ea40838b910c09111275015b112c4","app-link.js":"47a805df717833afc6cc25155dda3320ba02050303599dba54c0a3eb28a4c2a8","locale.js":"620906199bc378fd991c16efa43372585339177d7b551bd23f204b74654c53ba","mark.svg":"fd40536389f3071c12bafa45e314dbdf84caf8c508aafd886558c6b6a526af38","media.css":"9199dd7f8e475c0ded97d87f39fcce58748a1d1576679bb032e06018777ab936","media.js":"bb800e3902d20118b72f3b184b5979581891ecf05a6a1271b984eaaa2e09cc70","phrases.js":"011e8b1504fc34a7a7a19f526ad177322c60239128f72cea3d9b5c08880e4e45","plan.js":"199da6737d2747da746da2fc3a5a501d18dcecae2305aeedbbcf2395cd4781b5","style.css":"02e3e81f5451bf1fd23db7d1e8ad4a1e7fa52dfecfbecde17167748222e98c8c","local-listen.js":"9dbacfbc790897a758afe8ea93c866863952e21cc072a3e5ae22b3d6f0994e8e","mic-test.js":"ca45a544aee010209b81dd98986cd2a8aebfe03f3b78b6885319473b53699a1b","workspace.js":"26c98ca92331a505ecbf079108c3ccb3a9dc1b9fc7b12c64b7afc0f7300b4210","launcher.js":"bea42983f355ad576f97184544a45056365922d2a3e91dfbededa4adb1423c3f","ui.js":"2cb1d35cceddd530c0547a9cb9d88b03f55932da1b4501bfb3a6739b79c3c10e","vault.js":"fc833756633b5675fe53ce6fc6b57a67549d030db9030ec05cf81c73c9e81cb5","note-result.js":"2aafea45bb7928366a5647155182b6e289b8ec6fb53a33a6b57d0f0191081650","results.js":"483bd055b30264718f92fb3d32a84992fce3fcd46fd28407abacfffa834c09ee","network.js":"9951fe85c095bd9e8b2b1e319ba3b21c1bb522b01f65c53111863760f9099571","netwatch.js":"bb11b8025e3b0e36c017ada6689416fb7cd2fe2c91d2925b12600d78571babee","handoff.js":"5b3c1d96e2590dcc9993e54b24f092717daaaadd736d7a5859a626670cc02285","voice.js":"bcdc195a37fae0a9c7092c2dbf9052bc806c6404324701be7120ac87c188272e","register.js":"2469a51c244d354999bb04fbe48f99faaede76c299e444722cc3964b217c21b4","apple-touch-icon-152.png":"327236788c6ffda5b31b58a84b4b35a69433cb529e115ca9211409b51c44d77a","apple-touch-icon-167.png":"df31948a94ff4a33b22dc2bdb895bc6ad4403f338a92c8acfcfecfd6a6e30e85","apple-touch-icon-180.png":"91e03b7c78405e8cac86c9f10d9ef44d76ced34085e778b84db1b9a3353dc874"}
const routes = ["install","listen","workspace","chat","account","protect","settings","device","companion","alarm","voice"]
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
