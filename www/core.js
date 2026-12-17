// Pure, shared proposal parser for the phone and worker. Nothing here opens a URL,
// requests permissions, authenticates the user, or assigns an approval state.
import {parseAlarm,validateAlarm} from './alarm.js'
export const labels = Object.freeze({
  x: 'Пост в X', call: 'Звонок', contact: 'Контакт', note: 'Заметка',
  web: 'Сайт', form: 'Заявление', youtube: 'YouTube', music: 'YouTube Music',
  apple: 'Apple Music', maps: 'Карты', sms: 'СМС', email: 'Письмо',
  photo: 'Фото', video: 'Видео', audio: 'Аудио', camera: 'Камера',
  podcast: 'Подкасты', wiki: 'Википедия', translate: 'На английский',
  weather: 'Погода', telegram: 'Telegram', alarm:'Будильник'
})

function fail(message) { throw new Error(message) }
const sensitive = /перев(?:ести|еди|од)\s+(?:деньг|средств|на карт|\d)|оплати(?:ть)?(?:\s|$)|отправь деньги|банк|bank|сбер|тинькофф|плат[её]ж|номер карты|реквизит|paypal|venmo|revolut|cash\.app|pay\.google|pay\.apple|stripe\.com|transfer|send money|payment|парол[ьяюе]|секретн\p{L}*\s+фраз|пин[ -]?код|код (?:из смс|доступа|подтверждения)|api[ _-]?key|passphrase|password|\b(?:pin|otp|cvv|iban|cvc|secret|token)\b|(?:\d[ -]?){16}/iu
export function guard(text) {
  if (typeof text !== 'string' || text.length > 12000 ||
      /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text)) {
    fail('Проверьте текст команды.')
  }
  if (sensitive.test(text.normalize('NFKC').replace(/\p{Cf}/gu, ''))) {
    fail('Платежи, банковские операции и секреты недоступны.')
  }
}

function domain(host) {
  return host.length <= 253 && /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(host)
    && !/(?:^|\.)(?:local|internal|localhost|home|lan|onion|test|invalid)$|(?:^|\.)xn--/i.test(host)
}

function site(value) {
  const match = /^https:\/\/([a-z0-9.-]+)(\/[^\\?#\s]*)?$/i.exec(value)
  if (value.length > 512 || !match || !domain(match[1])) {
    fail('Укажите публичный адрес https:// без параметров, порта и фрагмента.')
  }
  let url, path
  try {
    url = new URL(value)
    path = decodeURIComponent(match[2] || '/')
  } catch { fail('Проверьте адрес страницы.') }
  if (url.hostname !== match[1].toLowerCase() || url.href.length > 512 ||
      /%2f|%5c|%25|%3f|%23/i.test(value) || /[\p{Cc}\p{Cf}]/u.test(path) ||
      path.split('/').some(part => part === '.' || part === '..')) {
    fail('Проверьте адрес страницы.')
  }
  if (/(^|\.)(t\.me|telegram\.me)$/i.test(url.hostname)) fail('Выберите действие Telegram и укажите публичное имя.')
  guard(path)
  return url.href
}

// Reject unknown properties and ambiguous repeated keys, including escaped ones.
function parse(text) {
  let obj
  try { obj = JSON.parse(text) } catch { fail('Скопируйте JSON целиком.') }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('Ожидается объект JSON.')
  const count = (text.match(/"(?:[^"\\]|\\.)*"\s*:/gu) || []).length
  const known = Object.keys(obj).length + (obj.fields && typeof obj.fields === 'object'
    ? Object.keys(obj.fields).length : 0)
  if (count !== known) fail('Проверьте поля и повторы в JSON.')
  return obj
}
function exact(obj, ...keys) {
  return Object.keys(obj).length === keys.length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(obj, key))
}
function form(value) {
  const obj = parse(value)
  if (!exact(obj, 'fields', 'site') || !obj.fields ||
      typeof obj.fields !== 'object' || Array.isArray(obj.fields)) {
    fail('Нужны адрес и текстовые поля формы.')
  }
  const entries = Object.entries(obj.fields)
  if (!entries.length || entries.length > 10) fail('Укажите от 1 до 10 полей.')
  for (const [key, text] of entries) {
    guard(key)
    guard(text)
    if (!/^[\p{L}][\p{L} .'-]{0,59}$/u.test(key) || !text.trim() || text.length > 300 ||
        /карт|сч[её]т|паспорт|сумма|ключ|код|account|card|token|payment|secret|constructor|prototype/i.test(key)) {
      fail('Проверьте названия полей и значения до 300 знаков.')
    }
  }
  return JSON.stringify({site: validate('web', obj.site).value, fields: obj.fields})
}

export function validate(kind, input) {
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(labels, kind)) {
    fail('Такое действие недоступно.')
  }
  guard(input)
  let value = input.trim()
  switch (kind) {
    case 'alarm': value = validateAlarm(value); break
    case 'photo': case 'video': case 'audio': case 'camera':
      if (input !== '') fail('Выберите файл или откройте камеру на телефоне.')
      break
    case 'call': case 'sms':
      value = value.replace(/[ \u00a0\u202f\u2010\u2011\-()]/g, '')
      if (!/^\+?[0-9]{7,15}$/.test(value)) fail('Нужен номер из 7–15 цифр. Можно с + в начале.')
      break
    case 'contact':
      if (value && !/^[\p{L}][\p{L} ’'.-]{0,59}$/u.test(value)) fail('Укажите имя контакта.')
      break
    case 'email': {
      const match = /^([a-z\d._+-]{1,64})@([a-z\d.-]+)$/i.exec(value)
      if (!match || value.length > 254 || !domain(match[2]) || /(^\.|\.\.|\.$)/.test(match[1])) {
        fail('Укажите только адрес электронной почты.')
      }
      break
    }
    case 'web': value = site(value); break
    case 'form': value = form(value); break
    case 'telegram':
      value = value.replace(/^@/, '')
      if (!/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/i.test(value) ||
          /^(?:share|login|confirmphone|joinchat|addstickers|addemoji|addtheme|addlist|proxy|socks|setlanguage|settings|invoice|wallet|boost|giftcode|contact|auth|resolve|iv|privatepost|passport|msg_url|webapp|business|premium|stars)$/i.test(value)) {
        fail('Укажите только публичное имя Telegram, например @example.')
      }
      break
    case 'youtube': case 'music': case 'apple': case 'maps': case 'podcast':
    case 'weather': case 'translate': case 'wiki':
      if ((kind === 'maps' || kind === 'weather') && !value) fail('Укажите место для поиска.')
      if ((kind === 'translate' || kind === 'wiki') && !value) fail('Добавьте текст для поиска или перевода.')
      if (kind === 'maps' && /^маршрут(?: до)?$/iu.test(value)) fail('Укажите пункт назначения.')
      if (/[\n\t]/.test(value) || [...value].length > 200) fail('Введите запрос до 200 знаков.')
      break
    case 'x': case 'note':
      if (!value) fail('Добавьте текст.')
      if ([...value].length > (kind === 'x' ? 280 : 2000)) {
        fail(kind === 'x' ? 'Сократите пост до 280 символов.' : 'Сократите заметку до 2000 символов.')
      }
  }
  return {kind, value}
}

// Match platform names before generic web requests. Both “найди на YouTube
// джаз” and “найди джаз на YouTube” select the same fixed search destination.
const platforms = [
  ['music', '(?:you\\s*tube|ю\\s*т[ую]б)\\s*(?:music|м[ьъ]?[юу]зик|музык[ау])'],
  ['apple', '(?:apple|[эеа]пп?л)\\s*(?:music|м[ьъ]?[юу]зик|музык[ау])'],
  ['youtube', '(?:you\\s*tube|ю\\s*т[ую]б)(?:е)?'],
  ['podcast', '(?:(?:apple|[эеа]пп?л)\\s*)?(?:podcasts?|подкаст(?:ы|ах|е)?)'],
  ['wiki', '(?:wiki(?:pedia)?|вики(?:педи[ияю])?)'],
  ['maps', '(?:(?:apple|[эеа]пп?л)\\s*)?(?:maps|карт(?:ы|ах|е|у))']
].map(([kind, alias]) => [
  kind,
  new RegExp('^' + alias + '(?:[\\s,:—-]+(.+))?$', 'iu'),
  new RegExp('^(.+?)\\s+(?:в|на|on)\\s+' + alias + '$', 'iu')
])
const media = [
  ['camera', /^(?:камера|камеру|сделай (?:снимок|фото|фотографию)|сними видео|сфотографируй|camera)$/iu],
  ['photo', /^(?:(?:все|мои|последние|моё|мое) )*(?:фото|фотки|фотографи[июя]|галере[яю]|снимок|снимки|картинк[иу]|изображени[ея]|photos?|images?)(?: (?:из галереи|на телефоне|из фото))?$/iu],
  ['video', /^(?:(?:все|мои|последние|моё|мое) )*(?:видео|видеофайлы?|(?:видео)?ролик[и]?|videos?)(?: (?:из галереи|на телефоне|из фото))?$/iu],
  ['audio', /^(?:аудио(?:файл)?|звук|аудиозапись|диктофон|audio)(?: из файлов)?$/iu]
]

function addressed(text) {
  for (let n = 0; n < 4; n++) {
    text = text.replace(/^(?:искра|точка|гала|галя|galya|gala|пожалуйста|(?:(?:через|в|подключись к|с помощью) (?:приложени[еюя] )?)?[«"]?(?:пульс[уеа]?|pulse)[»"]?)[\s,:;.!?—–-]+(?:и\s+)?/iu, '')
  }
  return text
}
// Opening an editor by name is local navigation only. No incomplete tasks
// or voice approvals are admitted to the MCP queue.
const screens = {
  home:['домой','назад','главная','главную','на главную','отмена'],
  help:['помощь','примеры','команды','голосовые команды'],
  clock:['журнал','историю','история'], inbox:['входящие','задачи из чата','очередь','из chatgpt'],
  shield:['настройки','доступ','защиту'],
  companion:['искра','искру','точка','давай поговорим','поговорим','хочу поговорить','голосовой чат','собеседника'],
  email:['почту','почта','письмо','электронную почту'], sms:['смс','сообщение','сообщения','sms'],
  call:['звонок','позвони','телефон','номер'], contact:['контакты','контакт','записную книгу'],
  form:['заявление','анкету','форму','заполни заявление'], web:['сайт','браузер','ссылку'],
  x:['пост','пост в x','пост в х','пост в икс','редактор x','твит'], note:['заметку','заметка','заметки'],
  weather:['погоду','погода','прогноз погоды'], telegram:['телеграм','телеграмм','telegram'],
  translate:['переводчик','перевод','переведи','на английский'], wiki:['википедию','википедия','wikipedia'],
  maps:['карты','карту','маршрут','маршруты'], alarm:['будильник','время сна'],
  photo:['фото','фотографии'], video:['видео'], audio:['аудио'], camera:['камеру','камера'],
  youtube:['youtube','ютуб'], music:['youtube music','ютуб мьюзик','музыку'], apple:['apple music','эпл мьюзик'],
  podcast:['подкасты']
}
export function screenFor(text) {
  if (/^(?:сделай (?:мне )?(?:фото|снимок|фотографию)|запиши видео)[.!?]*$/iu.test(addressed(text.trim()))) return 'camera'
  const phrase = addressed(text.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g,' '))
    .replace(/^(?:открой|открыть|покажи|включи|запусти|создай|сделай|перейди|напиши) (?:мне )?(?:в |на )?/, '')
    .replace(/,? пожалуйста$/, '')
  return Object.keys(screens).find(key=>screens[key].includes(phrase)) || ''
}
export function interpret(input) {
  if (typeof input !== 'string' || input.length > 12000) fail('Введите короткую задачу.')
  const text = input.trim().replace(/\r\n/g, '\n').replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1').trim()
  guard(text)
  if (text.startsWith('{')) {
    const obj = parse(text)
    if (exact(obj, 'fields', 'site')) return validate('form', text)
    if (!(exact(obj, 'gala', 'kind', 'value') && obj.gala === 1 ||
          exact(obj, 'pulse', 'kind', 'value') && obj.pulse === 1)) {
      fail('Ожидается задача версии 1 без дополнительных команд.')
    }
    return validate(obj.kind, obj.value)
  }
  let command = addressed(text)
  const alarm = parseAlarm(command)
  if (alarm) return alarm
  if (/^запиши видео[.!?]*$/iu.test(command)) return validate('camera', '')
  const translation = /^(?:переведи(?: на английский(?: язык)?)?|перевод на английский|translate)[\s,:—-]+(.+)$/iu.exec(command)
  if (translation) {
    const phrase = translation[1].replace(/\s+на английский(?: язык)?[.!?]*$/iu, '')
    if (/^(?:на английский(?: язык)?|(?:деньги|рубли|средства|сумму|на сч[её]т|с карты)(?:\s+.*)?)$/iu.test(phrase)) fail('Укажите текст для перевода.')
    return validate('translate', phrase)
  }
  // Punctuation in a post or note is user content.
  const post = /^(?:(?:сделай|напиши|подготовь|создай|опубликуй) )?(?:пост(?: (?:в|для) (?:x|х|икс|твиттер(?:е)?))?|твит|tweet|x|х)(?=[\s,:]|$)/iu.exec(command)
  const note = /^(?:(?:сделай|напиши|создай|добавь) заметку|заметка|запиши(?: заметку)?|запомни|note)(?=[\s,:]|$)/iu.exec(command)
  if (post || note) {
    return validate(post ? 'x' : 'note', command.slice((post || note)[0].length).replace(/^[\s,:]+/, ''))
  }
  command = command.replace(/,\s*пожалуйста,\s*/iu, ' ').replace(/\s+/g, ' ')
    .replace(/(?:,\s*)?пожалуйста[.!?]*$/iu, '').replace(/[.!?]+$/, '').trim()
  const call = /^(?:позвони(?:ть)?|набери|call)[\s,:]+(?:(?:по номеру|на номер|номер) )?(.+)$/iu.exec(command)
  if (call) {
    const target = call[1].replace(/ из (?:контактов|записной книги)$/iu, '')
    return validate(/^\p{L}/u.test(target) ? 'contact' : 'call', target)
  }
  if (/^\+?[\d ()-]+$/.test(command)) return validate('call', command)

  const action = command.replace(/^(?:открой|открыть|запусти|включи|поставь|проиграй|воспроизведи|сыграй|найди|покажи|поищи|выбери|зайди|перейди|добавь|загрузи|отправь|напиши|создай|open|show|play)[\s,:—-]+(?:мне )?/iu, '')
  const target = action.replace(/^(?:в|на|приложение)\s+/iu, '').replace(/^[«"](.+)[»"]$/u, '$1')
  for (const [kind, pattern] of media) {
    if (pattern.test(target)) return validate(kind, '')
  }
  const contact = /^(?:контакт(?:ы)?|записн(?:ая|ую) книг[ау]|contact)(?:[\s,:]+(.+))?$/iu.exec(target)
  if (contact) return validate('contact', contact[1] || '')
  const sms = /^(?:смс|sms|сообщение)[\s,:]+(?:(?:на номер|на) )?(.+)$/iu.exec(target)
  if (sms) return validate('sms', sms[1])
  const mail = /^(?:письмо|почта|email|e-mail)[\s,:]+(?:(?:на адрес|на) )?(.+)$/iu.exec(target)
  if (mail) return validate('email', mail[1])
  const telegram = /^(?:(?:профиль|канал) (?:в )?)?(?:телеграмм?[ае]?|telegram)[\s,:]+(?:(?:профиль|канал) )?(\S+)$/iu.exec(target)
    || /^(?:(?:профиль|канал) )?(@\S+) в (?:телеграмм?е?|telegram)$/iu.exec(target)
  if (telegram) return validate('telegram', telegram[1])
  const weather = /^(?:какая |какую |прогноз )?(?:погод[ауы]|weather)[\s,:]+(?:(?:в|во|для) )?(.+)$/iu.exec(target)
  if (weather) return validate('weather', weather[1])
  const route = /^(?:(?:построй|проложи|составь|построить|проложить) )?(?:(?:мне )?маршрут(?: (?:до|к|в|на))?|как (?:доехать|добраться|дойти) до)[\s,:]+(.+)$/iu.exec(target)
  if (route) return validate('maps', 'маршрут до ' + route[1])
  for (const [kind, first, last] of platforms) {
    const search = first.exec(target) || last.exec(target)
    if (search) {
      let phrase = (search[1] || '').replace(/^(?:и )?(?:найди|включи|покажи)\s+/iu, '')
      if (['music', 'apple', 'youtube'].includes(kind)) {
        phrase = phrase.replace(/^(?:музыку|music|видео|трек|песню)(?:\s+|$)/iu, '')
      }
      return validate(kind, phrase)
    }
  }
  if (/^музык[ау]$/iu.test(target)) return validate('music', '')
  if (/^https:\/\//i.test(text)) return validate('web', text)
  if (/^(?:открой|открыть|зайди|перейди|сайт|open)[\s,:]+/iu.test(command)) {
    const address = target.replace(/^сайт[\s,:]+/iu, '')
    return validate('web', address.includes(':') ? address : 'https://' + address)
  }
  fail('Попробуйте «Открой YouTube Music», «Позвони маме» или «Заметка: купить краски».')
}

export function href(task) {
  const {kind, value} = validate(task?.kind, task?.value)
  const encoded = encodeURIComponent(value)
  switch (kind) {
    case 'x': return 'https://x.com/intent/post?text=' + encoded
    case 'call': return 'tel:' + value
    case 'sms': return 'sms:' + value
    case 'email': return 'mailto:' + value
    case 'web': return value
    case 'form': return JSON.parse(value).site
    case 'youtube': return 'https://www.youtube.com/' + (value ? 'results?search_query=' + encoded : '')
    case 'music': return 'https://music.youtube.com/' + (value ? 'search?q=' + encoded : '')
    case 'apple': return 'https://music.apple.com/' + (value ? 'search?term=' + encoded : '')
    case 'maps': {
      const route = /^маршрут до (.+)$/iu.exec(value)
      return 'https://maps.apple.com/?' + (route ? 'daddr=' + encodeURIComponent(route[1]) : 'q=' + encoded)
    }
    case 'podcast': return 'https://podcasts.apple.com/' + (value ? 'search?term=' + encoded : '')
    case 'wiki': return 'https://ru.wikipedia.org/w/index.php?search=' + encoded
    case 'translate': return 'https://translate.google.com/?sl=auto&tl=en&text=' + encoded + '&op=translate'
    case 'weather': return 'https://www.google.com/search?q=' + encodeURIComponent('погода ' + value)
    case 'telegram': return 'https://t.me/' + value
    default: return null
  }
}

export function uuid7() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let t = Date.now()
  for (let i = 5; i >= 0; i--) {
    bytes[i] = t % 256
    t = Math.floor(t / 256)
  }
  bytes[6] = 0x70 | (bytes[6] & 15)
  bytes[8] = 0x80 | (bytes[8] & 63)
  return Array.from(bytes, (v, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') +
    v.toString(16).padStart(2, '0')).join('')
}
