import {uuid7} from "./core.js"
import {deviceVoice,speechTag} from './phrases.js'
import {locale,t} from './locale.js'
// A single owner for speech input and output. A closed screen cannot receive
// a late result. Recognition may use the system provider's online service.
// This switch only skips Pulse's own dialog. It cannot grant an OS permission.
const consentKey='pulse-dictation-v1'
export function rememberChoice(host=window){
  try{return host.localStorage?.getItem(consentKey)==='allow'}catch{return false}
}
export function rememberDictation(enabled,host=window){
  if(enabled)host.localStorage.setItem(consentKey,'allow')
  else host.localStorage.removeItem(consentKey)
}
export function createVoice(host = window) {
  let cancel, asked = false, serial = 0
  const stopVoice = () => cancel?.()
  const fallback = t('Нажмите микрофон клавиатуры для диктовки.','Use the microphone on your keyboard to dictate.')
  function listen(authorized=false) {
    stopVoice()
    const ios = host.webkit?.messageHandlers
    const id=uuid7(), useDevice=deviceVoice()
    const requested=useDevice?'device':locale
    const android = host.PulseAndroid || (ios?.pulseListen && {
      listen: () => ios.pulseListen.postMessage(requested),
      listenTurn: host.PulseIOSVoiceTurns ? ()=>ios.pulseListen.postMessage({id,locale:requested}):undefined,
      stopListening: () => ios.pulseStopListening.postMessage(host.PulseIOSVoiceTurns ? {id} : null)
    })
    const Voice = host.SpeechRecognition || host.webkitSpeechRecognition
    if (!android?.listen && !Voice) return Promise.reject(Error(fallback))
    if (!asked && !authorized && !rememberChoice(host) && !globalThis.confirm(t('Сервис распознавания может обрабатывать голос вне телефона. Не диктуйте секреты. Разрешить диктовку до блокировки Pulse?','Your speech provider may process audio outside this phone. Do not speak secrets. Allow dictation until Pulse locks?'))) return Promise.resolve('')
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
      const onVoice = ev => {
        if(android?.listenTurn){
          if(ev.detail?.id!==id)return
          if(ev.detail.error==='denied')finish('',t('Проверьте доступ к микрофону и распознаванию речи в настройках.','Check microphone and speech permissions in Settings.'))
          else if(ev.detail.error==='unavailable')finish('',fallback)
          else finish(ev.detail.text)
        }else if(typeof ev.detail==='string')finish(ev.detail)
      }
      cancel = () => finish('', null, true)
      timer = setTimeout(() => finish('', t('Время ожидания истекло. Попробуйте ещё раз.','Timed out. Please try again.'), true), 35000)
      try {
        if (android?.listen) {
          host.addEventListener('pulse-voice', onVoice)
          if(android.listenTurn)android.listenTurn(id,useDevice)
          else if(useDevice&&android.listenDevice)android.listenDevice()
          else android.listen()
        } else {
          rec = new Voice()
          rec.lang = speechTag()
          rec.continuous = rec.interimResults = false
          rec.onresult = event => finish(event.results?.[0]?.[0]?.transcript)
          rec.onend = () => finish('')
          rec.onerror = event => {
            if (['no-speech','aborted'].includes(event.error)) finish('')
            else finish('', event.error === 'not-allowed' ? t('Проверьте доступ к микрофону в настройках.','Check microphone access in Settings.') : fallback)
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
          u.lang = locale
          u.onend = () => finish(true)
          u.onerror = () => finish(false)
          host.speechSynthesis.speak(u)
        } else finish(false)
      } catch { finish(false, true) }
    })
  }
  return {listen, speak, stopVoice, reset(){ stopVoice(); asked=false }}
}
