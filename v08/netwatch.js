// Start only after the owner has opted in and the current network was verified.
// The caller owns the session and supplies the check. No address is stored here.
export function watchNetwork({check, invalidate, host = window, interval = 60000}) {
  const {document, navigator} = host
  const connection = navigator?.connection
  let stopped = false, away = false, checking = false, pending = false, timer

  function pause() {
    if (timer !== undefined) host.clearInterval(timer)
    timer = undefined
  }
  function cleanup() {
    if (stopped) return
    stopped = true
    pause()
    host.removeEventListener('online', verify)
    host.removeEventListener('offline', fail)
    host.removeEventListener('pagehide', leave)
    host.removeEventListener('pageshow', restore)
    document.removeEventListener('visibilitychange', visibility)
    connection?.removeEventListener?.('change', verify)
  }
  function fail() {
    if (stopped) return
    cleanup()
    invalidate()
  }
  function visible() {
    return !stopped && !away && !document.hidden
  }
  async function verify() {
    if (!visible()) return
    // A reply may describe the previous network. Recheck once after a burst,
    // without starting concurrent requests or accepting a failed result.
    if (checking) {
      pending = true
      return
    }
    checking = true
    do {
      pending = false
      let ok = false
      try { ok = await check() } catch {}
      if (ok !== true) return fail()
    } while (pending && visible())
    checking = false
  }
  function start() {
    if (visible() && timer === undefined) timer = host.setInterval(verify, interval)
  }
  function visibility() {
    if (!visible()) return pause()
    start()
    verify()
  }
  function leave() {
    away = true
    pause()
  }
  function restore(event) {
    if (!away && !event.persisted) return
    away = false
    visibility()
  }

  host.addEventListener('online', verify)
  host.addEventListener('offline', fail)
  host.addEventListener('pagehide', leave)
  host.addEventListener('pageshow', restore)
  document.addEventListener('visibilitychange', visibility)
  connection?.addEventListener?.('change', verify)
  if (navigator?.onLine === false) queueMicrotask(fail)
  else start()
  return cleanup
}
