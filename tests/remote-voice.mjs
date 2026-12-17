import {test} from 'node:test'
import assert from 'node:assert/strict'
import {remoteRequest} from '../www/remote-voice.js'
import {isEN} from '../www/locale.js'

test('Targeting works before, inside and after a media request in Russian and English',()=>{
 for(const [text,target,kind,value=''] of [
  ['Галя, открой YouTube Music на моём айфоне','iphone','music'],
  ['Дот, открой на моём айфоне через Пульс YouTube Music','iphone','music'],
  ['Открой YouTube Music на айфоне 14 Pro Max','iphone','music'],
  ['На телефоне открой ютуб','phone','youtube'],
  ['На телефоне, открой ютуб Мьюзик','phone','music'],
  ['Слушай, Галя, открой мне YouTube Music на моём телефоне','phone','music'],
  ['На ПК открой ютуб музыку','pc','music'],
  ['На моём компьютере открой Apple Music','pc','apple'],
  ['Найди Кино в YouTube Music на моём ПК','pc','music','Кино'],
  ['Включи песню Сплин на планшете в Apple Music','tablet','apple','Сплин'],
  ['Проиграй Кино на Ютубе на моём андроиде','android','youtube','Кино'],
  ['Открой YouTube в моём браузере','browser','youtube'],
  ['Hey, Dot! Open YouTube Music on my iPhone.','iphone','music'],
  ['On my iPad open Apple Music','tablet','apple'],
  ['Play YouTube Music on my Android tablet','tablet','music'],
  ['Open YouTube Music on my Android phone','android','music'],
  ['Hey Iskra! Open Apple Music in my browser, please','browser','apple'],
  ['Play Get Lucky on YouTube Music on my tablet','tablet','music','Get Lucky'],
  ['Open on my laptop YouTube Music','pc','music'],
  ['YouTube Music on phone','phone','music'],
  ['Hi Dot, on my phone open youtube music','phone','music']
 ])assert.deepEqual(remoteRequest(text),{target,kind,value},text)
})

test('Local commands, drafts, translations and structured tasks stay with the regular parser',()=>{
 for(const text of [
  null,123,'Галя, открой YouTube Music','открой YouTube на весь экран',
  'Поставь будильник на завтра на 5 утра','Set an alarm in 20 minutes',
  'Заметка: поставь на моём айфоне будильник на завтра на 5 утра',
  'Play a song on YouTube Music','На YouTube найди камеры для телефона',
  'Заметка: на моём айфоне','Запомни: на телефоне открой YouTube Music',
  'Note to self: open YouTube on my phone','Пост в X: на телефоне открой ютуб',
  'Translate: open Apple Music on my phone',
  '{"pulse":1,"kind":"note","value":"Open YouTube on my phone"}'
 ])assert.equal(remoteRequest(text),null,String(text))
})

test('Explicit alarm requests retain the target and the receiving device resolves the calendar day',()=>{
 for(const [text,target,value] of [
  ['поставь на моём айфоне будильник на завтра на 5 утра','iphone','tomorrow 05:00'],
  ['Поставь будильник на моём айфоне на завтра на 5 утра','iphone','tomorrow 05:00'],
  ['Галя, поставь будильник на завтра на пять утра на айфоне 14 Pro Max','iphone','tomorrow 05:00'],
  ['Дот, через пульсу на телефоне разбуди меня завтра в пять утра','phone','tomorrow 05:00'],
  ['На моём андроиде поставь будильник через час и десять минут','android','+70'],
  ['Установи будильник на планшете на 18 декабря 2026 года в 05:00','tablet','2026-12-18 05:00'],
  ['Hey Dot, set an alarm on my iPhone for 5 a.m. tomorrow','iphone','tomorrow 05:00'],
  ['Wake me up tomorrow at 5 AM on my Android phone','android','tomorrow 05:00'],
  ['Set my alarm for 6:20 pm tomorrow on my tablet','tablet','tomorrow 18:20'],
  ['Set an alarm on my phone in one hour and ten minutes','phone','+70'],
  ['On my computer set an alarm in 30 minutes','pc','+30']
 ])assert.deepEqual(remoteRequest(text),{target,kind:'alarm',value},text)
 for(const text of [
  'Не ставь будильник на моём айфоне на пять утра','Разбуди меня на телефоне и позвони маме',
  'Поставь будильник на телефоне в 5 утра и на андроиде в 7 утра','На моём телефоне в пять утра',
  'Разбуди меня на телефоне','На айфоне поставь будильник на 25:05',
  'How long until my alarm at 8 am on my phone','Wake me up at 5 am in my browser',
  'On my phone set an alarm at 5 am and send a message','Set alarm in 15 minutes on my phone and my PC'
 ])assert.deepEqual(Object.keys(remoteRequest(text)||{}),['error'],text)
})

test('Unsupported actions and ambiguous targets cannot become local launches or remote searches',()=>{
 for(const text of [
  'На телефоне открой камеру','Галя, открой Telegram на айфоне',
  'На ПК позвони маме','Open Photos on my iPhone','Open YouTube Music on my tablet and on my PC',
  'Открой YouTube Music на айфоне или на телефоне','Не открывай YouTube Music на ПК',
  'На моём телефоне открой YouTube Music и позвони маме','Открой YouTube Music на телефоне позвони маме',
  'отправь ютуб на айфоне','Open YouTube Music on my phone call Mom',
  'Open YouTube Music on my Android; then send an email','Open YouTube Music on my phone API key',
  'Открой YouTube на телефоне, переведи деньги','Открой YouTube на ПК https://example.org',
  'Open YouTube on my phone\nOpen Photos','Open YouTube on my ph\u200bone',
  'Открой YouTube на телефоне \u202eYouTube','Открой YouTube Music на айфоне {X}',
  'На телефоне','Галя, на телефоне открой ютуб '+'x'.repeat(201)
 ]){
  const result=remoteRequest(text)
  assert.deepEqual(Object.keys(result||{}),['error'],text)
  assert.match(result.error,isEN?/Name one device/:/Назовите одно устройство/,text)
 }
})
