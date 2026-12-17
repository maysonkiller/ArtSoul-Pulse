import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as flush} from 'node:timers/promises'
import {localEngine} from '../www/local-listen.js'
import {createVoice} from '../www/voice.js'

// Keep the real engine and voice adapter. The browser, microphone and Vosk
// worker are in-memory substitutes, with no network or device permissions.
function setup(t, {load = true, permission} = {}) {
  t.mock.timers.enable({apis:['setTimeout']})
  const tracks = [], contexts = [], recognizers = [], models = [], settings = new Map()
  let browserStarts = 0
  const host = new EventTarget()
  host.document = {baseURI:'https://pulse.test/', hidden:false}
  host.isSecureContext = true
  host.Worker = class {}
  host.WebAssembly = {}
  host.localStorage = {
    getItem:key => settings.get(key) ?? null,
    setItem:(key, value) => settings.set(key, value),
    removeItem:key => settings.delete(key)
  }
  host.SpeechRecognition = class {
    start() { browserStarts++; this.onerror({error:'not-allowed'}) }
    abort() {}
  }
  host.navigator = {
    userAgent:'iPhone CriOS/123.0',
    mediaDevices:{async getUserMedia(options) {
      assert.equal(options.video, false)
      assert.equal(options.audio.channelCount, 1)
      const track = {enabled:true, readyState:'live', stops:0,
        stop() { this.stops++; this.readyState = 'ended' }}
      tracks.push(track)
      await permission?.(tracks.length)
      return {getTracks:() => [track]}
    }}
  }
  const audioNode = () => ({
    connect(to) { this.connected = to },
    disconnect() { this.connected = null }
  })
  host.AudioContext = class {
    constructor() { contexts.push(this) }
    sampleRate = 48000
    destination = {}
    async resume() { this.state = 'running' }
    async close() { this.state = 'closed' }
    createMediaStreamSource(stream) {
      assert.equal(stream.getTracks()[0].enabled, true)
      return this.source = audioNode()
    }
    createScriptProcessor() { return this.processor = audioNode() }
  }
  class KaldiRecognizer {
    constructor(rate, grammar) {
      this.grammar = grammar
      this.rate = rate
      recognizers.push(this)
    }
    events = {}
    on(name, fn) { this.events[name] = fn }
    setWords(value) { this.words = value }
    acceptWaveformFloat(samples, rate) { this.frame = {samples, rate} }
    retrieveFinalResult() { this.requestedFinal = true }
    remove() { this.removed = true }
    partial(partial) { this.events.partialresult({result:{partial}}) }
    final(text, conf = 1) {
      const result = text.split(' ').map(word => ({word, conf}))
      this.events.result({result:{text, result}})
    }
  }
  host.Vosk = {Model:class {
    constructor() {
      models.push(this)
      this.KaldiRecognizer = KaldiRecognizer
      this.worker = Object.assign(new EventTarget(), {terminate:() => { this.terminated = true }})
    }
    on(name, fn) {
      if (name === 'load') queueMicrotask(() => { this.ready = load; fn({result:load}) })
    }
  }}
  const local = host.PulseLocalSpeech = localEngine(host)
  const voice = createVoice(host)
  t.after(() => {
    voice.reset()
    local.close()
    assert.equal(browserStarts, 0, 'local voice must never fall back to browser recognition')
  })
  return {local, voice, host, settings, tracks, contexts, models, recognizers}
}

test('preparing the model does not start recording and saves only the language', async t => {
  const {local, settings, models, tracks} = setup(t)
  assert.equal(local.enabled(), false)
  await assert.rejects(local.listen(), {code:'unavailable'})
  await Promise.all([local.prepare(), local.prepare()])
  assert.equal(models.length, 1)
  assert.equal(local.ready(), true)
  assert.equal(tracks.length, 0)
  assert.deepEqual([...settings], [['pulse-speech-local','ru']])
  local.disable()
  assert.equal(models[0].terminated, true)
  assert.equal(settings.size, 0)
  assert.equal(local.enabled(), false)
})

test('live chat mutes and disconnects between turns, reuses one permission and releases on endDialog', async t => {
  const {local, voice, tracks, contexts, recognizers} = setup(t)
  await local.prepare()
  assert.equal(voice.canAutoListen(), true)
  local.beginDialog()
  assert.equal(tracks.length, 0)
  for (const text of ['привет', 'который час', 'спасибо']) {
    const pending = voice.listen(true)
    await flush()
    assert.equal(tracks.length, 1)
    assert.equal(contexts.length, 1)
    assert.equal(tracks[0].enabled, true)
    const {processor, source} = contexts[0]
    assert.equal(source.connected, processor)
    const rec = recognizers.at(-1)
    assert.equal(rec.grammar, undefined)
    rec.final(text)
    assert.equal(await pending, text)
    assert.equal(tracks[0].enabled, false)
    assert.equal(tracks[0].stops, 0)
    assert.equal(source.connected, null)
    assert.equal(processor.connected, null)
    assert.equal(processor.onaudioprocess, null)
    assert.equal(rec.removed, true)
    t.mock.timers.tick(16000)
  }
  assert.equal(recognizers.length, 3)
  assert.equal(tracks[0].stops, 0, 'previous turns must not release the current stream')
  local.endDialog()
  local.endDialog()
  assert.equal(tracks[0].stops, 1)
  assert.equal(contexts[0].state, 'closed')
  const single = local.listen()
  await flush()
  recognizers.at(-1).final('одна фраза')
  assert.equal(await single, 'одна фраза')
  assert.equal(tracks[1].stops, 1)
})

test('live chat releases a muted microphone on expiry and cancels an active turn on exit', async t => {
  const {local, tracks, contexts, recognizers} = setup(t)
  await local.prepare()
  local.beginDialog()
  const first = local.listen()
  await flush()
  recognizers[0].final('привет')
  await first
  t.mock.timers.tick(45000)
  assert.equal(tracks[0].stops, 1)
  assert.equal(contexts[0].state, 'closed')
  const next = local.listen()
  await flush()
  local.endDialog()
  recognizers[1].final('открой камеру')
  assert.equal(await next, '')
  assert.equal(tracks[1].stops, 1)
  assert.equal(contexts[1].state, 'closed')
})

test('a late permission grant after cancel cannot replace or stop a newer turn', async t => {
  const grant = Promise.withResolvers()
  const {local, tracks, contexts, recognizers} = setup(t, {permission:n => n === 1 ? grant.promise : undefined})
  await local.prepare()
  local.beginDialog()
  const stale = local.listen()
  local.cancel()
  assert.equal(await stale, '')
  assert.equal(contexts[0].state, 'closed')
  const current = local.listen()
  grant.resolve()
  await flush()
  assert.equal(tracks[0].stops, 1)
  assert.equal(tracks[1].stops, 0)
  assert.equal(recognizers.length, 1)
  local.cancel()
  recognizers[0].final('открой сообщения')
  assert.equal(await current, '')
  assert.equal(tracks[1].stops, 1)
})

test('audio frames and partial captions never become commands without a final transcript', async t => {
  const {local, tracks, contexts, recognizers} = setup(t)
  await local.prepare()
  const events = []
  const pending = local.listen(status => events.push(status))
  await flush()
  const samples = new Float32Array([0, .05])
  const rec = recognizers[0]
  contexts[0].processor.onaudioprocess({inputBuffer:{getChannelData:() => samples}})
  assert.deepEqual(rec.frame, {samples, rate:rec.rate})
  rec.partial('открой камеру')
  rec.partial('открой камеру')
  t.mock.timers.tick(2200)
  assert.equal(rec.requestedFinal, true)
  assert.deepEqual(events.map(x => x.phase), ['starting','listening','hearing','partial','processing'])
  assert.equal(events[3].text, 'открой камеру')
  t.mock.timers.tick(4000)
  await assert.rejects(pending, {code:'incomplete'})
  assert.equal(tracks[0].stops, 1)
  rec.final('открой камеру')
  assert.equal(events.length, 5)
})

test('apps mode accepts explicit supported destinations and rejects unknown words, recipients and weak recognition', async t => {
  const {local, voice, recognizers} = setup(t)
  await local.prepare()
  for (const text of ['открой камеру','открой мне звук','открой ютуб мьюзик','открой сообщения','открой телеграм']) {
    const pending = voice.listen(true, undefined, 'apps')
    await flush()
    const rec = recognizers.at(-1)
    assert.equal(rec.words, true)
    assert.ok(JSON.parse(rec.grammar).includes('[unk]'))
    assert.ok(JSON.parse(rec.grammar).includes(text))
    rec.final(text)
    assert.equal(await pending, text)
  }
  for (const [text, conf] of [['[unk]'],['открой [unk] камеру'],['камеру'],['позвони маме'],
    ['открой сообщения 0000000'],['открой настройки'],['открой камеру', .59]]) {
    const pending = voice.listen(true, undefined, 'apps')
    await flush()
    recognizers.at(-1).final(text, conf)
    await assert.rejects(pending, {code:'incomplete'}, text)
  }
})

test('an unavailable local model never switches to the browser or opens the microphone', async t => {
  const {local, voice, tracks} = setup(t, {load:false})
  await assert.rejects(local.prepare(), {code:'unavailable'})
  assert.equal(local.enabled(), true)
  await assert.rejects(voice.listen(true), {code:'unavailable'})
  assert.equal(tracks.length, 0)
})

test('denial and hidden pages cannot fall back to browser recognition', async t => {
  const {local, voice, host, tracks} = setup(t, {permission:() => { throw new DOMException('private detail','NotAllowedError') }})
  await local.prepare()
  await assert.rejects(voice.listen(true), {code:'denied'})
  host.document.hidden = true
  await assert.rejects(voice.listen(true), {code:'aborted'})
  assert.equal(tracks.length, 1)
})
