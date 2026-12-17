import {uuid7} from './core.js'
import {deviceVoice,speechTag} from './phrases.js'
import {locale,t} from './locale.js'

// This choice only skips Pulse's own dialog. It cannot grant an OS permission.
const consentKey='pulse-dictation-v1'
export function rememberChoice(host=window){
  try{return host.localStorage?.getItem(consentKey)==='allow'}catch{return false}
}
export function rememberDictation(enabled,host=window){
  if(enabled)host.localStorage.setItem(consentKey,'allow')
  else host.localStorage.removeItem(consentKey)
}

const progress = {
  starting:t('Включаю микрофон…','Starting microphone…'),
  listening:t('Слушаю…','Listening…'),
  hearing:t('Слышу речь…','Hearing speech…'),
  partial:t('Распознаю…','Transcribing…'),
  processing:t('Жду результат…','Waiting for the transcript…')
}
const errors = {
  denied:t('Проверьте доступ к микрофону и распознаванию речи в настройках.','Check microphone and speech permissions in Settings.'),
  unavailable:t('Распознавание речи недоступно.','Speech recognition is unavailable.'),
  'no-speech':t('Не удалось расслышать речь.','No speech detected.'),
  incomplete:t('Распознавание не завершилось. Команда не выполнена.','The transcript was incomplete. No command was run.'),
  network:t('Нет связи со службой распознавания речи.','Can’t reach the speech recognition service.'),
  'audio-capture':t('Не удалось включить микрофон. Проверьте, не занят ли он.','Can’t start the microphone. Check whether it’s in use.'),
  language:t('Этот язык недоступен. Проверьте язык диктовки в Pulse.','Language unavailable. Check your dictation language in Pulse.'),
  timeout:t('Служба распознавания не ответила.','Speech recognition did not respond.'),
  aborted:t('Распознавание прервано.','Speech recognition was interrupted.')
}
function speechError(code, suggestSafari=false) {
  if (typeof code!=='string') code=typeof code?.code==='string' ? code.code : code?.name
  if (['not-allowed','service-not-allowed','NotAllowedError','SecurityError'].includes(code)) code='denied'
  if (code==='AbortError') code='aborted'
  if (['NotFoundError','NotReadableError'].includes(code)) code='audio-capture'
  if (code==='language-not-supported') code='language'
  if (typeof code!=='string' || !Object.hasOwn(errors,code)) code='unavailable'
  const hint = suggestSafari
    ? t('Выберите в меню «Открыть в Safari» или продиктуйте текст в поле ввода через микрофон клавиатуры.','Choose “Open in Safari” from the menu or tap the text field and use the microphone on your keyboard.')
    : t('Нажмите в поле ввода и продиктуйте текст через микрофон клавиатуры.','Tap the text field and use the microphone on your keyboard.')
  return Object.assign(Error(errors[code]+' '+hint),{code})
}

function nativeVoice(host) {
  if (host.PulseAndroid?.listenTurn || host.PulseAndroid?.listen) return host.PulseAndroid
  const ios = host.webkit?.messageHandlers
  if (!ios?.pulseListen) return
  const tagged = host.PulseIOSVoiceTurns
  return {
    listen: () => ios.pulseListen.postMessage(locale),
    listenDevice: () => ios.pulseListen.postMessage('device'),
    listenTurn: tagged ? (id,device) => ios.pulseListen.postMessage({id,locale:device?'device':locale}) : undefined,
    stopListening: id => ios.pulseStopListening.postMessage(tagged ? {id} : null)
  }
}

// A single owner for speech input and output. Only a final transcript resolves
// listen() with text. Progress belongs to this turn alone and is never stored.
export function createVoice(host = window) {
  let cancel, asked = false, serial = 0, needsTap, nextProvider
  function stopVoice() {
    nextProvider = undefined
    cancel?.()
  }
  const nav = host.navigator || {}
  const apple = /iPhone|iPad|iPod|CriOS/.test(nav.userAgent) || (nav.platform==='MacIntel' && nav.maxTouchPoints>1)
  const suggestSafari = apple && (!/Safari/.test(nav.userAgent) || /CriOS|FxiOS|EdgiOS|OPiOS|GSA|ChatGPT/.test(nav.userAgent))
  function input() {
    const local = host.PulseLocalSpeech
    if (local?.enabled?.()) return {provider:local,local}
    const native = nativeVoice(host)
    if (native) return {provider:host.PulseAndroid || 'ios',native}
    const Voice = host.SpeechRecognition || host.webkitSpeechRecognition
    return typeof Voice==='function' ? {provider:Voice,Voice} : {}
  }
  const canListen = () => !!input().provider
  // A browser may expose speech recognition but still require a fresh tap.
  // Keep manual retry available even after a WebKit permission or startup error.
  function canAutoListen() {
    const {provider} = input()
    return !!provider && provider!==needsTap
  }

  function listen(authorized=false, onStatus, mode) {
    // The local model has its own opt-in. It never grants consent to a
    // different provider, even if the device microphone fails to start.
    const {provider,local,native,Voice} = input()
    const auto = mode==='auto', dialog = auto || mode==='dialog'
    // Only an explicitly started dialogue may renew its own turn. Never open
    // a prompt, switch providers or interrupt active audio from a stale timer.
    if (auto && cancel) return Promise.reject(speechError('aborted'))
    if ((dialog && host.document?.hidden) || (auto && (!nextProvider || nextProvider!==provider))) {
      nextProvider = undefined
      return Promise.reject(speechError('aborted'))
    }
    stopVoice()
    if (!provider) return Promise.reject(speechError('unavailable',suggestSafari))
    // Companion confirms continuous listening and provider disclosure together.
    // That choice doesn't grant permission for subsequent single dictations.
    if (!dialog && !local && !authorized) {
      if (!asked && !rememberChoice(host) && !globalThis.confirm(t('Сервис распознавания может обрабатывать голос вне телефона. Не диктуйте секреты. Разрешить диктовку до блокировки Pulse?','Your speech provider may process audio outside this phone. Do not speak secrets. Allow dictation until Pulse locks?'))) return Promise.resolve('')
      asked = true
    }
    if (needsTap===provider) needsTap = undefined
    const id = native?.listenTurn ? uuid7() : null
    const lang = speechTag()
    return new Promise((resolve, reject) => {
      let rec, deadline, silence, done=false, partial=false, stopping=false, started=false
      function status(phase,text='') {
        if (done || !Object.hasOwn(progress,phase)) return
        onStatus?.({phase,message:progress[phase],text,lang})
      }
      function finish(text, err, abort = false) {
        if (done) return
        done = true
        clearTimeout(deadline)
        clearTimeout(silence)
        cancel = undefined
        if (native) {
          host.removeEventListener('pulse-voice', onVoice)
          host.removeEventListener('pulse-voice-progress', onProgress)
        }
        if (rec) {
          rec.onstart = rec.onaudiostart = rec.onspeechstart = rec.onspeechend = rec.onaudioend = null
          rec.onresult = rec.onnomatch = rec.onend = rec.onerror = null
        }
        try {
          if (local && abort) local.cancel()
          if (native && abort) {
            if (host.PulseAndroid) native.stopListening()
            else native.stopListening(id)
          }
          if (rec) rec.abort()
        } catch {}
        if (err) {
          const error = speechError(err,Voice && suggestSafari)
          // A silent failure to start WebKit isn't a quiet microphone.
          if (error.code!=='no-speech' || partial || (Voice && !started)) needsTap = provider
          else if (dialog) nextProvider = provider
          if (local && typeof err.userMessage==='string' && err.userMessage.trim()) error.message=err.userMessage
          reject(error)
        } else {
          if (dialog && text) nextProvider = provider
          resolve(text)
        }
      }
      function noResult() {
        return partial ? 'incomplete' : 'no-speech'
      }
      function finalText(value) {
        const text = typeof value==='string' ? value.trim() : ''
        finish(text, text ? null : noResult())
      }
      const onProgress = ({detail}) => {
        if (id===null || detail?.id!==id) return
        const caption = detail.phase==='partial' && typeof detail.text==='string' ? detail.text.trim() : ''
        if (caption) partial=true
        status(detail.phase,caption)
      }
      const onVoice = ({detail}) => {
        if (id===null) {
          if (typeof detail==='string') finalText(detail)
        } else if (detail?.id===id) {
          if (detail.error) finish('',detail.error)
          else if (detail.isFinal===false || detail.phase) onProgress({detail})
          else finalText(detail.text)
        }
      }

      // Request a final result after a pause. stop() can still yield a result,
      // whereas abort() on explicit cancellation must never deliver anything.
      function flush() {
        if (done || stopping) return
        stopping=true
        clearTimeout(silence)
        status('processing')
        if (done) return
        silence=setTimeout(()=>finish('',noResult()),4500)
        try { rec.stop() } catch { finish('',noResult()) }
      }
      function pauseAfter(ms) {
        if (done || stopping) return
        clearTimeout(silence)
        silence=setTimeout(flush,ms)
      }
      function onResult({results}) {
        if (done) return
        // Web Speech supplies the whole list again, including earlier final
        // segments. Never run just the first segment of a still changing request.
        const parts = Array.from(results || [])
        const text = parts.map(part=>part?.[0]?.transcript).filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean).join(' ')
        if (parts.length && parts.every(part=>part?.isFinal===true)) return finalText(text)
        if (!text) return
        partial=true
        status('partial',text)
        pauseAfter(2400)
      }

      cancel = () => finish('', null, true)
      deadline = setTimeout(() => finish('', partial?'incomplete':'timeout', true), Voice?30000:60000)
      try {
        status('starting')
        if (done) return
        if (local) {
          const task = local.listen(update => {
            if (done || !update) return
            if (update.phase==='partial') partial=true
            onStatus?.(update)
          },mode)
          Promise.resolve(task).then(finalText,error=>finish('',error || 'unavailable',true))
        } else if (native) {
          host.addEventListener('pulse-voice', onVoice)
          host.addEventListener('pulse-voice-progress', onProgress)
          if (native.listenTurn) native.listenTurn(id,deviceVoice())
          else if (deviceVoice() && native.listenDevice) native.listenDevice()
          else native.listen()
        } else {
          rec = new Voice()
          rec.lang = lang
          rec.continuous = false
          rec.interimResults = true
          rec.onstart = rec.onaudiostart = () => {
            if (done || started) return
            started=true
            status('listening')
            pauseAfter(9000)
          }
          rec.onspeechstart = () => { status('hearing'); pauseAfter(16000) }
          rec.onspeechend = () => pauseAfter(450)
          rec.onaudioend = () => {
            if (done || stopping) return
            stopping=true
            clearTimeout(silence)
            silence=setTimeout(()=>finish('',noResult()),4500)
            status('processing')
          }
          rec.onresult = onResult
          rec.onend = () => finish('',started || partial ? noResult() : 'aborted')
          rec.onnomatch = () => finish('',noResult())
          rec.onerror = event => finish('',event.error==='no-speech' ? noResult() : event.error || 'unavailable')
          silence = setTimeout(()=>finish('','timeout'),12000)
          rec.start()
        }
      } catch (error) { finish('',error || 'unavailable',true) }
    })
  }
  function speak(text, {keepDialog=false}={}) {
    // A reply belongs to the dialogue. Preserve the next turn across playback
    // for the visible conversation, never through an explicit stop or timeout.
    cancel?.()
    if (typeof text !== 'string' || !text.trim()) {
      nextProvider = undefined
      return Promise.resolve(false)
    }
    return new Promise(resolve => {
      const android = host.PulseAndroid, id = String(++serial)
      let u, timer, done = false
      const finish = (ok, abort = false) => {
        if (done) return
        done = true
        clearTimeout(timer)
        cancel = undefined
        if (!ok && (abort || !keepDialog)) nextProvider = undefined
        if (u) u.onstart = u.onend = u.onerror = null
        if (android?.speak) host.removeEventListener('pulse-spoken', onSpoken)
        if (abort) try {
          if (android?.speak) android.stopSpeaking()
          else host.speechSynthesis?.cancel()
        } catch {}
        resolve(ok)
      }
      const onSpoken = ev => { if (ev.detail?.id === id) finish(ev.detail.ok === true) }
      cancel = () => finish(false, true)
      // Some iOS browsers silently refuse synthesis without a fresh gesture.
      // Bound the start separately so the replay button becomes usable quickly.
      const duration = Math.min(90000,Math.max(8000,3000+text.length*150))
      timer = setTimeout(cancel,android?.speak ? duration : 4000)
      try {
        if (android?.speak) {
          host.addEventListener('pulse-spoken', onSpoken)
          android.speak(text, id)
        } else if (host.speechSynthesis && host.SpeechSynthesisUtterance) {
          const synth = host.speechSynthesis
          u = new host.SpeechSynthesisUtterance(text)
          u.lang = locale
          u.onstart = () => {
            if (done) return
            clearTimeout(timer)
            timer=setTimeout(cancel,duration)
          }
          u.onend = () => finish(true)
          u.onerror = () => finish(false)
          if (synth.paused) synth.resume()
          synth.speak(u)
        } else finish(false)
      } catch { finish(false, true) }
    })
  }
  return {listen, canListen, canAutoListen, speak, stopVoice, reset(){ stopVoice(); asked=false }}
}
