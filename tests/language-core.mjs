import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

// Each locale is fixed when the module graph loads, as on a fresh page.
const language = process.argv[2]
if (!language) {
  for (const lang of ['ru', 'en']) {
    test('interface language ' + lang, () => {
      execFileSync(process.execPath, [fileURLToPath(import.meta.url), lang], {stdio:'inherit'})
    })
  }
} else {
  globalThis.PULSE_TEST_LANG = language
  let name = 'Luna'
  globalThis.window = {
    document: {}, navigator: {languages: ['ru-RU','en-US']},
    localStorage: {getItem: key => key === 'pulse-name' ? name : null}
  }
  const {labels, screenFor, interpret, href, validate, readerAllowed} = await import('../www/core.js')
  const en = language === 'en'
  const form = '{"site":"https://example.org/form","fields":{"Name":"Anne"}}'
  const actions = [
    ['Draft an X post: Good morning!', 'x', 'Good morning!'],
    ['Call +1 (202) 555-0123.', 'call', '+12025550123'],
    ['Call Mom from my contacts', 'contact', 'Mom'],
    ['Take a note: Wake me up at seven.', 'note', 'Wake me up at seven.'],
    ['Open the website example dot org', 'web', 'https://example.org/'],
    ['Fill out a form ' + form, 'form', form],
    ['Search YouTube for piano lessons', 'youtube', 'piano lessons'],
    ['Find smooth jazz on YouTube Music', 'music', 'smooth jazz'],
    ['Play Queen on Apple Music', 'apple', 'Queen'],
    ['Show me London on Apple Maps', 'maps', 'London'],
    ['Send a text message to +1 202 555 0123', 'sms', '+12025550123'],
    ['Send an email to Anne at example dot org', 'email', 'Anne@example.org'],
    ['Show my photos', 'photo', ''],
    ['Choose a video from my gallery', 'video', ''],
    ['Select an audio file', 'audio', ''],
    ['Take a picture', 'camera', ''],
    ['Search Apple Podcasts for science', 'podcast', 'science'],
    ['Look up coral reefs on Wikipedia', 'wiki', 'coral reefs'],
    ['Translate this to English: Доброе утро!', 'translate', 'Доброе утро!'],
    ['What’s the weather like in Prague?', 'weather', 'Prague'],
    ['Open Telegram profile @example', 'telegram', 'example'],
    ['Set an alarm for 7 AM', 'alarm', '07:00']
  ]
  assert.deepEqual(actions.map(row => row[1]), Object.keys(labels))
  assert.equal(labels.note, en ? 'Note' : 'Заметка')
  for (const [command, kind, value] of actions) {
    const phrase = 'Hey, Luna, could you please ' + command
    assert.deepEqual(interpret(phrase), {kind, value}, phrase)
    assert.equal(screenFor('Open ' + labels[kind]), kind, labels[kind])
  }
  const navigation = [
    ['go home', 'домой', 'home'], ['Open the inbox', 'входящие', 'inbox'],
    ['show me my history', 'журнал', 'clock'], ['go to settings', 'настройки', 'shield'],
    ['help', 'помощь', 'help'], ['let’s talk', 'давай поговорим', 'companion']
  ]
  for (const [english, russian, key] of navigation) {
    assert.equal(screenFor('Hey Luna, ' + english), key, english)
    assert.equal(screenFor('Luna, ' + russian), key, russian)
  }
  name = 'Луна Мая'
  assert.deepEqual(interpret('Эй, Луна Мая! Включи джаз на YouTube Music.'), {kind:'music', value:'джаз'})
  assert.deepEqual(interpret('Луна Мая, call Mom'), {kind:'contact',value:'Mom'})
  assert.deepEqual(interpret('Сделай мне пост в Икс: Привет!'), {kind:'x',value:'Привет!'})
  assert.deepEqual(interpret('Позвони плюс один два ноль два пять пять пять ноль один два три'), {kind:'call',value:'+12025550123'})
  assert.deepEqual(interpret('Dial plus one two zero two five five five zero one two three'), {kind:'call',value:'+12025550123'})
  assert.deepEqual(interpret('Покажи прогноз погоды в Москве.'), {kind:'weather',value:'Москве'})
  assert.equal(href(interpret('Directions to New York')), 'https://maps.apple.com/?daddr=New%20York')
  assert.equal(href(interpret('Маршрут до New York')), 'https://maps.apple.com/?daddr=New%20York')
  assert.equal(href(interpret('Read the Wikipedia article on New York')), 'https://en.wikipedia.org/wiki/New_York')
  assert.equal(decodeURIComponent(href(interpret('Читай статью «Чёрное море».'))), 'https://ru.wikipedia.org/wiki/Чёрное_море')
  for (const page of ['https://en.wikipedia.org/wiki/Paris', 'https://ru.wikipedia.org/wiki/Казань',
    'https://support.apple.com/guide/iphone/intro/ios', 'https://developer.android.com/guide/components/activities']) {
    assert.equal(readerAllowed(page), true)
  }
  for (const page of ['https://en.wikipedia.org/wiki/Special:Login', 'https://support.apple.com/login',
    'https://en.wikipedia.org/wiki/A?b', 'https://en.wikipedia.org/wiki/A/%2F', 'https://localhost/wiki/Paris',
    'https://en.wikipedia.org@evil.com/wiki/A', 'https://bank.example.org', 'https://developer.android.com/guide/login/x']) {
    assert.equal(readerAllowed(page), false)
  }
  assert.equal(new URL(href(interpret('Wikipedia Paris'))).hostname, language + '.wikipedia.org')
  assert.equal(new URL(href(interpret('Weather in Paris'))).searchParams.get('q'), en ? 'weather Paris' : 'погода Paris')
  for (const command of ['approve', 'yes', 'allow once', 'подтверди', 'confirm', 'approve and send',
      'send money', 'Call +12025550123;1234', 'SMS +12025550123?body=hi', 'Email a@b.com?bcc=x@y.com',
      'Open https://bank.example.org', 'Note: my passcode is 1234', 'Note: security code 111',
      'post on X: password 1234', 'Заметка: одноразовый код 1234', 'Pay $100',
      '{"pulse":1,"kind":"x","value":"hello","approved":true}']) {
    assert.equal(screenFor(command), '', command)
    assert.throws(() => interpret(command), error => en ? !/[а-я]/i.test(error.message) : /[а-я]/i.test(error.message), command)
  }
  for (const kind of Object.keys(labels)) {
    assert.throws(() => validate(kind,'password 1234'), en ? /private credentials/ : /секреты/)
  }
}
