// Pure, shared proposal parser for the phone and worker. Nothing here opens a URL,
// requests permissions, authenticates the user, or assigns an approval state.
import {parseAlarm,validateAlarm} from './alarm.js'
import {assistantName,stripName,t} from './locale.js'
export const labels = Object.freeze({
  x: t('Пост в X', 'X post'), call: t('Звонок', 'Call'), contact: t('Контакт', 'Contact'),
  note: t('Заметка', 'Note'), web: t('Сайт', 'Website'), form: t('Заявление', 'Form'),
  youtube: 'YouTube', music: 'YouTube Music', apple: 'Apple Music', maps: t('Карты', 'Maps'),
  sms: t('СМС', 'SMS'), email: t('Письмо', 'Email'), photo: t('Фото', 'Photos'),
  video: t('Видео', 'Video'), audio: t('Аудио', 'Audio'), camera: t('Камера', 'Camera'),
  podcast: t('Подкасты', 'Podcasts'), wiki: t('Википедия', 'Wikipedia'),
  translate: t('На английский', 'Translate to English'), weather: t('Погода', 'Weather'),
  telegram: 'Telegram', alarm: t('Будильник', 'Alarm')
})

function fail(ru, en) { throw new Error(t(ru, en)) }
const sensitive = /перев(?:ести|еди|од)\s+(?:деньг|средств|на карт|\d)|оплати(?:ть)?(?:\s|$)|отправь деньги|банк|bank|сбер|тинькофф|плат[её]ж|номер карты|реквизит|paypal|venmo|revolut|cash\.app|pay\.google|pay\.apple|stripe\.com|transfer|send money|payment|парол[ьяюе]|секретн\p{L}*\s+фраз|пин[ -]?код|код (?:из смс|доступа|подтверждения)|api[ _-]?key|passphrase|password|\b(?:pin|otp|cvv|iban|cvc|secret|token)\b|(?:\d[ -]?){16}/iu
const protectedEN = /\b(?:passcode|pass phrase|seed phrase|private key|security code|one[ -]time (?:code|password)|verification code|access code|recovery code|social security number|ssn|passport number|card number|debit card|credit card|wire money|send cash|pay bills?)\b|\b(?:pay|send) (?:[$€£]|\d+ (?:dollars?|euros?|pounds?)\b)/iu
const protectedRU = /код (?:безопасности|входа|проверки|восстановления)|одноразов\p{L}* код|секретн\p{L}* (?:код|ключ)|номер паспорта|паспортн\p{L}* данн|перев[ео]\p{L}+ (?:на сч[её]т|с карт|сумму)/iu
export function guard(text) {
  if (typeof text !== 'string' || text.length > 12000 ||
      /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text)) {
    fail('Проверьте текст команды.', 'Check the command text.')
  }
  const plain = text.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/g,' ')
  if (sensitive.test(plain) || protectedEN.test(plain) || protectedRU.test(plain)) {
    fail('Платежи, банковские операции и секреты недоступны.', 'Payments, banking and private credentials are unavailable.')
  }
}

function domain(host) {
  return host.length <= 253 && /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(host)
    && !/(?:^|\.)(?:local|internal|localhost|home|lan|onion|test|invalid)$|(?:^|\.)xn--/i.test(host)
}

function site(value) {
  const match = /^https:\/\/([a-z0-9.-]+)(\/[^\\?#\s]*)?$/i.exec(value)
  if (value.length > 512 || !match || !domain(match[1])) {
    fail('Укажите публичный адрес https:// без параметров, порта и фрагмента.', 'Enter a public HTTPS address without parameters, a port or a fragment.')
  }
  let url, path
  try {
    url = new URL(value)
    path = decodeURIComponent(match[2] || '/')
  } catch { fail('Проверьте адрес страницы.', 'Check the web address.') }
  if (url.hostname !== match[1].toLowerCase() || url.href.length > 512 ||
      /%2f|%5c|%25|%3f|%23/i.test(value) || /[\p{Cc}\p{Cf}]/u.test(path) ||
      path.split('/').some(part => part === '.' || part === '..')) {
    fail('Проверьте адрес страницы.', 'Check the web address.')
  }
  if (/(^|\.)(t\.me|telegram\.me)$/i.test(url.hostname)) fail('Выберите действие Telegram и укажите публичное имя.', 'Use Telegram and enter a public username.')
  guard(path)
  return url.href
}

// Convenience check for showing the reader button. Android independently
// validates the destination, each redirect and the response before rendering.
export function readerAllowed(value) {
  try {
    const url = new URL(validate('web', value).value)
    const path = decodeURIComponent(url.pathname)
    if (!/^\/[\p{L}\p{N}.,_~()-]+(?:\/[\p{L}\p{N}.,_~()-]+)*\/?$/u.test(path) ||
        /(?:^|\/)(?:login|signin|sign-in|oauth|pay|wallet|account|checkout|download|auth|register)(?:\/|$)/i.test(path)) return false
    switch (url.hostname) {
      case 'ru.wikipedia.org': case 'en.wikipedia.org': return /^\/wiki\/[^/]+$/u.test(path)
      case 'developer.android.com': return /^\/(?:guide|develop|reference|training|topic|studio|design|about)\/.+/u.test(path)
      case 'support.apple.com': return /^\/(?:guide|en-us|ru-ru)\/.+/u.test(path)
      default: return false
    }
  } catch { return false }
}

// Reject unknown properties and ambiguous repeated keys, including escaped ones.
function parse(text) {
  let obj
  try { obj = JSON.parse(text) } catch { fail('Скопируйте JSON целиком.', 'Copy the full JSON object.') }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('Ожидается объект JSON.', 'Enter a JSON object.')
  const count = (text.match(/"(?:[^"\\]|\\.)*"\s*:/gu) || []).length
  const known = Object.keys(obj).length + (obj.fields && typeof obj.fields === 'object'
    ? Object.keys(obj.fields).length : 0)
  if (count !== known) fail('Проверьте поля и повторы в JSON.', 'Check the JSON for invalid or duplicate fields.')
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
    fail('Нужны адрес и текстовые поля формы.', 'Enter the website address and text fields for the form.')
  }
  const entries = Object.entries(obj.fields)
  if (!entries.length || entries.length > 10) fail('Укажите от 1 до 10 полей.', 'Provide 1 to 10 fields.')
  for (const [key, text] of entries) {
    guard(key)
    guard(text)
    if (!/^[\p{L}][\p{L} .'-]{0,59}$/u.test(key) || !text.trim() || text.length > 300 ||
        /карт|сч[её]т|паспорт|сумма|ключ|код|account|card|token|payment|secret|passport|constructor|prototype/i.test(key)) {
      fail('Проверьте названия полей и значения до 300 знаков.', 'Check the field names and limit each value to 300 characters.')
    }
  }
  return JSON.stringify({site: validate('web', obj.site).value, fields: obj.fields})
}

export function validate(kind, input) {
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(labels, kind)) {
    fail('Такое действие недоступно.', 'This action is unavailable.')
  }
  guard(input)
  let value = input.trim()
  switch (kind) {
    case 'alarm': value = validateAlarm(value); break
    case 'photo': case 'video': case 'audio': case 'camera':
      if (input !== '') fail('Выберите файл или откройте камеру на телефоне.', 'Choose a file or open the camera on your phone.')
      break
    case 'call': case 'sms':
      value = value.replace(/[ \u00a0\u202f\u2010\u2011\-()]/g, '')
      if (!/^\+?[0-9]{7,15}$/.test(value)) fail('Нужен номер из 7–15 цифр. Можно с + в начале.', 'Enter 7–15 digits, optionally starting with +.')
      break
    case 'contact':
      if (value && !/^[\p{L}][\p{L} ’'.-]{0,59}$/u.test(value)) fail('Укажите имя контакта.', 'Enter a contact name.')
      break
    case 'email': {
      const match = /^([a-z\d._+-]{1,64})@([a-z\d.-]+)$/i.exec(value)
      if (!match || value.length > 254 || !domain(match[2]) || /(^\.|\.\.|\.$)/.test(match[1])) {
        fail('Укажите только адрес электронной почты.', 'Enter only an email address.')
      }
      break
    }
    case 'web': value = site(value); break
    case 'form': value = form(value); break
    case 'telegram':
      value = value.replace(/^@/, '')
      if (!/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/i.test(value) ||
          /^(?:share|login|confirmphone|joinchat|addstickers|addemoji|addtheme|addlist|proxy|socks|setlanguage|settings|invoice|wallet|boost|giftcode|contact|auth|resolve|iv|privatepost|passport|msg_url|webapp|business|premium|stars)$/i.test(value)) {
        fail('Укажите только публичное имя Telegram, например @example.', 'Enter only a public Telegram username such as @example.')
      }
      break
    case 'youtube': case 'music': case 'apple': case 'maps': case 'podcast':
    case 'weather': case 'translate': case 'wiki':
      if ((kind === 'maps' || kind === 'weather') && !value) fail('Укажите место для поиска.', 'Enter a place.')
      if ((kind === 'translate' || kind === 'wiki') && !value) fail('Добавьте текст для поиска или перевода.', 'Enter text to search or translate.')
      if (kind === 'maps' && /^(?:маршрут(?: до)?|(?:route|directions)(?: to)?)$/iu.test(value)) fail('Укажите пункт назначения.', 'Enter a destination.')
      if (/[\n\t]/.test(value) || [...value].length > 200) fail('Введите запрос до 200 знаков.', 'Keep your search or translation within 200 characters.')
      break
    case 'x': case 'note':
      if (!value) fail('Добавьте текст.', 'Add some text.')
      if ([...value].length > (kind === 'x' ? 280 : 2000)) {
        if (kind === 'x') fail('Сократите пост до 280 символов.', 'Keep the post within 280 characters.')
        fail('Сократите заметку до 2000 символов.', 'Keep the note within 2000 characters.')
      }
  }
  return {kind, value}
}

// A provider can precede the query or follow it. Destinations stay fixed in href.
const platforms = [
  ['music', '(?:you\\s*tube|yt|ю\\s*т[ую]б)\\s*(?:music|м[ьъ]?[юу]зик|музык[ау])'],
  ['apple', '(?:apple|[эеа]пп?л)\\s*(?:music|м[ьъ]?[юу]зик|музык[ау])'],
  ['youtube', '(?:you\\s*tube|ю\\s*т[ую]б)(?:е)?'],
  ['podcast', '(?:(?:apple|[эеа]пп?л)\\s*)?(?:podcasts?|подкаст(?:ы|ах|е)?)'],
  ['wiki', '(?:wiki(?:pedia)?|вики(?:педи[ияю])?)'],
  ['maps', '(?:(?:apple|[эеа]пп?л)\\s*)?(?:maps?|карт(?:ы|ах|е|у))']
].map(([kind, alias]) => [
  kind,
  new RegExp('^' + alias + '(?:[\\s,:—-]+(.+))?$', 'iu'),
  new RegExp('^(.+?)\\s+(?:в|на|on|in|using|with)\\s+' + alias + '$', 'iu')
])
const capture = /^(?:сделай (?:мне )?(?:снимок|фото|фотографию)|(?:сними|запиши) видео|сфотографируй(?: меня)?|(?:take|snap|capture) (?:a |an )?(?:photo|picture|selfie|snapshot)|(?:shoot|record|take) (?:a )?video)$/iu
const media = [
  ['camera', /^(?:камера|камеру|camera|camera app)$/iu],
  ['photo', /^(?:(?:все|мои|последние|моё|мое|all|my|recent|latest) )*(?:фото|фотки|фотографи[июя]|галере[яю]|снимок|снимки|картинк[иу]|изображени[ея]|photos?|images?|pictures?|gallery|photo library|camera roll)(?: (?:из галереи|на телефоне|из фото|from (?:my )?(?:photos|gallery)|on my phone))?$/iu],
  ['video', /^(?:(?:все|мои|последние|моё|мое|all|my|recent|latest) )*(?:видео|видеофайлы?|(?:видео)?ролик[и]?|videos?|video files?|clips?)(?: (?:из галереи|на телефоне|из фото|from (?:my )?(?:photos|gallery)|on my phone))?$/iu],
  ['audio', /^(?:аудио(?:файл)?|звук|аудиозапись|диктофон|(?:my )?(?:audio(?: files?)?|recordings?|voice memos?))(?: из файлов| from files)?$/iu]
]

// Strip an address only at the beginning. Keep the original spelling, punctuation
// and letter case inside a draft, a place name or an email address.
function addressed(text) {
  for (let n = 0; n < 6; n++) {
    const before = text
    text = text.replace(/^(?:hey|hi|hello|ok(?:ay)?|эй|привет|слушай|пожалуйста|please|(?:could|can|would|will) you(?: please)?|i (?:want to|would like to)|(?:можешь|можно|давай|хочу)(?: мне)?)[\s,:;.!?—–-]+/iu, '')
    text = stripName(text).trim()
    text = text.replace(/^(?:искра|точка|гала|галя|galya|gala|iskra|spark|dot|(?:(?:через|в|подключись к|с помощью) (?:приложени[еюя] )?|(?:through|via|using|in|connect to) (?:the )?)?[«"]?(?:пульс[уеа]?|pulse)[»"]?(?: app)?)[\s,:;.!?—–-]+(?:(?:и|and)\s+)?/iu, '')
    if (text === before) break
  }
  return text.replace(/^([^\s,]+),\s*(?:пожалуйста|please),\s*/iu, '$1 ')
}
function simpleCommand(text) {
  return text.replace(/\s+/g,' ').replace(/(?:,\s*| )(?:пожалуйста|please)[.!?]*$/iu, '')
    .replace(/[.!?]+$/, '').trim()
}

// A screen name only navigates locally. Remote requests still need a validated
// task. No approval or permission control is in the voice vocabulary.
const screens = {
  home:['домой','назад','главная','главную','на главную','отмена','home','home screen','back','go back','go home','cancel','main menu','start screen'],
  help:['помощь','примеры','команды','голосовые команды','help','help me','examples','commands','voice commands','what can you do'],
  clock:['журнал','историю','история','историю действий','history','journal','activity','activity log','task history','log'],
  inbox:['входящие','задачи из чата','очередь','из chatgpt','inbox','queue','chatgpt','from chatgpt','tasks from chatgpt','chatgpt inbox','requests'],
  shield:['настройки','доступ','защиту','безопасность','settings','security','access','privacy','permissions','access settings'],
  companion:['искра','искру','точка','давай поговорим','поговорим','хочу поговорить','голосовой чат','собеседника','iskra','spark','dot','assistant','companion','chat','voice chat','talk','talk to me',"let's talk",'let’s talk','talk to you','start a conversation'],
  email:['почту','почта','письмо','электронную почту','email','e-mail','mail','compose an email'],
  sms:['смс','сообщение','сообщения','sms','text','message','messages','text message'],
  call:['звонок','позвони','телефон','номер','call','phone','dialer','dial','phone call'],
  contact:['контакты','контакт','записную книгу','contact','contacts','address book','phone book'],
  form:['заявление','анкету','форму','форма','заполни заявление','заполни форму','заполни анкету','form','forms','application form','fill a form','fill out a form','fill in a form'],
  web:['сайт','браузер','ссылку','website','browser','web','link','web page','site'],
  x:['пост','пост в x','пост в х','пост в икс','редактор x','твит','x','x post','post','tweet','post on x','post to x','twitter','x editor'],
  note:['заметку','заметка','заметки','note','notes','take a note','new note'],
  weather:['погоду','погода','прогноз погоды','weather','forecast','weather forecast'],
  telegram:['телеграм','телеграмм','telegram'],
  translate:['переводчик','перевод','переведи','на английский','translate','translator','translation','translate to english','google translate'],
  wiki:['википедию','википедия','wikipedia','wiki'],
  maps:['карты','карту','маршрут','маршруты','maps','map','apple maps','directions','route'],
  alarm:['будильник','время сна','alarm','alarms','alarm clock','set an alarm','set alarm','sleep time'],
  photo:['фото','фотографии','фотография','photos','gallery','pictures'],
  video:['видео','video','videos'], audio:['аудио','audio','audio files'], camera:['камеру','камера','camera'],
  youtube:['youtube','you tube','ютуб'], music:['youtube music','yt music','ютуб мьюзик','музыку','music'],
  apple:['apple music','эпл мьюзик','эппл мьюзик'], podcast:['подкасты','podcasts','apple podcasts']
}

export function screenFor(text) {
  if (typeof text !== 'string' || text.length > 12000) return ''
  const raw = simpleCommand(text.trim()).toLowerCase()
  const name = assistantName().toLowerCase()
  const phrase = simpleCommand(addressed(raw)).replace(/^(?:открой|открыть|покажи|включи|запусти|создай|сделай|перейди|напиши) (?:мне )?(?:в |на )?/u, '')
    .replace(/^(?:open|go to|switch to|take me to|navigate to|show(?: me)?|launch|start|create|write|make|compose|draft) (?:the |my |an? )?/u,'')
  if (capture.test(raw) || capture.test(simpleCommand(addressed(raw)))) return 'camera'
  const screen = Object.keys(screens).find(key=>screens[key].includes(phrase))
  if (screen==='clock' && /^(?:напиши|сделай|создай|write|create|make|compose|draft) /u.test(addressed(raw))) return ''
  if (screen) return screen
  if (name && (raw === name || phrase === name || phrase === 'talk to ' + name)) return 'companion'
  return ''
}

const spokenDigits = new Map([
  ...'zero one two three four five six seven eight nine'.split(' ').map((word,i)=>[word,String(i)]),
  ...'ноль один два три четыре пять шесть семь восемь девять'.split(' ').map((word,i)=>[word,String(i)]),
  ['нуль','0'],['одна','1'],['две','2']
])
function phoneText(value) {
  const spoken = value.replace(/^(?:plus|плюс)\s+/iu, '+ ')
  const parts = spoken.toLowerCase().split(' ')
  // Never guess a number from a name, extension, group or trailing message.
  if (!parts.every(word => spokenDigits.has(word) || /^\+?[\d()-]*$/.test(word))) return value
  return parts.map(word=>spokenDigits.get(word) ?? word).join(' ')
}
function spokenAddress(value) {
  return value.replace(/\s+(?:dot|точка)\s+/giu, '.').replace(/\s+(?:at|собака)\s+/iu, '@')
}

// Content-bearing actions come before command cleanup. A time inside a post
// is still text. A request to send a message must not become an address + body.
function draft(command) {
  const post = /^(?:(?:сделай|напиши|подготовь|создай|опубликуй|составь) (?:мне )?)?(?:пост(?: (?:в|для|на) (?:x|х|икс|твиттер(?:е)?))?|твит|х)(?=[\s,:]|$)/iu
  const postEN = /^(?:(?:write|draft|create|make|prepare|compose|publish) (?:me )?(?:an? )?)?(?:(?:x|twitter) post|post(?: (?:on|to|for) (?:x|twitter))?|tweet|x)(?=[\s,:]|$)/iu
  const memo = /^(?:(?:сделай|напиши|создай|добавь|сохрани) (?:мне )?заметку|заметка|запиши(?: (?:в заметки|заметку))?|запомни)(?=[\s,:]|$)/iu
  const memoEN = /^(?:(?:(?:make|write|create|take|add|save|record) (?:me )?(?:a )?(?:new )?)?note(?: to self)?|remember(?: that)?|write down|jot down)(?=[\s,:]|$)/iu
  for (const [kind, pattern] of [['x', post], ['x', postEN], ['note', memo], ['note', memoEN]]) {
    const match = pattern.exec(command)
    if (match) return validate(kind, command.slice(match[0].length).replace(/^[\s,:]+/, ''))
  }
  const translation = /^(?:переведи(?: на английский(?: язык)?)?|перевод на английский|translate(?: this)?(?: (?:to|into) english)?)[\s,:—-]+(.+)$/iu.exec(command)
  if (translation) {
    const phrase = translation[1].replace(/\s+(?:на английский(?: язык)?|(?:to|into) english)[.!?]*$/iu, '')
    if (/^(?:на английский(?: язык)?|(?:to|into) english|(?:деньги|рубли|средства|сумму|на сч[её]т|с карты)(?:\s+.*)?)$/iu.test(phrase)) {
      fail('Укажите текст для перевода.', 'Enter text to translate.')
    }
    return validate('translate', phrase)
  }
  const formInput = /^(?:заполни (?:заявление|форму|анкету)|форма|заявление|(?:fill (?:in |out )?(?:the |a )?)?form)[\s,:]+(\{[\s\S]+\})$/iu.exec(command)
  if (formInput) return validate('form', formInput[1])
  return null
}

function destination(target) {
  const contact = /^(?:контакт(?:ы)?|записн(?:ая|ую) книг[ау]|(?:my )?(?:contacts?|address book|phone book))(?:[\s,:]+(.+))?$/iu.exec(target)
  if (contact) return validate('contact', contact[1] || '')
  const sms = /^(?:смс|sms|сообщение|text(?: message)?|message)[\s,:]+(?:(?:на номер|на|to(?: the number)?|number) )?(.+)$/iu.exec(target)
  if (sms) return validate('sms', phoneText(sms[1]))
  const mail = /^(?:письмо|почта|e-?mail|mail)[\s,:]+(?:(?:на адрес|на|to) )?(.+)$/iu.exec(target)
  if (mail) return validate('email', spokenAddress(mail[1]))
  const telegram = /^(?:(?:профиль|канал) (?:в )?)?(?:телеграмм?[ае]?|telegram)[\s,:]+(?:(?:профиль|канал|profile|channel|user) )?(\S+)$/iu.exec(target)
    || /^(?:(?:профиль|канал|profile|channel) )?(@\S+) (?:в|on|in) (?:телеграмм?е?|telegram)$/iu.exec(target)
  if (telegram) return validate('telegram', telegram[1])
  const weather = /^(?:какая |какую |прогноз )?(?:погод[ауы])[\s,:]+(?:(?:в|во|для) )?(.+)$/iu.exec(target)
    || /^(?:(?:what(?:['’]s| is)|how(?:['’]s| is)|tell me|check) )?(?:the )?(?:weather(?: forecast)?|forecast)(?: like)?[\s,:]+(?:(?:in|for|at) )?(.+)$/iu.exec(target)
  if (weather) return validate('weather', weather[1])
  const route = /^(?:(?:построй|проложи|составь|построить|проложить) )?(?:(?:мне )?маршрут(?: (?:до|к|в|на))?|как (?:доехать|добраться|дойти) до)[\s,:]+(.+)$/iu.exec(target)
  if (route) return validate('maps', 'маршрут до ' + route[1])
  const routeEN = /^(?:(?:get|give me|plan|build) )?(?:(?:a )?(?:route|directions|driving directions) to|navigate to|take me to|how (?:do|can) i get to)[\s,:]+(.+)$/iu.exec(target)
  if (routeEN) return validate('maps', 'route to ' + routeEN[1])
  return null
}

export function interpret(input) {
  if (typeof input !== 'string' || input.length > 12000) fail('Введите короткую задачу.', 'Enter a short task.')
  const text = input.trim().replace(/\r\n/g, '\n').replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1').trim()
  guard(text)
  if (text.startsWith('{')) {
    const obj = parse(text)
    if (exact(obj, 'fields', 'site')) return validate('form', text)
    if (!(exact(obj, 'gala', 'kind', 'value') && obj.gala === 1 ||
          exact(obj, 'pulse', 'kind', 'value') && obj.pulse === 1)) {
      fail('Ожидается задача версии 1 без дополнительных команд.', 'Use a version 1 task without extra fields.')
    }
    return validate(obj.kind, obj.value)
  }
  const raw = addressed(text)
  if (/^https:\/\//i.test(raw)) return validate('web', raw)
  const command = simpleCommand(raw)
  const article = /^(?:читай|прочитай|открой) (?:мне )?статью(?: в википедии)?[\s,:]+(.+)$/iu.exec(command)
    || /^(?:read|open) (?:me )?(?:(?:the|an?) )?(?:wikipedia )?article(?: (?:about|on))?[\s,:]+(.+)$/iu.exec(command)
  if (article) {
    const title = article[1].replace(/^[«"“](.+)[»"”]$/u, '$1').replace(/ /g, '_')
    const language = /^[а-яё]/iu.test(command) ? 'ru' : 'en'
    const url = 'https://' + language + '.wikipedia.org/wiki/' + encodeURIComponent(title)
    if (!readerAllowed(url)) fail('Назовите статью Википедии.', 'Say the title of a Wikipedia article.')
    return validate('web', url)
  }
  if (capture.test(command)) return validate('camera', '')
  const proposal = draft(raw) || parseAlarm(command)
  if (proposal) return proposal

  const call = /^(?:позвони(?:ть)?|набери|call|dial|ring|phone|make a call to)[\s,:]+(?:(?:по номеру|на номер|номер|the number|number|(?:my )?contact) )?(.+)$/iu.exec(command)
  if (call) {
    const who = phoneText(call[1].replace(/ (?:из (?:контактов|записной книги)|from (?:my )?contacts)$/iu, ''))
    return validate(/^\p{L}/u.test(who) ? 'contact' : 'call', who)
  }
  if (/^\+?[\d ()-]+$/.test(command)) return validate('call', command)

  const action = command.replace(/^(?:открой|открыть|запусти|включи|поставь|проиграй|воспроизведи|сыграй|найди|покажи|поищи|выбери|зайди|перейди|добавь|загрузи|отправь|напиши|создай)[\s,:—-]+(?:мне )?/iu, '')
    .replace(/^(?:open|launch|start|play|show|find|search(?: for)?|look up|pick|choose|select|browse|go to|visit|send|compose|write|draft)[\s,:—-]+(?:me )?(?:an? |the )?/iu, '')
  const target = action.replace(/^(?:в|на|приложение|in|on)\s+/iu, '').replace(/^[«"](.+)[»"]$/u, '$1')
  // The personalized feed is only visible inside YouTube itself.
  if (/^(?:(?:мои )?рекомендации(?: (?:в|на) (?:you\s*tube|ю\s*т[ую]б)(?:е)?)?|что (?:у меня )?в рекомендациях(?: (?:в|на) (?:you\s*tube|ю\s*т[ую]б)(?:е)?)?|(?:my )?(?:you\s*tube )?recommendations(?: on you\s*tube)?|(?:my )?you\s*tube (?:home|feed))$/iu.test(target)) return validate('youtube','')
  if (/^(?:популярн(?:ое|ые)(?: видео)? (?:в|на) (?:you\s*tube|ю\s*т[ую]б)(?:е)?|(?:trending|popular)(?: videos)? on you\s*tube)$/iu.test(target)) return validate('youtube',/^[а-яё]/iu.test(target)?'популярные видео':'popular videos')
  for (const [kind, pattern] of media) {
    if (pattern.test(target)) return validate(kind, '')
  }
  const recipient = destination(target)
  if (recipient) return recipient
  for (const [kind, first, last] of platforms) {
    const search = first.exec(target) || last.exec(target)
    if (search) {
      let phrase = (search[1] || '').replace(/^(?:и )?(?:найди|включи|покажи)\s+/iu, '')
        .replace(/^(?:(?:and )?(?:find|play|search for)|for|about)\s+/iu, '')
      if (['music', 'apple', 'youtube'].includes(kind)) {
        phrase = phrase.replace(/^(?:музыку|(?:some )?music|видео|трек|песню|song|video|track)(?: by)?(?:\s+|$)/iu, '')
      }
      return validate(kind, phrase)
    }
  }
  if (/^(?:музык[ау]|music)$/iu.test(target)) return validate('music', '')
  if (/^(?:открой|открыть|зайди|перейди|сайт|open|visit|go to|browse|website|site)[\s,:]+/iu.test(command)) {
    const address = spokenAddress(target.replace(/^(?:сайт|ссылку|website|web page|site|link)[\s,:]+/iu, ''))
    return validate('web', address.includes(':') ? address : 'https://' + address)
  }
  fail('Попробуйте «Открой YouTube Music», «Позвони маме» или «Заметка: купить краски».', 'Try “Open YouTube Music”, “Call Mom” or “Note, buy paint”.')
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
      const route = /^(?:маршрут до|route to|directions to) (.+)$/iu.exec(value)
      return 'https://maps.apple.com/?' + (route ? 'daddr=' + encodeURIComponent(route[1]) : 'q=' + encoded)
    }
    case 'podcast': return 'https://podcasts.apple.com/' + (value ? 'search?term=' + encoded : '')
    case 'wiki': return t('https://ru.wikipedia.org/w/index.php?search=', 'https://en.wikipedia.org/w/index.php?search=') + encoded
    case 'translate': return 'https://translate.google.com/?sl=auto&tl=en&text=' + encoded + '&op=translate'
    case 'weather': return 'https://www.google.com/search?q=' + encodeURIComponent(t('погода ', 'weather ') + value)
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
