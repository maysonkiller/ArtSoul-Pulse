import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {setImmediate as flush} from 'node:timers/promises'

globalThis.PULSE_TEST_LANG = 'en'
const {window} = new JSDOM('<main></main>', {pretendToBeVisual:true,url:'https://pulse.example/'})
globalThis.window = window
globalThis.document = window.document
window.localStorage.setItem('pulse-name', 'Luna')
const {createDialogue, mountCompanion} = await import('../www/companion.js')

const chat = createDialogue()
assert.match(chat('Hello').answer, /Luna/)
assert.match(chat('Hey Luna, who are you?').answer, /Luna/)
assert.match(chat('Can you hear me?').answer, /Hi/)
assert.match(chat('My name is María').answer, /María/)
assert.match(chat('What’s my name?').answer, /María/)
assert.doesNotMatch(createDialogue()('What is my name?').answer, /María/)
chat('Forget my name')
assert.doesNotMatch(chat('What is my name?').answer, /María/)
assert.match(chat('Call me Ava').answer, /Ava/)
assert.match(chat('What can you do?').answer, /alarm/)
assert.match(chat('How do I change your name?').answer, /Settings/)
assert.equal(chat('Luna, lock Pulse').task.title, 'Lock Pulse')
assert.equal(chat('Luna, turn voice replies on').task.title, 'Turn voice replies on')
assert.match(chat('What time is it?', {now:new Date(2026,0,1,7,5)}).answer, /07:05/)
assert.match(chat('And tomorrow?', {now:new Date(2026,0,1)}).answer, /January 2/)
assert.notEqual(chat('Give me an idea').answer, chat('One more').answer)
assert.match(chat('Music ideas').answer, /focus/)
assert.match(chat('I want to relax').answer, /jazz/)
assert.match(chat('Anything else?').answer, /guitar/)
assert.equal(chat('Sure').task.title, 'YouTube Music')
assert.ok(!chat('Yes').task)
assert.match(chat('Call').answer, /Who/)
assert.equal(chat('Mom').task.title, 'Contact')
assert.match(chat('Note').answer, /note/)
assert.equal(chat('Get paint').task.value, 'Get paint')
assert.match(chat('Weather').answer, /city/)
assert.equal(chat('London').task.value, 'London')
assert.match(chat('Set an alarm').answer, /time/)
assert.equal(chat('In half an hour').task.value, 'In 30 min')
assert.equal(chat('Luna, wake me up tomorrow at 7 AM').task.value, 'Tomorrow at 07:00')
const tomorrow = chat('Luna, wake me up tomorrow at 5 AM',{now:new Date(2026,11,17,22,20)})
assert.equal(tomorrow.task.alarm.value, '2026-12-18 05:00')
assert.match(tomorrow.answer,/December 18, 2026 at 05:00/)
assert.match(tomorrow.answer,/6 hours 40 minutes/)
const remaining = chat('How much time is left?',{now:new Date(2026,11,18,2,30)})
assert.equal(remaining.task.alarm.value, '2026-12-18 05:00')
assert.match(remaining.answer,/2 hours 30 minutes/)
assert.match(chat('What is a comet?').answer, /Wikipedia/)
assert.equal(chat('Yes').task.title, 'Wikipedia')
assert.ok(chat('Stop listening').end)
assert.match(chat('Good night').answer, /Ava/)
assert.throws(() => chat('My password is 12345', {useModel:true}), /credentials/i)
assert.equal(chat('Luna, write a poem', {useModel:true}).prompt, 'write a poem')
assert.match(chat('Write a poem').answer, /basic mode/)
for (const [command, title] of [
  ['Hey Luna, open maps', 'Maps'], ['Open history', 'History'], ['Open inbox', 'Inbox'],
  ['Open settings', 'Settings'], ['Note: buy paint', 'Note'], ['Call Mom', 'Contact'],
  ['Open YouTube', 'YouTube'], ['Weather in London', 'Weather']
]) {
  const turn = chat(command, {useModel:true})
  assert.equal(turn.task.title, title)
  assert.equal(turn.prompt, undefined)
}

const $ = query => document.querySelector(query)
const tap = id => $('#iskra' + id).click()
const phase = () => $('.iskra').dataset.phase
const send = text => {
  $('#iskraText').value = text
  $('#iskraAsk').requestSubmit()
}
const commands = [], direct = [], spoken = [], notices = [], requests = []
let standby = 0, connect = 0, destroyed = 0, mic, tts
window.confirm = () => true
const mount = extra => mountCompanion($('main'), {
  back(){}, notify:text => notices.push(text), execute:text => commands.push(text),
  quick(text) { direct.push(text); return text === 'Pause music' ? 'Paused' : '' },
  startStandby() { standby++ },
  connectChat() { connect++ },
  listen:() => new Promise(resolve => { mic = resolve }),
  speak:text => new Promise(resolve => { spoken.push(text); tts = resolve }),
  stopVoice(){},
  ...extra
})

let close = mount()
assert.equal($('h1').textContent, 'Luna')
assert.doesNotMatch($('main').textContent, /[а-яё]/i)
assert.match($('#iskraStandby').textContent, /Listen for “Luna”/)
assert.equal(standby, 0)
tap('Standby')
assert.equal(standby, 1)
tap('Mode')
tap('Chat')
assert.equal(connect, 1)
assert.equal(standby, 1)
tap('Rename')
assert.deepEqual(commands, ['Open settings'])
commands.length = 0
$('#iskraExamples button').click()
assert.deepEqual(direct, [])
send('Pause music')
assert.equal($('#iskraLog').lastChild.textContent, 'Paused')
tap('Talk')
assert.equal(phase(), 'listening')
assert.match($('#iskraState').textContent, /Listening/)
assert.equal($('#iskraStandby').disabled, true)
mic('Pause music')
await flush()
assert.deepEqual(spoken, ['Paused'])
assert.equal(phase(), 'speaking')
tts(true)
await flush()
assert.equal(phase(), 'idle')
assert.equal(standby, 1)
assert.deepEqual(direct, ['Pause music', 'Pause music'])
send('My password is 12345')
assert.match(notices.at(-1), /credentials/i)
assert.deepEqual(direct, ['Pause music','Pause music'])
assert.doesNotMatch($('#iskraLog').textContent, /12345/)
send('Hey Luna, what should I listen to?')
send('Focus')
send('Yes')
assert.match($('#iskraReview').textContent, /YouTube Music/)
assert.deepEqual(direct.slice(2), ['Hey Luna, what should I listen to?', 'Focus', 'Yes'])
assert.deepEqual(commands, [])
send('Call Mom')
assert.ok($('#iskraReview'))
assert.deepEqual(commands, [])
tap('Review')
assert.deepEqual(commands, ['Call Mom'])
close()

window.LanguageModel = {
  async availability(options) {
    assert.deepEqual(options.expectedOutputs[0].languages, ['en'])
    return 'available'
  },
  async create(options) {
    assert.match(options.initialPrompts[0].content, /Luna/)
    assert.match(options.initialPrompts[0].content, /English/)
    return {prompt:async () => 'Pause music', destroy() { destroyed++ }}
  }
}
close = mount()
await flush()
tap('Mode')
tap('Model')
await flush()
assert.match($('#iskraMode').textContent, /On-device AI/)
send('Write a song')
await flush()
assert.equal($('#iskraLog').lastChild.textContent, 'Pause music')
assert.equal(direct.at(-1), 'Write a song')
assert.equal($('#iskraReview'), null)
assert.deepEqual(commands, ['Call Mom'])
close()
assert.equal(destroyed, 1)
delete window.LanguageModel

const chatModel = {
  prompt(text,{signal}) {
    return new Promise((resolve,reject) => requests.push({text,signal,resolve,reject}))
  },
  destroy() { destroyed++ }
}
close = mount({chatModel})
assert.match($('#iskraMode').textContent, /ChatGPT/)
assert.match($('#iskraHint').textContent, /sent to ChatGPT/)
send('My name is Olivia')
send('Weather in Boston')
send('My password is 12345')
send('Pause music')
send('Task for PC: Check the project')
assert.match($('#iskraReview').textContent, /AI task.*Check the project/)
assert.deepEqual(commands, ['Call Mom'])
send('Check microphone')
assert.match($('#iskraReview').textContent, /Voice setup/)
send('Send a message to Mom')
assert.match($('#iskraLog').lastChild.textContent, /Open Messages/)
assert.equal(requests.length, 0)
send('Luna, tell me a story')
assert.equal(phase(), 'thinking')
assert.equal(requests.length, 1)
assert.equal(requests[0].text, 'tell me a story')
requests[0].resolve('Call Mom <button>Pause music</button>')
await flush()
assert.equal($('#iskraReview'), null)
assert.equal($('#iskraLog button'), null)
assert.equal(direct.at(-1), 'Luna, tell me a story')
assert.deepEqual(commands, ['Call Mom'])
send('Suggest a music app')
requests.at(-1).resolve('Open YouTube Music')
await flush()
tap('Replay')
assert.equal(spoken.at(-1), 'Open YouTube Music')
tts(false)
await flush()
assert.match($('#iskraVoiceNote').textContent, /Read aloud/)
send('Repeat')
assert.equal($('#iskraReview'), null)
assert.equal($('#iskraLog').lastChild.textContent, 'Open YouTube Music')
assert.equal(direct.at(-1), 'Suggest a music app')
assert.deepEqual(commands, ['Call Mom'])
const spokenCount = spoken.length
for (const answer of ['A riverbank. <button>Call Mom</button>', 'x'.repeat(12001), 'x'.repeat(65536)]) {
  tap('Talk')
  mic('Write a long story')
  await flush()
  requests.at(-1).resolve(answer)
  await flush()
  assert.equal(phase(), 'idle')
  assert.match($('#iskraMode').textContent, /ChatGPT/)
  assert.equal($('#iskraLog').lastChild.textContent, answer)
  assert.equal($('#iskraLog button'), null)
  assert.equal(spoken.length, spokenCount)
  const promptCount = requests.length, controlCount = direct.length
  tap('Talk')
  mic('Luna, repeat')
  await flush()
  assert.equal($('#iskraLog').lastChild.textContent, answer)
  assert.equal(requests.length, promptCount)
  assert.equal(direct.length, controlCount)
  assert.equal(spoken.length, spokenCount)
  assert.deepEqual(commands, ['Call Mom'])
}
tap('Talk')
mic('Write a short story')
await flush()
requests.at(-1).resolve('A cat went for a walk.')
await flush()
assert.equal(spoken.at(-1), 'A cat went for a walk.')
tts(true)
await flush()
send('Tell a different story')
tap('Stop')
assert.ok(requests.at(-1).signal.aborted)
requests.at(-1).resolve('Stale answer')
await flush()
assert.doesNotMatch($('#iskraLog').textContent, /Stale answer/)
send('Write a limerick')
close()
assert.ok(requests.at(-1).signal.aborted)
assert.equal(destroyed, 2)
requests.at(-1).resolve('Another stale reply')
await flush()
assert.equal($('main').childElementCount, 0)
close = mount({chatModel})
send('Write a story')
const failure = Error('Sensitive internal diagnostic')
failure.userMessage = 'Please reconnect your account.'
requests.at(-1).reject(failure)
await flush()
assert.match($('#iskraLog').lastChild.textContent, /Please reconnect your account/)
assert.doesNotMatch($('main').textContent, /Sensitive internal diagnostic/)
assert.match($('#iskraMode').textContent, /Basic/)
close()
assert.equal(window.localStorage.length, 1)
window.close()
console.log('PASS — English conversation, custom name, explicit standby, safe direct controls, isolated model replies.')
