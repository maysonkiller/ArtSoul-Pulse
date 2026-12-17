import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

globalThis.PULSE_TEST_LANG = 'en'
process.env.TZ = 'Europe/Warsaw'
const { parseAlarm, resolveAlarm, sleepDuration, mountAlarm } = await import('../www/alarm.js')

test('English alarm dictation and time-only edits preserve the canonical wire format', () => {
  for (const [phrase, value] of [
    ['Hey Iskra, wake me up tomorrow at seven thirty.', 'tomorrow 07:30'],
    ['Please set an alarm for 7:05 a.m. tomorrow.', 'tomorrow 07:05'],
    ['Set my alarm for today at 7pm', 'today 19:00'],
    ['Set alarm for tomorrow at 12 AM', 'tomorrow 00:00'],
    ['Wake me at 12:01 p.m.', '12:01'],
    ['Set a wake-up alarm for 8 in the evening', '20:00'],
    ['Wake me at seven oh five', '07:05'],
    ['Wake me up at noon', '12:00'], ['Alarm at midnight', '00:00'],
    ['at seven o’clock', '07:00'], ['Tomorrow morning at eight', 'tomorrow 08:00'],
    ['How long can I sleep until half past seven?', '07:30'],
    ['How long until my alarm at 8?', '08:00'],
    ['How much time is left until 21:15?', '21:15'],
    ['Wake me up at a quarter to twelve pm', '11:45'],
    ['Wake me up at ten minutes to 1 AM', '00:50'],
    ['Set alarm for quarter past six in the evening', '18:15'],
    ['Set an alarm in 7h30m', '+450'], ['Wake me up in an hour', '+60'],
    ['In half an hour', '+30'], ['In a quarter of an hour', '+15'],
    ['In an hour and a half', '+90'], ['In seven and a half hours', '+450'],
    ['Set an alarm for 90 minutes', '+90'], ['In ninety minutes', '+90'],
    ['Wake me in 23 hours and fifty-nine minutes', '+1439'],
    ['Wake me up in 1:15', '+75'], ['In a minute', '+1'],
    ['Set an alarm', ''], ['Разбуди меня через восемь часов', '+480']
  ]) assert.deepEqual(parseAlarm(phrase), {kind:'alarm', value}, phrase)
})

test('Unrelated or malformed utterances cannot invoke Clock', () => {
  for (const phrase of ['Note: set alarm at 8', 'Do not set an alarm', 'Call me at 7 pm', 'Weather tomorrow',
    'Cancel my alarm', 'In English please', 'In the morning what time will it be?']) assert.equal(parseAlarm(phrase), null, phrase)
  for (const phrase of ['Alarm at 7:65','Set alarm for 13 pm','Alarm at 00 AM', 'In 24 hours',
    'Alarm at 8 am and delete messages', 'Alarm in 0 minutes','Wake me tomorrow today at noon',
    'Alarm in 2:80', 'Alarm in -1 hour', 'How long until my alarm?']) {
    assert.throws(() => parseAlarm(phrase), error => !/[а-яё]/i.test(error.message), phrase)
  }
})

test('English clock changes, durations and labels', () => {
  const spring = new Date(2026, 2, 28, 23, 30)
  const autumn = new Date(2026, 9, 24, 23, 30)
  assert.throws(() => resolveAlarm('02:30', spring), /skip/)
  assert.match(resolveAlarm('02:30', autumn).manual, /twice/)
  assert.throws(() => resolveAlarm('today 22:00', spring), /passed/)
  assert.equal(sleepDuration(3661000).spoken, '1 hour 1 minute 1 second')
  assert.equal(sleepDuration(0).spoken, '0 seconds')
  assert.equal(sleepDuration(resolveAlarm('07:30', spring).target - spring).spoken, '7 hours')
  assert.equal(sleepDuration(resolveAlarm('07:30', autumn).target - autumn).spoken, '9 hours')
})

test('English preview is local, sending requires separate native review', context => {
  context.mock.timers.enable({apis:['Date','setTimeout'], now:+new Date(2026, 2, 28, 23, 30)})
  const dom = new JSDOM('<main></main>')
  globalThis.window = dom.window
  globalThis.document = window.document
  const root = document.querySelector('main')
  const spoken = [], requests = []
  const hooks = {back(){}, notify(){}, say: text => spoken.push(text)}
  const preview = mountAlarm(root, 'wake me at half past seven', hooks)
  assert.equal(root.querySelector('#alarm-time').lang, 'en')
  assert.ok(root.querySelector('#alarm-set').hidden)
  assert.doesNotMatch(root.innerHTML, /[а-яё]/i)
  assert.match(spoken.at(-1), /7 hours/)
  assert.match(preview.read(), /7 hours left/)
  assert.match(preview.requestReview(), /manually/)
  preview()
  window.PulseAndroid = {setAlarm(...args) {requests.push(args)}, showAlarms() {requests.push('manual')}}
  const alarm = mountAlarm(root, '+480', hooks)
  assert.deepEqual(requests, [])
  assert.equal(root.querySelector('#alarm-time').value, '08:30')
  assert.equal(alarm.requestReview(), '')
  assert.deepEqual(requests, [[8,30,+new Date(2026, 2, 29, 8, 30)]])
  const field = root.querySelector('#alarm-time')
  field.value = '02:30'
  field.oninput()
  assert.match(alarm.read(), /skip/)
  assert.ok(root.querySelector('#alarm-set').disabled)
  assert.equal(requests.length, 1)
  alarm()
  dom.window.close()
  delete globalThis.window
  delete globalThis.document
})
