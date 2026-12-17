// This script is included only by the standalone static export.
async function registerPulse() {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  if (!window.isSecureContext || !(location.protocol === 'https:' || (local && location.protocol === 'http:'))) return
  if (window.top !== window || window.PulseAndroid || window.webkit?.messageHandlers?.pickPhone ||
      window.ReactNativeWebView || /\bwv\b/.test(navigator.userAgent)) return
  const workers = navigator.serviceWorker
  if (!workers) return

  const scope = new URL('./', location.href).href
  const script = new URL('sw.js', scope).href
  await workers.register(script, {scope, updateViaCache:'none'})
  const ready = await workers.ready
  if (ready.scope !== scope || ready.active?.scriptURL !== script) return
  // An old registration can survive eviction of cached files.
  workers.addEventListener('message', function receive(event) {
    if (event.source !== ready.active || event.data !== 'pulse-offline-ready') return
    workers.removeEventListener('message', receive)
    document.documentElement.classList.add('offline-ready')
  })
  ready.active.postMessage('pulse-check-offline')
}

// Browsers can disallow persistent storage. The online UI remains usable.
registerPulse().catch(() => {})
