import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseAlarm, resolveAlarm, sleepDuration, validateAlarm} from '../www/alarm.js'
import {interpret, validate} from '../www/core.js'

// Use the phone's local calendar everywhere. These tests are also run on hosts
// whose UTC date might differ from the date displayed in a mobile browser.
const command = 'Поставь будильник на 5 утра на завтра'
const check = (utterance, value) => {
  const task = {kind:'alarm', value}
  assert.deepEqual(parseAlarm(utterance), task, utterance)
  assert.deepEqual(interpret(utterance), task, utterance)
  assert.deepEqual(validate('alarm', value), task)
}

test('tomorrow is explicit whether dictated before or after 5 AM', () => {
  for (const phrase of [
    command, 'Галя, поставь мне будильник на пять утра, на завтра.',
    'На завтра на 05:00', 'Разбуди завтра в 5 утра', 'На 5 утра завтра',
    'Поставь на завтра на пять часов утра', 'Будильник завтра в пять утра',
    'Завтра в пять утра', 'Поставь будильник на завтра в 5:00',
    'Завтра разбуди меня в пять утра', 'Поставь на завтра будильник на 5 утра',
    'На завтра поставь будильник на пять утра', 'Tomorrow, wake me up at 5 AM',
    'Wake me up tomorrow at five in the morning', 'At five AM tomorrow',
    'Set an alarm at 5 a.m. for tomorrow', 'Alarm for tomorrow at 05:00'
  ]) check(phrase, 'tomorrow 05:00')
  check('Будильник на 5 утра на сегодня', 'today 05:00')
  check('Set an alarm for five AM today', 'today 05:00')
})

test('17 December → 18 December 2026, even if the current time precedes 5 AM', () => {
  const previous = process.env.TZ
  try {
    for (const timezone of ['Europe/Warsaw','Europe/Kyiv','America/Los_Angeles','Pacific/Kiritimati']) {
      process.env.TZ = timezone
      for (const [hour,minute,seconds,left] of [
        [0,0,0,'29:00:00'], [4,55,0,'24:05:00'], [5,0,0,'24:00:00'],
        [21,15,0,'07:45:00'], [23,59,59,'05:00:01']
      ]) {
        const now = new Date(2026,11,17,hour,minute,seconds)
        const result = resolveAlarm(interpret(command).value, now)
        assert.equal(result.days, 1)
        assert.equal(result.time, '05:00')
        assert.equal(+result.target, +new Date(2026,11,18,5,0), timezone)
        assert.equal(sleepDuration(result.target - now).digits, left)
        assert.equal(result.repeated, false)
        assert.equal(result.fixed, '')
      }
      const early = new Date(2026,11,17,4,0)
      assert.equal(resolveAlarm('05:00', early).days, 0)
      assert.ok(resolveAlarm('tomorrow 05:00', early).manual) // Android Clock cannot encode a day.
      assert.equal(resolveAlarm('tomorrow 05:00', new Date(2026,11,17,19)).manual, '')
    }
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

test('explicit dates survive the task envelope and do not roll forward across midnight', () => {
  const fixed = '2026-12-18 05:00'
  for (const phrase of [
    'На 5 утра 18 декабря 2026 года', 'Будильник на 18 декабря 2026 г. в пять утра',
    'Поставь будильник на 5 утра на 18.12.2026', 'Будильник на 18.12.2026 в 05:00',
    'Разбуди в 05:00 2026-12-18', 'Wake me on December 18, 2026 at 5 AM',
    'Set an alarm for 5 AM on 18 December 2026', 'Alarm on 2026-12-18 at five AM',
    'Set an alarm for 5 am on December 18th, 2026'
  ]) check(phrase, fixed)
  const task = interpret(JSON.stringify({pulse:1,kind:'alarm',value:fixed}))
  for (const now of [new Date(2026,11,17,23,59), new Date(2026,11,18,0,1)]) {
    const result = resolveAlarm(task.value, now)
    assert.equal(result.fixed, '2026-12-18')
    assert.equal(+result.target, +new Date(2026,11,18,5))
  }
  for (const now of [new Date(2026,11,18,5), new Date(2026,11,18,5,1), new Date(2026,11,19)])
    assert.throws(() => resolveAlarm(task.value, now))
})

test('next local day crosses year, leap day and clock changes correctly', () => {
  const previous = process.env.TZ
  try {
    process.env.TZ = 'Europe/Warsaw'
    assert.equal(+resolveAlarm('tomorrow 05:00', new Date(2026,11,31)).target, +new Date(2027,0,1,5))
    assert.equal(+resolveAlarm('tomorrow 05:00', new Date(2028,1,28)).target, +new Date(2028,1,29,5))
    check('Разбуди 29 февраля 2028 года в 5 утра','2028-02-29 05:00')
    const spring = new Date(2026,2,28,21,30), fall = new Date(2026,9,24,21,30)
    for (const [now,day,duration] of [[spring,'2026-03-29','06:30:00'],[fall,'2026-10-25','08:30:00']]) {
      const result = resolveAlarm('tomorrow 05:00', now)
      assert.equal(+resolveAlarm(day + ' 05:00', now).target, +result.target)
      assert.equal(sleepDuration(result.target - now).digits, duration)
      assert.equal(result.shift, true)
    }
    assert.throws(() => resolveAlarm('2026-03-29 02:30', spring))
    assert.equal(resolveAlarm('2026-10-25 02:30', fall).repeated, true)
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

test('reject invalid, contradictory or incomplete alarm dates and leave other intents alone', () => {
  for (const value of [
    '2026-02-29 05:00', '2026-02-31 05:00', '2026-00-01 05:00', '2026-13-01 05:00',
    '2026-12-00 05:00', '2026-12-18 24:00', '2026-12-18 05:00Z', '2026-12-18T05:00',
    '0000-01-01 05:00', '12/18/2026 05:00', '2026-12-18 05:00 tomorrow'
  ]) {
    assert.throws(() => validateAlarm(value), value)
    assert.throws(() => validate('alarm',value), value)
  }
  for (const phrase of [
    'Будильник сегодня в 05:00 на завтра', 'Будильник на 18 декабря 2026 года',
    'Поставь будильник на 5 утра на завтра и на 6 утра', 'Будильник на 30 февраля 2026 года в 05:00',
    'Будильник в 5 утра 18 декабря', 'Будильник на завтра на 5 утра 18 декабря 2026 года',
    'Будильник на завтра 18.12.2026 в 5 утра', 'Будильник завтра в 5 утра каждую неделю',
    'Set alarm for tomorrow at 5 pm on December 18, 2026', 'Wake me on February 29, 2026 at 5 am',
    'Set alarm for 05:00 on 12/18/2026', 'Set alarm for tomorrow', 'Alarm on December 18th, 2026'
  ]) assert.throws(() => interpret(phrase), phrase)
  for (const text of ['Погода на завтра', 'Не ставь будильник на 5 утра на завтра',
    'Опубликуй пост на завтра', 'Note: wake me tomorrow at 5 AM', 'The weather tomorrow at 5 am']) {
    assert.equal(parseAlarm(text), null, text)
  }
})
