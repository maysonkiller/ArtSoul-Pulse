import {t} from './locale.js'

// Audio-only diagnostic for engines with getUserMedia but no MediaRecorder.
// Always use the stream already acquired by the tap. Allocate at most 5 s.
function pcmProbe(host, stream, ctx) {
  const rate = ctx.sampleRate
  const bytes = new DataView(new ArrayBuffer(44 + 10 * rate))
  const source = ctx.createMediaStreamSource(stream)
  const node = ctx.createScriptProcessor(4096,1,1)
  let end = 44
  return {
    state:'inactive',
    mimeType:'audio/wav',
    start() {
      this.state = 'recording'
      node.onaudioprocess = event => {
        const samples = event.inputBuffer.getChannelData(0)
        for(let i=0; i<samples.length && end<bytes.byteLength; i++,end+=2){
          const sample = Math.max(-1,Math.min(1,samples[i]))
          bytes.setInt16(end,Math.round(sample * 32767),true)
        }
      }
      source.connect(node)
      node.connect(ctx.destination)
    },
    stop() {
      this.state = 'inactive'
      node.onaudioprocess = null
      source.disconnect()
      node.disconnect()
      if(end>44 && this.ondataavailable){
        const label = (offset,tag) => {
          for(let i=0; i<tag.length; i++)bytes.setUint8(offset+i,tag.charCodeAt(i))
        }
        label(0,'RIFF')
        bytes.setUint32(4,end-8,true)
        label(8,'WAVEfmt ')
        bytes.setUint32(16,16,true)
        bytes.setUint16(20,1,true)
        bytes.setUint16(22,1,true)
        bytes.setUint32(24,rate,true)
        bytes.setUint32(28,rate*2,true)
        bytes.setUint16(32,2,true)
        bytes.setUint16(34,16,true)
        label(36,'data')
        bytes.setUint32(40,end-44,true)
        this.ondataavailable({data:new host.Blob([bytes.buffer.slice(0,end)],{type:this.mimeType})})
      }
      new Uint8Array(bytes.buffer).fill(0)
      this.onstop?.()
    }
  }
}

// A short loopback test, independent of speech recognition and model access.
export function mountMicTest(root, {notify, beforeStart} = {}) {
  const doc = root.ownerDocument, host = doc.defaultView
  root.innerHTML = `<section class="mic-test card" aria-labelledby="micHeading">
    <h2 id="micHeading">${t('Проверка микрофона','Microphone test')}</h2>
    <p class="fine">${t('Скажите пару слов и послушайте себя. Звук остаётся в памяти этой страницы и стирается при выходе.','Say a few words and listen back. Audio stays in this page’s memory and is erased when you leave.')}</p>
    <button id="micRecord" class="primary" type="button">${t('Записать 5 секунд','Record 5 seconds')}</button>
    <div id="micDisplay" hidden>
      <span id="micElapsed"></span>
      <meter id="micLevel" min="0" max="1" value="0" aria-label="${t('Уровень звука','Audio level')}"></meter>
    </div>
    <button id="micStop" class="secondary" type="button" hidden>${t('Стоп','Stop')}</button>
    <button id="micPlay" class="primary" type="button" hidden></button>
    <button id="micErase" class="secondary" type="button" hidden>${t('Стереть запись','Erase recording')}</button>
    <div id="micState" class="fine" role="status"></div>
  </section>`
  const panel = root.querySelector('.mic-test')
  const el = name => panel.querySelector('#mic' + name)
  const record = el('Record'), stop = el('Stop'), play = el('Play'), erase = el('Erase')
  const state = el('State'), display = el('Display'), elapsed = el('Elapsed'), level = el('Level')
  const playLabel = t('Прослушать','Play recording')
  let session, player, url, closed = false

  function release(s) {
    host.clearTimeout(s.limit)
    host.clearInterval(s.tick)
    s.stream?.getTracks().forEach(track => track.stop())
    s.stream = null
    if (s.context) {
      try { s.context.close().catch(() => {}) } catch {}
      s.context = null
    }
  }

  function reset() {
    const s = session
    session = null
    if (s) {
      host.clearTimeout(s.watchdog)
      if (s.rec) {
        s.rec.ondataavailable = s.rec.onstop = s.rec.onerror = null
        try { if (s.rec.state !== 'inactive') s.rec.stop() } catch {}
      }
      release(s)
      s.parts.length = 0
    }
    if (player) {
      player.onended = player.onerror = null
      player.pause()
      player.removeAttribute('src')
      player.load()
      player.remove()
      player = null
    }
    if (url) host.URL.revokeObjectURL(url)
    url = null
    level.value = 0
    elapsed.textContent = state.textContent = ''
    display.hidden = stop.hidden = play.hidden = erase.hidden = true
    record.hidden = false
  }

  function fail(message) {
    reset()
    state.textContent = message
    notify?.(message)
  }

  function showClip(s) {
    if (session !== s || s.finalized) return
    s.finalized = true
    host.clearTimeout(s.watchdog)
    release(s)
    display.hidden = stop.hidden = true
    try {
      const type = s.parts[0]?.type || s.rec.mimeType
      const blob = new host.Blob(s.parts, {type})
      s.parts.length = 0
      if (!blob.size) return fail(t('Нет записи. Попробуйте ещё раз.','No audio recorded. Please try again.'))
      url = host.URL.createObjectURL(blob)
      player = doc.createElement('audio')
      player.hidden = true
      player.onended = () => { play.textContent = playLabel }
      player.onerror = () => playbackError(s)
      player.src = url
      panel.append(player)
      play.hidden = erase.hidden = false
      play.textContent = playLabel
      state.textContent = t('Запись готова. Проверьте, слышно ли голос.','Recording ready. Listen for your voice.')
    } catch { fail(t('Не удалось открыть запись.','Could not open the recording.')) }
  }

  function playbackError(s) {
    if (session === s) fail(t('Браузер не смог воспроизвести запись. Попробуйте записать ещё раз.','Playback failed. Try recording again.'))
  }

  play.onclick = async () => {
    if (!player) return
    const s = session
    if (!player.paused) {
      player.pause()
      play.textContent = playLabel
      return
    }
    play.textContent = t('Пауза','Pause')
    try { await player.play() }
    catch (error) { if (error?.name !== 'AbortError') playbackError(s) }
  }
  erase.onclick = () => {
    reset()
    state.textContent = t('Запись стёрта.','Recording erased.')
  }

  const interrupted = t('Запись прервалась. Проверьте, свободен ли микрофон.','Recording interrupted. Check whether the microphone is in use.')
  function finish(s) {
    if (session !== s || s.finishing || s.finalized) return
    if (!s.rec) return reset()
    s.finishing = true
    stop.hidden = display.hidden = true
    state.textContent = t('Готовлю запись…','Preparing audio…')
    s.watchdog = host.setTimeout(() => { if (session === s) fail(interrupted) }, 4000)
    try {
      if (s.rec.state !== 'inactive') s.rec.stop()
      release(s)
    } catch { fail(interrupted) }
  }
  stop.onclick = () => { if (session) finish(session) }

  record.onclick = async () => {
    if (closed || session || doc.hidden || !panel.isConnected) return
    if (host.isSecureContext === false) return fail(t('Для микрофона откройте сайт по HTTPS.','Open the site over HTTPS to use the microphone.'))
    const AudioContext = host.AudioContext || host.webkitAudioContext
    if (!host.navigator.mediaDevices?.getUserMedia || (!host.MediaRecorder && !AudioContext?.prototype?.createScriptProcessor)) {
      return fail(t('Запись недоступна. Откройте страницу в Safari или Chrome.','Recording is unavailable. Open the page in Safari or Chrome.'))
    }
    const s = session = {parts:[]}
    record.hidden = true
    stop.hidden = false
    state.textContent = t('Жду доступа к микрофону…','Waiting for microphone access…')
    try {
      const ready = beforeStart?.()
      if (ready?.then) await ready
      if (session !== s) return
      if (doc.hidden || !panel.isConnected) return reset()
      const request = host.navigator.mediaDevices.getUserMedia({audio:true})
      // iOS may require creating the optional level meter during the tap.
      try {
        s.context = new AudioContext()
        s.context.resume().catch(() => {})
      } catch {}
      const stream = await request
      if (session !== s || doc.hidden || !panel.isConnected) {
        stream.getTracks().forEach(track => track.stop())
        if (session === s) reset()
        return
      }
      s.stream = stream
      const rec = s.rec = host.MediaRecorder ? new host.MediaRecorder(stream) : pcmProbe(host,stream,s.context)
      rec.ondataavailable = event => {
        if (session === s && !s.finalized && event.data?.size) s.parts.push(event.data)
      }
      rec.onerror = () => { if (session === s) fail(interrupted) }
      rec.onstop = () => showClip(s)
      level.hidden = true
      let measure
      try {
        const analyser = s.context.createAnalyser()
        analyser.fftSize = 1024
        s.context.createMediaStreamSource(stream).connect(analyser)
        const samples = new Uint8Array(analyser.fftSize)
        measure = () => {
          if (s.context?.state !== 'running') return
          analyser.getByteTimeDomainData(samples)
          let peak = 0
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128))
          level.hidden = false
          level.value = peak / 128
        }
      } catch {} // Timing and playback also work without Web Audio.
      rec.start()
      const start = host.performance.now()
      const progress = () => {
        const seconds = Math.min(5, (host.performance.now() - start) / 1000)
        elapsed.textContent = seconds.toFixed(1) + t(' / 5 с',' / 5 s')
        measure?.()
      }
      state.textContent = t('Идёт запись. Скажите пару слов.','Recording. Say a few words.')
      display.hidden = false
      s.limit = host.setTimeout(() => finish(s), 5000)
      s.tick = host.setInterval(progress, 100)
      progress()
    } catch (error) {
      if (session !== s) return
      if (['NotAllowedError','SecurityError'].includes(error?.name)) {
        fail(t('Нет доступа. Разрешите микрофон для этого сайта в браузере и для браузера в настройках устройства.','Allow microphone access for this site in your browser and for the browser in device settings.'))
      } else if (error?.name === 'NotFoundError') {
        fail(t('Микрофон не найден. Проверьте подключение.','Microphone not found. Check the connection.'))
      } else fail(interrupted)
    }
  }

  const hide = () => { if (doc.hidden) reset() }
  doc.addEventListener('visibilitychange', hide)
  host.addEventListener('pagehide', reset)
  function cleanup() {
    if (closed) return
    closed = true
    doc.removeEventListener('visibilitychange', hide)
    host.removeEventListener('pagehide', reset)
    reset()
    record.onclick = stop.onclick = play.onclick = erase.onclick = null
    panel.remove()
  }
  cleanup.reset = reset
  return cleanup
}
