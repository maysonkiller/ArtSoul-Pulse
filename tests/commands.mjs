import assert from 'node:assert/strict'
import {test} from 'node:test'
import {interpret, isOpenRequest, isStructuredRequest, normalizeRequest, screenFor, telegramSearch, validate} from '../www/core.js'
import {wakeMatch} from '../www/locale.js'

test('spoken greetings respect the configured wake name and preserve dictation', () => {
  assert.equal(wakeMatch('Алло, Луна Мая! Открой камеру.', 'Луна Мая'), 'Открой камеру.')
  assert.equal(wakeMatch('Hello… Luna! Open YouTube.', 'Luna'), 'Open YouTube.')
  for (const text of ['Hey Lunar, open YouTube', 'Hello, Iskra, turn on music', 'Open Luna']) {
    assert.equal(wakeMatch(text, 'Luna'), null)
  }
  assert.equal(normalizeRequest('Алло, Искра, открой мне, пожалуйста, Калькулятор!'), 'открой Калькулятор')
  assert.equal(normalizeRequest('Алло, открой мне «Калькулятор», пожалуйста.'), 'открой Калькулятор')
  assert.equal(normalizeRequest('Hello, Iskra. Could you please open Calculator for me, please?'), 'open Calculator')
  assert.equal(normalizeRequest('Алло! Искра…'), '')
  assert.equal(isOpenRequest('Telegram'), false)
  assert.equal(isOpenRequest('Заметка: открой камеру!'), false)
  assert.equal(isOpenRequest('Не открывай YouTube'), false)
  assert.equal(isOpenRequest('Алло! Включи, пожалуйста, Ютуб.'), true)
})

test('local screens accept short names and natural requests in either language', () => {
  const screens = {
    camera:['камеру', 'camera app'], photo:['мои фото', 'my photos'], video:['все мои видео', 'my videos'],
    audio:['звук', 'sound'], music:['Ютуб Мьюзик', 'YouTube Music'], apple:['Эпл Мюзик', 'Apple Music'],
    youtube:['Ютюб', 'You Tube'], podcast:['подкасты', 'Apple Podcasts'], telegram:['телеграмм', 'Telegram'],
    sms:['сообщения', 'messages'], call:['телефон', 'phone'], email:['почту', 'mail'], contact:['контакты', 'contacts'],
    x:['пост в икс', 'X post'], note:['заметки', 'notes'], web:['сайт', 'browser'], maps:['карты', 'maps'],
    alarm:['будильник', 'alarm'], translate:['переводчик', 'translator'], weather:['погоду', 'weather'],
    wiki:['Википедию', 'Wikipedia'], form:['заявление', 'form'], shield:['настройки', 'settings'],
    home:['главный экран', 'home screen'], help:['примеры команд', 'voice commands'],
    inbox:['входящие', 'inbox'], clock:['журнал', 'history'], companion:['голосовой чат', 'voice chat']
  }
  for (const [kind, [ru, en]] of Object.entries(screens)) {
    for (const text of [ru, en, 'Алло, Искра, открой мне ' + ru + '!', 'Открой ' + ru + ' мне, пожалуйста.',
        'Hello! Could you please open the ' + en + '?', 'Show me ' + en + ', please!']) {
      assert.equal(screenFor(text), kind, text)
    }
  }
  for (const text of ['Открой мне приложение «Телеграм»', 'Go to the Telegram app', 'Зайди в телеграмм',
      'Открой сообщения в Телеграме', 'Open Telegram messenger', 'Open Telegram please for me']) {
    assert.equal(screenFor(text), 'telegram', text)
    assert.throws(() => interpret(text), text)
  }
  for (const text of ['напиши мне историю','show me the messages and send one','please approve','Открой и подтверди']) {
    assert.equal(screenFor(text), '', text)
  }
})

test('provider names and media commands agree between navigation and proposals', () => {
  for (const [text, kind] of [
    ['Алло, Искра, открой мне YouTube Music.', 'music'], ['открой ютюб мьюзик', 'music'],
    ['Ютуб Мюзик', 'music'], ['Включи Ютуб музыку', 'music'], ['YouTube, Music', 'music'],
    ['Запусти приложение «YT Music».', 'music'], ['Open Apple Music for me', 'apple'],
    ['Open the YouTube Music app', 'music'], ['Open my music app', 'music'], ['Show me my photo gallery', 'photo'],
    ['Включи пожалуйста Ютуб!', 'youtube'], ['Покажи мне мои фото!', 'photo'],
    ['Открой мне звук.', 'audio'], ['Включи аудиозаписи', 'audio'], ['Сделай мне фото!', 'camera'],
    ['Show me, please, my videos.', 'video'], ['Could you open the camera?', 'camera']
  ]) {
    assert.deepEqual(interpret(text), {kind, value:''}, text)
    assert.equal(screenFor(text), kind, text)
  }
  for (const [text, kind, value] of [
    ['Найди мне, пожалуйста, джаз в Ютуб Мьюзик.', 'music', 'джаз'],
    ['Search YouTube for Moon Light, please!', 'youtube', 'Moon Light'],
    ['Алло, запиши, пожалуйста, заметку: Открой  камеру, пожалуйста!', 'note', 'Открой  камеру, пожалуйста!'],
    ['Please write an X post: Show me my photos, please!', 'x', 'Show me my photos, please!'],
    ['Переведи, пожалуйста, на английский: Открой фото!', 'translate', 'Открой фото!'],
    ['Алло, поставь мне, пожалуйста, будильник на семь утра.', 'alarm', '07:00'],
    ['Отправь, пожалуйста, сообщение на номер плюс один два ноль два пять пять пять ноль один два три.', 'sms', '+12025550123']
  ]) {
    assert.equal(screenFor(text), '', text)
    assert.deepEqual(interpret(text), {kind, value}, text)
  }
})

test('Telegram search and inbox hints stay local and never become profile tasks', () => {
  for (const [text, query] of [
    ['Найди в Телеграме Лунный свет', 'Лунный свет'], ['Поищи рок в Телеграмме.', 'рок'],
    ['Открой Телеграм и найди канал Космос', 'Космос'], ['Telegram поиск: музыка', 'музыка'],
    ['Search Telegram for night sky', 'night sky'], ['Find Space in Telegram!', 'Space'],
    ['Последнее сообщение в Телеграм', 'последнее сообщение'],
    ['Открой моё последнее сообщение в Телеграме.', 'последнее сообщение'],
    ['Открой Telegram и покажи последнее сообщение', 'последнее сообщение'],
    ['Покажи непрочитанные сообщения в Telegram', 'непрочитанные'],
    ['Open the last Telegram message', 'last message'], ['Show me my latest message in Telegram', 'last message'],
    ['Show unread messages on Telegram', 'unread']
  ]) {
    assert.equal(screenFor(text), '', text)
    assert.equal(telegramSearch(text), query, text)
    assert.throws(() => interpret(text), text)
  }
  for (const text of ['Открой Telegram @example', 'Найди @example в Telegram', 'Телеграмм собака example', 'Open Telegram profile at example']) {
    assert.equal(telegramSearch(text), null, text)
    assert.deepEqual(interpret(text), {kind:'telegram', value:'example'}, text)
  }
  for (const text of ['Telegram', 'Открой мне Telegram', 'Заметка: последнее сообщение в Телеграм', 'Note: search Telegram for stars']) {
    assert.equal(telegramSearch(text), null, text)
  }
  assert.throws(() => validate('telegram', ''))
  assert.throws(() => validate('sms', ''))
})

test('pasted data, credentials and malformed recipients never become local shortcuts', () => {
  const task = '{"pulse":1,"kind":"youtube","value":""}'
  for (const text of [task, '\x60\x60\x60json\n' + task + '\n\x60\x60\x60', 'Open Telegram ' + task]) {
    assert.ok(isStructuredRequest(text))
    assert.equal(isOpenRequest(text), false)
    assert.equal(screenFor(text), '')
    assert.equal(telegramSearch(text), null)
  }
  for (const text of [
    'Алло, открой приложение банка!', 'Пожалуйста, переведи мне деньги', 'Search Telegram for my password',
    'Open Telegram @share', 'Открой Телеграм @example?start=hello', 'Open Telegram @example and send',
    'Open Telegram https://t.me/example', 'Confirm in Telegram', 'SMS +12025550123 app', 'Email sample@example.org section',
    '{"pulse":1,"kind":"telegram","value":""}', '{"pulse":1,"kind":"youtube","value":"","approved":true}'
  ]) {
    assert.equal(screenFor(text), '', text)
    assert.throws(() => interpret(text), text)
  }
  assert.throws(() => telegramSearch('Search Telegram for my password'))
  assert.throws(() => telegramSearch('Найди в Telegram https://example.org/'))
})
