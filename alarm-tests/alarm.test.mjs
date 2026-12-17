import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

process.env.TZ = 'Europe/Warsaw'
const api = existsSync(new URL('../www/alarm.js', import.meta.url)) ? '../www/alarm.js' : '../modules/alarm.js'
const { parseAlarm, validateAlarm, resolveAlarm, sleepDuration } = await import(api)

test('Russian alarm commands, dates, wall times and durations', () => {
  for (const [phrase, expected] of [
    ['Разбуди меня в семь утра.', '07:00'],
    ['Заведи будильник, пожалуйста, на семь ноль пять', '07:05'],
    ['Поставь мне будильник на 7 утра', '07:00'],
    ['Искра, через Пульс поставь будильник завтра в семь тридцать', 'tomorrow 07:30'],
    ['Будильник на завтра, на 7.30', 'tomorrow 07:30'],
    ['Разбуди сегодня в полночь', 'today 00:00'],
    ['Хочу проснуться в семь часов двадцать пять минут утра', '07:25'],
    ['Поставь будильник на половину восьмого утра', '07:30'],
    ['Разбуди в полвосьмого вечера', '19:30'],
    ['Поставь будильник на без четверти семь', '06:45'],
    ['Будильник на без десяти семь', '06:50'],
    ['Разбуди к восьми утра', '08:00'],
    ['Будильник на двенадцать ночи', '00:00'],
    ['Будильник на час дня', '13:00'],
    ['Будильник на семь утра', '07:00'],
    ['Искра, разбуди в семь утра', '07:00'],
    ['Поставь на 7 утра', '07:00'],
    ['На пять утра', '05:00'],
    ['десять вечера', '22:00'],
    ['Разбуди через 8:05', '+485'],
    ['через 120 минут', '+120'],
    ['Сколько мне спать до 08:15?', '08:15'],
    ['Будильник', ''],
    ['Будильник через полтора часа', '+90'],
    ['через 8 часов', '+480'],
    ['через семь с половиной часов', '+450'],
    ['через 30 минут', '+30'],
    ['через полчаса', '+30'],
    ['через час и одну минуту', '+61'],
    ['через час с половиной', '+90'],
    ['через минуту', '+1'],
    ['через 8ч30м', '+510'],
    ['через 23 ч 59 мин', '+1439'],
    ['Разбуди меня через восемь часов и пять минут', '+485']
  ]) assert.deepEqual(parseAlarm(phrase), {kind:'alarm', value:expected}, phrase)
})

test('Unrelated text cannot arm an alarm', () => {
  for (const text of ['Покажи заметку', 'отмена будильника', 'Заметка: разбуди в семь', 'Поставь джаз на YouTube',
    'не ставь будильник на 10', 'СМС Ивану через час', 'Погода в 8 утра', 'Позвони маме', 'Заметка в восемь утра']) {
    assert.equal(parseAlarm(text), null, text)
  }
  for (const text of ['будильник на 25:00','Будильник на 7:70', 'Разбуди на 5 и 6', 'Будильник 12:99',
    'Разбуди меня через 24 часа', 'через 0 минут', 'Будильник 06:00 и открой сайт', 'будильник -1', 'сколько осталось до будильника',
    'Разбуди завтра сегодня в 06:00','Будильник на 2:00 каждые три дня']) {
    assert.throws(() => parseAlarm(text), text)
  }
  for (const value of ['+0', '+1440', '8:00', '23:60', 'today 24:00', 'true','00:00\n',false,null,{}])
    assert.throws(() => validateAlarm(value))
})

test('Countdown over midnight and elapsed minute is based on the exact next occurrence', () => {
  const now = new Date(2026, 11, 31, 23, 55, 30, 500)
  const result = resolveAlarm('07:05', now)
  assert.equal(result.days, 1)
  assert.equal(result.target.getFullYear(), 2027)
  assert.equal(sleepDuration(result.target - now).digits, '07:09:30')
  assert.equal(sleepDuration(resolveAlarm('23:55',now).target-now).digits, '23:59:30')
  assert.equal(sleepDuration(resolveAlarm('00:00',now).target-now).digits, '00:04:30')
  assert.throws(() => resolveAlarm('today 23:50', now), /прошло/)
  assert.equal(resolveAlarm('23:56',now).days, 0)
  assert.ok(resolveAlarm('tomorrow 23:56',now).manual)
  assert.equal(resolveAlarm('tomorrow 05:00',now).manual, '')
})

test('Relative alarms round up only to the whole minute', () => {
  const now = new Date(2026, 1, 1, 23, 55, 1)
  assert.equal(sleepDuration(resolveAlarm('+480',now).target - now).digits, '08:00:59')
  now.setSeconds(0)
  assert.equal(sleepDuration(resolveAlarm('+480',now).target - now).digits, '08:00:00')
  assert.deepEqual(sleepDuration(-1), {digits:'00:00:00',spoken:'0 секунд'})
  assert.equal(sleepDuration(3661000).spoken,'1 час 1 минута 1 секунда')
  assert.equal(sleepDuration(12*3600e3+2*60000+23000).spoken,'12 часов 2 минуты 23 секунды')
})

test('DST gaps, repeated times and elapsed hours are calculated in the phone time zone', () => {
  const spring = new Date(2026,2,28,23,30), fall = new Date(2026,9,24,23,30)
  assert.equal(sleepDuration(resolveAlarm('07:30',spring).target-spring).digits,'07:00:00')
  assert.equal(sleepDuration(resolveAlarm('07:30',fall).target-fall).digits,'09:00:00')
  assert.throws(() => resolveAlarm('02:30',spring), /пропускается/)
  assert.ok(resolveAlarm('02:30',fall).manual)
  assert.equal(resolveAlarm('+480',spring).time,'08:30')
  assert.equal(resolveAlarm('+480',fall).time,'06:30')
  assert.ok(resolveAlarm('+240',fall).manual)
  assert.ok(resolveAlarm('+180',fall).manual)
})
