import {test} from 'node:test'
import assert from 'node:assert/strict'
import {labels, validate, interpret, href, uuid7} from '../www/core.js'
const form = JSON.stringify({site:'https://example.org/form', fields:{Имя:'Анна', Город:'Варшава'}})
const cases = [
  ['Пост в X: Сегодня проверяю Искру с телефона.', 'x', 'Сегодня проверяю Искру с телефона.'],
  ['Искра, позвони по номеру +1 (202) 555-0123.', 'call', '+12025550123'],
  ['Позвони маме', 'contact', 'маме'],
  ['Пульс, запиши заметку: Купить краски!', 'note', 'Купить краски!'],
  ['Искра, открой сайт example.org', 'web', 'https://example.org/'],
  [form, 'form', form],
  ['Открой YouTube', 'youtube', ''],
  ['Искра, через Пульс открой YouTube Music', 'music', ''],
  ['Искра, подключись к приложению Пульс и открой Apple Music!', 'apple', ''],
  ['Покажи на карте Москва', 'maps', 'Москва'],
  ['Напиши СМС на номер +1 202 555-0123', 'sms', '+12025550123'],
  ['Напиши письмо на адрес info+test@example.org', 'email', 'info+test@example.org'],
  ['Выбери фото из галереи', 'photo', ''],
  ['Покажи видео', 'video', ''],
  ['Открой аудиофайл', 'audio', ''],
  ['Сделай фото', 'camera', ''],
  ['Найди в Apple Podcasts Космос', 'podcast', 'Космос'],
  ['Найди в Википедии Самарканд', 'wiki', 'Самарканд'],
  ['Переведи на английский: Привет!', 'translate', 'Привет!'],
  ['Покажи погоду в Праге.', 'weather', 'Праге'],
  ['Открой Telegram @example', 'telegram', 'example'],
  ['Искра, разбуди меня в семь утра', 'alarm', '07:00']
]
test('all supported kinds have deterministic proposals from voice text and both JSON formats', () => {
  assert.deepEqual(cases.map(row => row[1]), Object.keys(labels))
  for (const [command, kind, value] of cases) {
    const expected = {kind, value}
    assert.deepEqual(interpret(command), expected)
    assert.deepEqual(validate(kind,value), expected)
    for (const key of ['gala', 'pulse']) {
      const wrapped = JSON.stringify({[key]:1, kind, value})
      assert.deepEqual(interpret(wrapped), expected)
      assert.deepEqual(interpret('```json\r\n'+wrapped+'\r\n```'), expected)
    }
  }
})
test('voice punctuation, Russian aliases and contact hand-off', () => {
  for (const [input,kind,value] of [
    ['Искра, через Пульс, открой Ютуб Мьюзик.', 'music', ''],
    ['Открой Эппл Мьюзик', 'apple', ''],
    ['Включи джаз на YouTube Music', 'music', 'джаз'],
    ['Найди в Apple Music Queen', 'apple', 'Queen'],
    ['Найди на Ютубе обзор', 'youtube', 'обзор'],
    ['Искра, запиши купить хлеб', 'note', 'купить хлеб'],
    ['Подготовь пост в Х: Привет! Как дела?', 'x', 'Привет! Как дела?'],
    ['Открой контакты', 'contact', ''],
    ['Позвони Анне из записной книги', 'contact', 'Анне'],
    ['Открой сайт https://example.org/about', 'web', 'https://example.org/about'],
    ['Пульс, открой камеру!', 'camera', ''],
    ['Открой галерею', 'photo', ''],
    ['Запиши видео', 'camera', ''],
    ['Galya — через «Пульс», покажи мне мои фотографии!', 'photo', ''],
    ['Искра! Открой изображения.', 'photo', ''],
    ['Покажи мои видео из галереи', 'video', ''],
    ['Покажи Photos', 'photo', ''],
    ['Show images', 'photo', ''],
    ['Show videos', 'video', ''],
    ['Galya, play music on YouTube Music.', 'music', ''],
    ['Искра, включи музыку на YouTube Music!', 'music', ''],
    ['Galya, включи музыку Queen в YouTube Music.', 'music', 'Queen'],
    ['Открой Эппл Подкасты.', 'podcast', ''],
    ['Искра, проложи маршрут до Кремля.', 'maps', 'маршрут до Кремля'],
    ['Как добраться до Эрмитажа?', 'maps', 'маршрут до Эрмитажа'],
    ['Какая погода в Москве?', 'weather', 'Москве'],
    ['Переведи Доброе утро на английский', 'translate', 'Доброе утро'],
    ['Открой профиль @example в Телеграме.', 'telegram', 'example']
  ]) assert.deepEqual(interpret(input), {kind, value}, input)
})
test('only HTTPS search, translation, route preview and public Telegram profiles', () => {
  const phrase = 'Привет! # &x=1?'
  for (const [kind,origin,param,prefix] of [
    ['wiki','https://ru.wikipedia.org','search',''],
    ['podcast','https://podcasts.apple.com','term',''],
    ['translate','https://translate.google.com','text',''],
    ['weather','https://www.google.com','q','погода ']
  ]) {
    const url = new URL(href({kind, value:phrase}))
    assert.equal(url.origin,origin)
    assert.equal(url.hash,'')
    assert.equal(url.searchParams.get(param),prefix+phrase)
    assert.equal(url.searchParams.has('x'),false)
    if(kind === 'translate') assert.equal(url.searchParams.get('tl'),'en')
    assert.throws(()=>validate(kind,'я'.repeat(201)))
  }
  for (const kind of ['wiki','weather','translate','telegram']) assert.throws(()=>validate(kind,''))
  assert.equal(href({kind:'podcast',value:''}), 'https://podcasts.apple.com/')
  assert.equal(href({kind:'telegram',value:'@hello_world'}),'https://t.me/hello_world')
  assert.equal(href({kind:'maps',value:'маршрут до New York &x=1'}),'https://maps.apple.com/?daddr=New%20York%20%26x%3D1')
  for (const value of ['1234567','@mail','@example?text=hi','https://t.me/abcde','@share',
    'wallet','@joinchat','login','+123456789','hero_bot?start=test','user/name','@hello hello']) {
    assert.throws(()=>href({kind:'telegram',value}))
  }
})
test('handoffs contain fixed destinations and encoded search or editor data', () => {
  const value = 'Зелёный чай &url=https://example.com/ ? # 🍵'
  for (const [kind, host, param] of [
    ['x','x.com','text'],['youtube','www.youtube.com','search_query'],
    ['music','music.youtube.com','q'],['apple','music.apple.com','term'],
    ['maps','maps.apple.com','q']
  ]) {
    const url = new URL(href({kind, value}))
    assert.equal(url.origin,'https://'+host)
    assert.equal(url.hash,'')
    assert.deepEqual([...url.searchParams], [[param,value]])
  }
  for (const [kind,expected] of [
    ['music','https://music.youtube.com/'],['youtube','https://www.youtube.com/'],
    ['apple','https://music.apple.com/'],['contact',null],['photo',null],
    ['video',null],['audio',null],['camera',null]
  ]) assert.equal(href({kind,value:''}),expected)
  assert.equal(href({kind:'note',value:'Тест'}),null)
  assert.equal(href({kind:'contact',value:'Аня'}),null)
  assert.equal(href({kind:'form',value:form}), 'https://example.org/form')
  assert.equal(href({kind:'web',value:'https://example.org'}),'https://example.org/')
  assert.equal(href({kind:'call',value:'+12025550123'}),'tel:+12025550123')
  assert.equal(href({kind:'sms',value:'+12025550123'}),'sms:+12025550123')
  assert.equal(href({kind:'email',value:'one+two@example.org'}),'mailto:one+two@example.org')
})
test('no state, capabilities, duplicates, authority or credentials from chat', () => {
  for (const data of ['{"pulse":1,"kind":"x","value":"hello","approved":true}',
    '{"gala":1,"kind":"call","value":"1234567","state":"OK"}',
    '{"pulse":1,"kind":"x","kind":"note","value":"x"}',
    '{"gala":1,"kind":"note","value":"a","value":"b"}',
    '{"gala":1,"kind":"__proto__","value":""}', '{"pulse":true,"kind":"x","value":"x"}',
    '{"pulse":1,"kind":"video","value":"file.mp4"}','{"pulse":1,"kind":"call","value":1234567}',
    '{"gala":1,"kind":"x","value":"x","url":"https://example.org"}',
    'Переведи 5 долларов','Открой приложение банка','Оплати 100','Пост в X: секретная фраза',
    'Заметка: пароль 111111','Заметка: пин-код','Заметка: код из смс','javascript:alert(1)',
    'Пост в Х: 1234 5678 9012 3456','Заметка: pa\u200bssword',
    'Заметка: \ud800','Пост в X: \u202eТест',null,42,{},['note']]) assert.throws(()=> interpret(data), String(data))
})
test('no USSD, service codes, extensions, multiple recipients or message body', () => {
  for (const kind of ['call','sms']) for (const value of ['112','*123#','+111111111;123',
    '1000000,123','11111111#','1234567890123456','123456789\u202e','1234567?body=hi',
    '1234567&body=hi','١٢٣٤٥٦٧','1234567,1234567','12+34567']) assert.throws(()=>href({kind,value}))
  for (const value of ['a@example.org?subject=Hi', 'x@y.com\r\nbcc:a@b.com','x@y.com&body=hi',
    'a@example.org;c@d.com', 'user@localhost','a@127.0.0.1','a..b@example.org','a@-evil.example.org']) {
    assert.throws(()=>href({kind:'email',value}))
  }
})
test('only public HTTPS web syntax and escaped text form fields', () => {
  for (const value of ['http://example.org','https://user@example.com','https://example.org/?token=1',
    'https://localhost','https://127.0.0.1','https://0x7f000001','https://example.com:443',
    'https://example.com/#action','https://example.com/%00','intent://example.org',
    'https://example.com/%5C','https://xn--as.com','https://example.com/../private',
    'https://example.org/%62ank','https://example.org/%2562ank','https://bank.example.org',
    'https://example.org/%2F','https://example.org/%%','https://example.org/%0A']) {
    assert.throws(()=>validate('web',value),value)
    assert.throws(()=>validate('form',JSON.stringify({site:value,fields:{Name:'Test'}})),value)
  }
  for (const fields of [{},{Имя:{html:'name'}},{Имя:''},{'Номер карты':'1234'},{'Код':'1234'},
      {constructor:'No'},{Город:'a'.repeat(301)}]) {
    assert.throws(()=>validate('form',JSON.stringify({site:'https://example.org/',fields})))
  }
})
test('strict types, media and text limits', () => {
  for (const kind of ['audio','photo','video','camera']) {
    for (const value of [' ',null,{},'x','https://example.org','data:abc','file:///abc']) {
      assert.throws(()=>validate(kind,value))
    }
  }
  for (const kind of ['maps','email','call','x','form','web','note','sms']) assert.throws(()=>validate(kind,''))
  for (const [kind,max] of [['x',280],['note',2000],['youtube',200],['maps',200],['apple',200],['music',200]]) {
    validate(kind,'🌍'.repeat(max))
    assert.throws(()=>validate(kind,'x'.repeat(max+1)))
  }
  for (const kind of ['toString',['x'],'approve',null]) assert.throws(()=>validate(kind,'test'))
  assert.throws(()=>validate('contact','1234567'))
  assert.throws(()=>validate('contact','a'.repeat(61)))
})
test('UUID v7 identifiers are unique', () => {
  const ids = new Set(Array.from({length:300}, uuid7))
  assert.equal(ids.size,300)
  for(const id of ids) assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
})
