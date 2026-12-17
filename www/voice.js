// A single owner for speech input and output. A closed screen cannot receive
// a late result. Recognition may use the system provider's online service.
export function createVoice(host = window) {
  let cancel, asked = false, serial = 0
  const stopVoice = () => cancel?.()
  const fallback = 'Нажмите микрофон клавиатуры для диктовки.'
  function listen() {
    stopVoice()
    const ios = host.webkit?.messageHandlers
    const android = host.PulseAndroid || (ios?.pulseListen && {
      listen: () => ios.pulseListen.postMessage(null),
      stopListening: () => ios.pulseStopListening.postMessage(null)
    })
    const Voice = host.SpeechRecognition || host.webkitSpeechRecognition
    if (!android?.listen && !Voice) return Promise.reject(Error(fallback))
    if (!asked && !globalThis.confirm('Сервис распознавания может обрабатывать голос вне телефона. Не диктуйте секреты. Разрешить диктовку до блокировки Pulse?')) return Promise.resolve('')
    asked = true
    return new Promise((resolve, reject) => {
      let rec, timer, done = false
      function finish(text, err, abort = false) {
        if (done) return
        done = true
        clearTimeout(timer)
        cancel = undefined
        host.removeEventListener('pulse-voice', onVoice)
        if (rec) rec.onresult = rec.onend = rec.onerror = null
        try {
          if (android?.listen) { if (abort) android.stopListening() }
          else rec?.abort()
        } catch {}
        if (err) reject(Error(err))
        else resolve(typeof text === 'string' ? text.trim() : '')
      }
      const onVoice = ev => finish(ev.detail)
      cancel = () => finish('', null, true)
      timer = setTimeout(() => finish('', 'Время ожидания истекло. Попробуйте ещё раз.', true), 35000)
      try {
        if (android?.listen) {
          host.addEventListener('pulse-voice', onVoice)
          android.listen()
        } else {
          rec = new Voice()
          rec.lang = 'ru-RU'
          rec.continuous = rec.interimResults = false
          rec.onresult = event => finish(event.results?.[0]?.[0]?.transcript)
          rec.onend = () => finish('')
          rec.onerror = event => {
            if (['no-speech','aborted'].includes(event.error)) finish('')
            else finish('', event.error === 'not-allowed' ? 'Проверьте доступ к микрофону в настройках.' : fallback)
          }
          rec.start()
        }
      } catch { finish('', fallback, true) }
    })
  }
  function speak(text) {
    stopVoice()
    if (typeof text !== 'string' || !text.trim()) return Promise.resolve(false)
    return new Promise(resolve => {
      const android = host.PulseAndroid, id = String(++serial)
      let u, done = false
      const finish = (ok, abort = false) => {
        if (done) return
        done = true
        clearTimeout(timer)
        cancel = undefined
        if (u) u.onend = u.onerror = null
        host.removeEventListener('pulse-spoken', onSpoken)
        if (abort) try {
          if (android?.speak) android.stopSpeaking()
          else host.speechSynthesis?.cancel()
        } catch {}
        resolve(ok)
      }
      const onSpoken = ev => { if (ev.detail?.id === id) finish(ev.detail.ok === true) }
      cancel = () => finish(false, true)
      const timer = setTimeout(cancel, 90000)
      try {
        if (android?.speak) {
          host.addEventListener('pulse-spoken', onSpoken)
          android.speak(text, id)
        } else if (host.speechSynthesis && host.SpeechSynthesisUtterance) {
          u = new host.SpeechSynthesisUtterance(text)
          u.lang = 'ru-RU'
          u.onend = () => finish(true)
          u.onerror = () => finish(false)
          host.speechSynthesis.speak(u)
        } else finish(false)
      } catch { finish(false, true) }
    })
  }
  return {listen, speak, stopVoice, reset(){ stopVoice(); asked=false }}
}
