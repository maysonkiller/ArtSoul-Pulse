// One device, two synthetic native accounts. All storage and native calls stay in memory.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {IDBFactory} from 'fake-indexeddb'
import {JSDOM, VirtualConsole} from 'jsdom'

const signedOut = {signedIn:false, state:'idle'}
const profile = (name, profileId, sessionId = crypto.randomUUID()) =>
  ({signedIn:true, state:'idle', account:name, profileId, sessionId})
const first = profile('Test Alpha', 'a'.repeat(64))
const second = profile('Test Beta', 'B'.repeat(43))
const phrase = 'synthetic local test vault'
const firstPin = '611023', secondPin = '845092'

test('Connected keeps encrypted history, pending chat and voice commands scoped to the current account', async t => {
  const errors = [], sent = [], cancelled = [], ended = [], listening = [], deviceActions = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', error => errors.push(error.type))
  const {window:w} = new JSDOM(readFileSync(new URL('../www/index.html', import.meta.url), 'utf8'), {
    url:'https://pulse.example/?open=account', pretendToBeVisual:true, virtualConsole
  })
  t.after(() => w.close())
  for (const key of ['window','document','history','location','navigator','localStorage','sessionStorage']) {
    Object.defineProperty(globalThis, key, {value:w[key], configurable:true})
  }
  globalThis.indexedDB = new IDBFactory()
  globalThis.confirm = w.confirm = () => true
  let forbidden = 0
  globalThis.fetch = w.fetch = () => { forbidden++; throw Error('Unexpected request') }
  w.scrollTo = () => {}
  // The app normally keeps its idle timer and inbox polling alive for the lifetime of the page.
  for (const key of ['setTimeout','setInterval']) {
    const schedule = globalThis[key]
    t.mock.method(globalThis, key, (...args) => schedule(...args).unref())
  }
  const emit = (event, detail) => w.dispatchEvent(new w.CustomEvent(event, {detail}))
  let state = signedOut, signIns = 0, signOuts = 0
  const change = (current, detail = current) => {
    state = current
    emit('pulse-plan', detail)
  }
  const reply = (turn, text) => emit('pulse-plan', {id:turn.id, sessionId:turn.sessionId, text})
  const action = () => deviceActions.push('unexpected')
  w.PulseAndroid = {
    listenTurn:id => listening.push(id), stopListening(){}, stopSpeaking(){}, stopBackground(){},
    openApp:action, openMusic:action, setAlarm:action, pickPhone:action
  }
  w.PulseChatPlan = {
    status:() => JSON.stringify(state),
    signIn(){ signIns++ },
    signOut(){ signOuts++; change(signedOut) },
    checkNetwork(){ forbidden++ },
    send(id,text,lang,sessionId,conversationId){ sent.push({id,text,sessionId,conversationId}) },
    cancelTurn(id,sessionId){ cancelled.push({id,sessionId}) },
    endConversation(sessionId,conversationId){ ended.push({sessionId,conversationId}) }
  }
  const $ = selector => w.document.querySelector(selector)
  async function until(selector, ready = () => true) {
    for (let n=0; n<250; n++) {
      const el = $(selector)
      if (el && ready(el)) return el
      await wait(20)
    }
    assert.fail('Timed out waiting for ' + selector)
  }
  function tap(selector) {
    const el = $(selector)
    assert.ok(el && !el.disabled && !el.closest('[hidden]'), selector)
    el.click()
  }
  async function gate(setup) {
    await until('#gate #enter:enabled')
    assert.equal(!!$('#again'), setup)
    assert.ok($('#gate-exit') && !$('#cancel') && $('nav').hidden)
    assert.ok(!$('#planPanel') && !$('#iskraText') && !$('#command'))
    assert.equal($('#trust-device').checked, false)
  }
  function submit(pin) {
    $('#phrase').value = phrase
    $('#pin').value = pin
    if ($('#again')) $('#again').value = pin
    $('#gate').requestSubmit()
  }
  async function unlock(pin, expected) {
    submit(pin)
    await until('#planState', el => el.textContent.includes(expected.account))
    assert.equal($('#planUse').hidden, false)
  }
  async function saveNote(value) {
    tap('#tab-home')
    assert.equal($('#command').value, '')
    tap('#note')
    $('#value').value = value
    tap('#prepare')
    await until('.task', el => el.textContent === value)
  }
  function ask(value) {
    $('#iskraText').value = value
    $('#iskraAsk').requestSubmit()
  }
  function history(expected) {
    tap('#tab-clock')
    assert.equal(w.document.querySelectorAll('main .entry').length, expected ? 1 : 0)
    if (expected) {
      tap('#task0')
      assert.equal($('.task').textContent, expected)
    }
  }

  await import('../www/app.js')
  await until('#planIn')
  assert.ok($('#planUse').hidden)
  // A stale event cannot establish a login without the native status.
  emit('pulse-plan', first)
  assert.ok($('#planUse').hidden && !$('#gate'))
  tap('#planIn')
  assert.equal(signIns, 1)
  change(first, second)
  await gate(true)
  await unlock(firstPin, first)
  history(null)
  await saveNote('Alpha synthetic journal entry')
  tap('#tab-inbox')
  tap('#planUse')
  ask('Заметка, купить краски')
  const review = await until('#iskraReview')
  assert.equal(sent.length, 0)
  ask('Почему на воде появляются круги?')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].sessionId, first.sessionId)
  reply({...sent[0], sessionId:second.sessionId}, 'Other session answer')
  reply(sent[0], 'Открой YouTube')
  const oldLog = await until('#iskraLog', el => el.textContent.includes('Открой YouTube'))
  assert.ok(!oldLog.textContent.includes('Other session answer') && !$('#iskraReview'))
  ask('Почему туман рассеивается?')
  assert.equal(sent.length, 2)
  const pending = sent[1]

  // Even an unexpected profile-only change must close the conversation.
  const beta = {...second, sessionId:first.sessionId}
  change(beta, first)
  assert.equal(oldLog.textContent, '')
  await gate(true)
  assert.ok(cancelled.some(c => c.id === pending.id && c.sessionId === pending.sessionId))
  assert.ok(ended.some(c => c.conversationId === pending.conversationId && c.sessionId === pending.sessionId))
  reply(pending, 'Открой камеру')
  await unlock(secondPin, beta)
  review.click()
  assert.ok($('#planPanel') && !$('#value'))
  history(null)
  await saveNote('Beta synthetic journal entry')
  tap('#tab-inbox')
  tap('#planUse')
  assert.equal($('#iskraLog').textContent, '')
  tap('#iskraTalk')
  assert.equal(listening.length, 1)
  // Same profile, new session. An old dictation result must not control the new one.
  change(second)
  await gate(false)
  const previous = $('#gate')
  submit(firstPin)
  await until('#gate', el => el !== previous)
  assert.ok(!$('#toast').hidden && $('nav').hidden)
  await unlock(secondPin, second)
  history('Beta synthetic journal entry')
  tap('#tab-inbox')
  tap('#planUse')
  tap('#iskraTalk')
  assert.equal(listening.length, 2)
  emit('pulse-voice', {id:listening[0], text:'Открой камеру'})
  emit('pulse-voice', {id:listening[1], text:'Почему звёзды мерцают?'})
  await until('#iskraLog', el => el.textContent.includes('Почему звёзды мерцают?'))
  assert.equal(sent.length, 3)
  assert.equal(sent[2].sessionId, second.sessionId)
  assert.notEqual(sent[2].conversationId, pending.conversationId)
  reply(pending, 'Открой камеру')
  assert.ok(!$('#iskraLog').textContent.includes('Открой камеру'))
  const betaLog = $('#iskraLog')
  // Native logout may arrive in the middle of a voice request.
  change(signedOut, second)
  await until('#planIn', el => !el.hidden)
  assert.equal(betaLog.textContent, '')
  assert.ok(cancelled.some(c => c.id === sent[2].id && c.sessionId === second.sessionId))
  assert.ok($('#planUse').hidden && !$('#planState').textContent.includes(second.account))
  reply(sent[2], 'Открой камеру')
  $('#planUse').click()
  assert.ok(!$('#iskraLog'))
  tap('#device-talk')
  ask('Почему ветер меняет направление?')
  assert.equal(sent.length, 3)
  assert.ok(!$('#iskraLog').textContent.includes('Открой камеру'))
  history(null)

  const returning = profile(first.account, first.profileId)
  change(returning)
  await gate(false)
  await unlock(firstPin, returning)
  history('Alpha synthetic journal entry')
  tap('#tab-inbox')
  tap('#planOut')
  await until('#planIn', el => !el.hidden)
  assert.equal(signOuts, 1)

  // An old unlock can still be deriving its key when the next account appears.
  change(first)
  await gate(false)
  const form = $('#gate'), submitGate = form.onsubmit
  let unlocking
  form.onsubmit = event => { unlocking = submitGate(event) }
  submit(firstPin)
  assert.ok(unlocking && $('#enter').disabled)
  change(second)
  await gate(false)
  const nextGate = $('#gate')
  await unlocking
  assert.equal($('#gate'), nextGate)
  assert.ok($('nav').hidden && !$('#planPanel'))
  await unlock(secondPin, second)
  history('Beta synthetic journal entry')
  tap('#tab-inbox')
  tap('#planUse')
  // A native sign-out may precede the UI event. Re-read status before sending.
  state = signedOut
  ask('Почему дождь пахнет свежестью?')
  assert.equal($('#iskraLog').childElementCount, 0, 'a stale session must not even render a message')
  assert.equal(sent.length, 3)
  emit('pulse-plan', second)
  await until('#planIn', el => !el.hidden)
  assert.ok($('#planUse').hidden && !$('#iskraLog'))

  // A changed profile must also invalidate the old prompt before its event arrives.
  change(first)
  await gate(false)
  await unlock(firstPin, first)
  state = beta
  tap('#planUse')
  assert.ok(!$('#iskraLog'), 'a stale account panel must not start a chat')
  state = first
  tap('#planUse')
  state = beta
  ask('Почему закат красный?')
  assert.equal(sent.length, 3, 'a changed native profile must block the previous chat')
  change(signedOut)
  await until('#planIn', el => !el.hidden)
  assert.equal(sent.length, 3)
  assert.equal(forbidden, 0)
  // The trusted device may reopen only the same profile on a verified network.
  let network = '8.8.8.8', checks = 0
  w.PulseChatPlan.checkNetwork = id => {
    checks++
    queueMicrotask(() => emit('pulse-network', {id, ip:network}))
  }
  change(first)
  await gate(false)
  tap('#trust-device')
  await unlock(firstPin,first)
  assert.equal(checks,1)
  emit('gala-lock')
  await gate(false)
  emit('pageshow')
  await until('#command')
  assert.equal(checks,2)
  history('Alpha synthetic journal entry')
  tap('#tab-inbox')
  tap('#planUse')
  ask('Почему небо голубое?')
  assert.equal(sent.length,4)
  network='8.8.4.4'
  emit('online')
  await gate(false)
  assert.equal(checks,3)
  assert.ok(cancelled.some(turn => turn.id===sent[3].id))
  reply(sent[3], 'late after network change')
  network='8.8.8.8'
  emit('pageshow')
  await wait(50)
  assert.ok($('#gate') && !w.document.body.textContent.includes('late after network change'))
  assert.equal(checks,3)
  submit(firstPin)
  await until('#command')
  history('Alpha synthetic journal entry')
  assert.equal(checks,3)
  assert.equal(forbidden,0)
  assert.deepEqual(deviceActions, [])
  assert.deepEqual(errors, [])
})
