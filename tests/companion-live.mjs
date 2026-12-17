import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {setImmediate as flush} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {mountCompanion} from '../www/companion.js'
import {createVoice} from '../www/voice.js'

// The actual browser adapter with an offline iPhone-shaped Web Speech API.
const {window} = new JSDOM('<main></main>', {pretendToBeVisual:true, url:'https://pulse.test/'})
globalThis.window = window
globalThis.document = window.document
Object.defineProperty(window.navigator, 'userAgent', {value:'iPhone CriOS/123.0'})
const root = document.querySelector('main')
const get = id => document.getElementById('iskra' + id)
const tap = id => get(id).click()
const phase = () => root.firstElementChild?.dataset.phase
const send = text => { get('Text').value = text; get('Ask').requestSubmit() }
const visibility = hidden => {
  Object.defineProperty(document, 'hidden', {configurable:true, value:hidden})
  document.dispatchEvent(new window.Event('visibilitychange'))
}
let consent = 0, speechConsent = 0, rec
window.confirm = () => { consent++; return true }
globalThis.confirm = () => { speechConsent++; return true }
const turns = [], replies = [], commands = [], requests = []
window.webkitSpeechRecognition = class {
  start() { rec = this; this.onstart() }
  abort() { this.stopped = true }
}
window.SpeechSynthesisUtterance = class { constructor(text) {this.text = text} }
window.speechSynthesis = {
  speak(u) { replies.push(u.text); u.onstart(); u.onend() },
  cancel() {}
}
const voice = createVoice(window)
const mount = () => mountCompanion(root, {
  back(){}, notify(){}, execute:text => commands.push(text),
  ...voice,
  listen(status, mode) { turns.push(mode); return voice.listen(false, status, mode) },
  routeDevice(text, {signal}) {
    if (!/на моём айфоне/.test(text)) return null
    return new Promise((resolve, reject) => requests.push({text, signal, resolve, reject}))
  }
})
const say = (transcript, isFinal = true) => rec.onresult({results:[{0:{transcript}, isFinal}]})
const tick = async ms => { await flush(); mock.timers.tick(ms); await flush() }
mock.timers.enable({apis:['setTimeout']})
let close = mount()
try {
  assert.equal(get('Live').hidden, false)
  assert.equal(turns.length, 0)
  tap('Live')
  assert.equal(turns[0], 'dialog')
  assert.equal(root.firstElementChild.dataset.live, 'true')
  assert.equal(get('Stop').hidden, false)
  for (let n = 0; n < 25; n++) {
    assert.equal(phase(), 'listening')
    say(n % 2 ? 'Сколько времени?' : 'Привет')
    await tick(300)
    assert.equal(turns.at(-1), 'auto')
    assert.equal(turns.length, n + 2)
  }
  assert.equal(replies.length, 25)
  assert.equal(consent, 1)
  assert.equal(speechConsent, 0)
  assert.equal(get('Log').childElementCount, 40)

  // Some browsers can capture speech but have no available synthesis voice.
  const speak=window.speechSynthesis.speak
  window.speechSynthesis.speak=u=>u.onerror()
  say('Сколько времени?')
  await tick(300)
  assert.equal(phase(),'listening')
  assert.match(get('VoiceNote').textContent,/разговор продолжается/)
  window.speechSynthesis.speak=speak

  // A quiet interval resumes the same dialogue, bounded even when the
  // service repeatedly produces no transcript. No prompts during retries.
  rec.onend()
  await tick(899)
  assert.equal(phase(), 'waiting')
  await tick(1)
  assert.equal(phase(), 'listening')
  say('Привет')
  await tick(300)
  for (let n=0; n<3; n++) {
    rec.onend()
    await tick(900)
  }
  assert.equal(phase(), 'idle')
  assert.equal(get('Retry').hidden, false)
  assert.equal(speechConsent, 0)
  tap('Retry')
  assert.equal(turns.at(-1), 'dialog')
  say('Открой камеру', false)
  rec.onend()
  await tick(10000)
  assert.equal(phase(), 'idle')
  assert.equal(get('Retry').hidden, false)
  assert.equal(get('Text').value, '')
  assert.ok(!get('Log').textContent.includes('Открой камеру'))
  assert.deepEqual(commands, [])

  tap('Retry')
  rec.onerror({error:'not-allowed'})
  const attempts = turns.length
  await tick(60000)
  assert.equal(turns.length, attempts)
  assert.equal(get('Retry').hidden, false)
  assert.equal(document.activeElement, get('Text'))
  assert.match(get('VoiceNote').textContent,/Safari/)
  tap('Retry')
  say('Закончи разговор')
  await tick(3000)
  assert.equal(phase(), 'idle')
  assert.equal(turns.length, attempts + 1)
  assert.equal(get('Live').hidden, false)

  // A phone request is never executed on the PC. Results are display/speech
  // only, and the next spoken turn is still available.
  tap('Live')
  const phone = 'Открой YouTube Music на моём айфоне'
  say(phone)
  await flush()
  assert.equal(phase(), 'routing')
  assert.equal(requests[0].text, phone)
  requests[0].resolve('Открой камеру')
  await tick(300)
  assert.equal(phase(), 'listening')
  assert.equal(replies.at(-1), 'Открой камеру')
  say('Повтори')
  await tick(300)
  assert.equal(replies.at(-1), 'Открой камеру')
  assert.deepEqual(commands, [])
  say(phone)
  await flush()
  tap('Stop')
  assert.equal(requests.at(-1).signal.aborted, true)
  requests.at(-1).resolve('Stale')
  await tick(5000)
  assert.ok(!get('Log').textContent.includes('Stale'))
  send('Пароль 12345 на моём айфоне')
  assert.equal(requests.length, 2)
  send('Позвони маме')
  const previous = get('Review')
  assert.ok(previous)
  send(phone)
  previous.click()
  assert.equal(get('Review'), null)
  requests.at(-1).reject(Error('private diagnostic'))
  await flush()
  assert.ok(!get('Log').textContent.includes('private diagnostic'))
  assert.deepEqual(commands, [])
  send('Открой камеру')
  assert.deepEqual(commands, ['Открой камеру'], 'local actions retain their user gesture')

  tap('Live')
  rec.onend()
  await flush()
  visibility(true)
  visibility(false)
  const before = turns.length
  await tick(5000)
  assert.equal(turns.length, before)
  assert.equal(phase(), 'idle')
  tap('Live')
  const late = rec.onresult
  visibility(true)
  assert.equal(rec.stopped, true)
  visibility(false)
  late({results:[{0:{transcript:phone}, isFinal:true}]})
  await flush()
  assert.equal(requests.length, 3)
  tap('Live')
  say(phone)
  await flush()
  window.dispatchEvent(new window.Event('gala-lock'))
  assert.equal(requests.at(-1).signal.aborted, true)
  requests.at(-1).resolve('Stale')
  await tick(5000)
  assert.equal(root.childElementCount, 0)
  assert.equal(window.localStorage.length, 0)

  delete window.webkitSpeechRecognition
  close = mount()
  assert.equal(get('Live').hidden, true)
  tap('Talk')
  assert.equal(document.activeElement, get('Text'))
  assert.match(get('VoiceNote').textContent, /Safari/)
  const count = replies.length
  send('Привет')
  await flush()
  assert.equal(replies.length, count + 1)
} finally {
  close()
  mock.timers.reset()
  window.close()
  delete globalThis.confirm
}
console.log('PASS — live dialogue, iPhone Web Speech, safe microphone recovery and device routing')
