import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {mock} from 'node:test'
import {JSDOM} from 'jsdom'
import {createDialogue, mountCompanion} from '../www/companion.js'
import {quick} from '../www/controls.js'
import {interpret} from '../www/core.js'

const chat = createDialogue()
assert.match(chat('Привет!').answer, /Искра/)
assert.match(chat('Меня зовут Алёна').answer, /Алёна/)
assert.match(chat('Как меня зовут?').answer, /Алёна/)
assert.doesNotMatch(createDialogue()('Как меня зовут?').answer, /Алёна/)
assert.match(chat('Который час?', {now:new Date(2026,0,1,7,5)}).answer, /07:05/)
assert.match(chat('А завтра?', {now:new Date(2026,0,1)}).answer, /2 января/)
assert.notEqual(chat('Идея на вечер').answer, chat('Ещё!').answer)
assert.match(chat('Что послушать?').answer, /расслабиться/)
assert.match(chat('Расслабиться').answer, /джаз/)
assert.equal(chat('Да').task.title, 'YouTube Music')
assert.ok(!chat('Да').task)
assert.match(chat('Позвони').answer, /Кому/)
assert.equal(chat('маме').task.title, 'Контакт')
assert.match(chat('Погода').answer, /города/)
assert.equal(chat('Москва').task.value, 'Москва')
assert.equal(chat('Поставь будильник').task, undefined)
assert.equal(chat('через полтора часа').task.value, 'Через 90 мин.')
assert.equal(chat('Искра, разбуди меня завтра в семь утра').task.value, 'Завтра в 07:00')
const tonight = new Date(2026,11,17,22,10,5)
const wakeUp = 'Поставь будильник на 5 утра на завтра'
const dated = chat(wakeUp,{now:tonight,useModel:true})
assert.equal(dated.prompt, undefined)
assert.equal(dated.task.text, wakeUp)
assert.equal(dated.task.alarm.value,'2026-12-18 05:00')
assert.match(dated.answer,/18 декабря 2026 года в 05:00/)
assert.match(dated.answer,/6 часов 49 минут 55 секунд/)
const afterMidnight = chat('Сколько осталось спать?', {now:new Date(2026,11,18,0,45)})
assert.match(afterMidnight.answer, /4 часа 15 минут/)
assert.equal(afterMidnight.task.alarm.value,'2026-12-18 05:00')
assert.match(chat('Повтори', {now:new Date(2026,11,18,5,0)}).answer,/прошло/)
assert.match(chat('Поставь будильник').answer,/Во сколько/)
assert.match(chat('На пять утра на завтра',{now:tonight}).answer,/18 декабря 2026 года в 05:00/)
assert.equal(chat(wakeUp,{now:new Date(2026,11,17,3,30)}).task.alarm.at,+new Date(2026,11,18,5))
assert.equal(chat(wakeUp,{now:new Date(2026,11,31,20,30)}).task.alarm.at,+new Date(2027,0,1,5))
assert.equal(chat('Подскажи мне рецепт супа', {useModel:true}).prompt, 'Подскажи мне рецепт супа')
assert.ok(!chat('Подскажи мне рецепт супа').prompt)
for (const [command, title] of [
  ['Открой карты', 'Карты'], ['Точка, открой журнал', 'Журнал'], ['Открой входящие', 'Входящие'],
  ['Открой настройки', 'Настройки'], ['Заметка: купи хлеб', 'Заметка'], ['Позвони маме', 'Контакт'],
  ['Открой YouTube', 'YouTube'], ['Погода в Вильнюсе', 'Погода']
]) {
  const turn = chat(command, {useModel:true})
  assert.equal(turn.task.title, title)
  assert.equal(turn.task.text, command)
  assert.equal(turn.prompt, undefined)
}
assert.throws(() => chat('Сохрани пароль 98765', {useModel:true}))
assert.throws(() => chat('А'.repeat(12001)))
assert.ok(chat('Стоп').end)
const prior = chat('Что послушать?').answer
assert.equal(chat('Искра, повтори, пожалуйста!', {quick:() => assert.fail('Unexpected player command')}).answer, prior)
assert.equal(chat('Расслабиться').answer.includes('джаз'), true)
assert.equal(chat('Повтори трек', {quick:() => 'Сначала'}).answer, 'Сначала')

const {window} = new JSDOM('<main></main>', {pretendToBeVisual:true,url:'https://pulse.example/'})
globalThis.window = window
globalThis.document = window.document
const $ = query => document.querySelector(query)
const tap = id => $('#iskra' + id).click()
const phase = () => $('.iskra').dataset.phase
const send = text => {
  $('#iskraText').value = text
  $('#iskraAsk').requestSubmit()
}
const review = () => $('#iskraReview')
const later = () => new Promise(resolve => setImmediate(resolve))
let mic, tts, count = 0, spoken = [], commands = [], errors = [], stopped = 0
const mount = () => mountCompanion($('main'), {
  back(){}, notify:text => errors.push(text), execute:text => commands.push(text), quick,
  listen:() => new Promise((resolve, reject) => { count++; mic = {resolve,reject} }),
  speak:text => new Promise(resolve => { spoken.push(text); tts = resolve }),
  stopVoice:() => { stopped++ }
})
let allow = false
window.confirm = () => allow
let close = mount()
assert.equal(phase(), 'idle')
assert.equal(count, 0)
assert.match($('#iskraMode').textContent, /Базовый/)
assert.equal($('#iskraPicker').hidden, true)
assert.equal($('#iskraModel').hidden, true)
assert.equal(document.querySelector('path[d="undefined"]'), null)
tap('Live')
assert.equal(count, 0)
send('Меня зовут Ольга')
send('Как меня зовут?')
assert.match($('#iskraLog').lastChild.textContent, /Ольга/)
assert.deepEqual(spoken, [])
const log = $('#iskraLog')
let scrollPosition = 900
Object.defineProperties(log, {
  clientHeight: {value:100}, scrollHeight: {value:1000},
  scrollTop: {get:() => scrollPosition, set:value => {scrollPosition = Math.min(value, 900)}}
})
log.scrollTo = ({top}) => { scrollPosition = top }
const initialLength = log.childElementCount
send('Прокрути вверх')
assert.equal(scrollPosition, 830)
assert.equal(log.childElementCount, initialLength)
send('Повтори')
assert.match(log.lastChild.textContent, /Ольга/)
send('Открой YouTube')
assert.ok(review())
const currentCard = review()
send('Прокрути вверх')
assert.equal(review(), currentCard)
assert.equal(scrollPosition, 830)
assert.deepEqual(commands, [])
const stale = review()
send('Сколько времени?')
stale.click()
assert.deepEqual(commands, [])
send('Заметка: <img src=x onerror=alert()>')
assert.equal($('img'), null)
tap('Review')
tap('Review')
assert.deepEqual(commands, ['Заметка: <img src=x onerror=alert()>'])
send('пароль 52346')
assert.ok(!$('#iskraLog').textContent.includes('52346'))
assert.equal(errors.length, 1)
allow = true
tap('Clear')
assert.equal($('#iskraLog').textContent, '')
send('Как меня зовут?')
assert.doesNotMatch($('#iskraLog').textContent, /Ольга/)
tap('Talk')
mic.reject(Error('Нет диктовки'))
await later()
assert.equal(errors.pop(), 'Нет диктовки')
assert.equal(document.activeElement, $('#iskraText'))
tap('Orb')
assert.equal(phase(), 'listening')
mic.resolve('Привет')
await later()
assert.equal(phase(), 'speaking')
const first = tts
tap('Cut')
assert.equal(phase(), 'listening')
first(true)
await later()
assert.equal(phase(), 'listening')
mic.resolve('Который час?')
await later()
tts(true)
await later()
assert.equal(phase(), 'idle')
assert.ok(stopped > 0)

const calls = count
tap('Live')
mic.resolve('Скажи, который час?')
await later()
tts(true)
await wait(365)
assert.equal(phase(), 'listening')
assert.equal(count, calls + 2)
mic.resolve('Открой YouTube Music')
await later()
assert.ok(review())
tts(true)
await wait(365)
assert.equal(phase(), 'idle')
assert.equal(count, calls + 2)
assert.equal(commands.length, 1)
tap('Live')
mic.resolve('Стоп')
await later()
assert.equal(phase(), 'idle')
tap('Live')
mic.resolve('Привет')
await later()
tts(true)
await later()
tap('Stop')
await wait(365)
assert.equal(phase(), 'idle')
tap('Orb')
tap('Stop')
mic.resolve('Погода в Риге')
await later()
assert.doesNotMatch($('#iskraLog').textContent, /Риге/)
tap('Talk')
close()
mic.resolve('Привет')
await later()
assert.equal($('main').childElementCount, 0)
assert.equal(window.localStorage.length, 0)

let loads = 0, destroyed = 0, requests = []
let resolveModel
window.LanguageModel = {
  async availability(options) {
    assert.deepEqual(options.expectedOutputs[0].languages, ['ru'])
    return 'downloadable'
  },
  async create({signal}) {
    loads++
    assert.ok(!signal.aborted)
    return {
      async prompt(text, {signal}) {
        requests.push({text,signal})
        return new Promise(resolve => { resolveModel = resolve })
      },
      destroy(){ destroyed++ }
    }
  }
}
close = mount()
await later()
tap('Mode')
assert.equal($('#iskraModel').hidden, false)
allow = false
tap('Model')
assert.equal(loads, 0)
allow = true
tap('Model')
await later()
assert.equal(loads, 1)
assert.match($('#iskraMode').textContent, /ИИ/)
send('Искра, открой музыку')
assert.ok(review())
send('Мой пароль 98765')
assert.equal(requests.length, 0)
send('Сочини хокку')
assert.equal(phase(), 'thinking')
assert.equal(requests[0].text, 'Сочини хокку')
resolveModel('Открой карты <a href="#">проверка</a>')
await later()
assert.equal(phase(), 'idle')
assert.match($('#iskraLog').textContent, /Открой карты/)
assert.ok(!review() && !$('a'))
assert.equal(commands.length, 1)
send('Расскажи сказку')
tap('Stop')
assert.ok(requests.at(-1).signal.aborted)
resolveModel('Запоздалый ответ')
await later()
assert.doesNotMatch($('#iskraLog').textContent, /Запоздалый/)
send('Расскажи сказку')
window.dispatchEvent(new window.Event('gala-lock'))
resolveModel('Ещё один запоздалый ответ')
await later()
assert.ok(requests.at(-1).signal.aborted)
assert.equal(destroyed, 1)
assert.equal($('main').childElementCount, 0)
close()
assert.equal(destroyed, 1)
delete window.LanguageModel
window.PulseAndroid = {}
close = mount()
tap('Mode')
assert.equal($('#iskraPicker').hidden, false)
const file = $('#iskraPicker input')
Object.defineProperty(file, 'files', {value:[{name:'bad.txt',size:5}]})
file.dispatchEvent(new window.Event('change'))
assert.match(errors.at(-1), /GGUF/)
close()
// The card preserves the local day of the request. Opening it does not schedule an alarm.
mock.timers.enable({apis:['Date','setTimeout'], now:+new Date(2026,11,17,23,59,58)})
try {
  commands = []
  close = mount()
  tap('Talk')
  mic.resolve(wakeUp)
  await later()
  assert.match(spoken.at(-1), /18 декабря 2026 года в 05:00/)
  assert.match(spoken.at(-1), /5 часов 2 секунды/)
  assert.match(review().textContent, /05:00:02/)
  mock.timers.tick(2000)
  assert.match(review().textContent, /05:00:00/)
  assert.equal(commands.length,0)
  tap('Review')
  tap('Review')
  assert.equal(commands.length,1)
  assert.deepEqual(interpret(commands[0]),{kind:'alarm',value:'2026-12-18 05:00'})
  send('Разбуди меня через минуту')
  assert.match(review().textContent,/00:01:00/)
  mock.timers.tick(60000)
  assert.equal(review().disabled,true)
  tap('Review')
  assert.equal(commands.length,1)
} finally {
  close()
  mock.timers.reset()
}
window.close()
console.log('PASS — Искра: Russian dialogue, explicit reviews, voice loop, stop, session isolation and model lifecycle.')
