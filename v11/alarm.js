import {isEN, lang, locale, stripName, t} from './locale.js'

// Device-independent parsing. Preserve relative requests until the user previews
// them on the phone, whose wall clock and time zone can differ from a worker's.
const invalidTime = t('Назовите время, например «в семь утра» или «через час и десять минут».',
  'Say a time, such as “at seven in the morning” or “in an hour and ten minutes”.')
const missingTime = t('Чтобы посчитать время на сон, укажите время подъёма. Pulse не читает будильники в «Часах».',
  'Tell me when you want to wake up. Pulse cannot read the alarms in your Clock app.')
function fail(message = invalidTime) { throw new Error(message) }
const two = n => String(n).padStart(2, '0')
const clock = (hour, minute) => two(hour) + ':' + two(minute)
const numbers = new Map([
  ...'ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать двадцать'.split(' ').map((word,i) => [word,i]),
  ...'нуля одного двух трех четырех пяти шести семи восьми девяти десяти одиннадцати двенадцати тринадцати четырнадцати пятнадцати шестнадцати семнадцати восемнадцати девятнадцати двадцати'.split(' ').map((word,i) => [word,i]),
  ['нуль',0],['одна',1],['одну',1],['одной',1],['две',2],['тридцать',30],['сорок',40],['пятьдесят',50]
])
const ordinal = 'первого второго третьего четвертого пятого шестого седьмого восьмого девятого десятого одиннадцатого двенадцатого'.split(' ')

function number(words) {
  const part = words.shift()
  if (/^\d{1,2}$/.test(part)) return Number(part)
  const n = numbers.get(part)
  if (n == null) fail()
  const next = numbers.get(words[0])
  if ((n === 0 || n >= 20) && next >= 0 && next < 10 && (n === 0 || next)) {
    words.shift()
    return n + next
  }
  return n
}

function relative(input) {
  const duration = /^(\d{1,2}):(\d{2})$/.exec(input)
  if (duration) input = duration[1] + ' ч ' + duration[2] + ' мин'
  const words = input.replace(/(\d)([чм])/g, '$1 $2').replace(/ч(\d)/g, 'ч $1').split(' ')
  let mins
  if (/^\d{1,4} (?:минут[уы]?|мин|м)$/.test(words.join(' '))) mins = Number(words[0])
  else if (/^(?:полчаса|пол часа|половину часа)$/.test(input)) mins = 30
  else if (/^(?:полтора|полторы) часа?$/.test(input)) mins = 90
  else if (input === 'четверть часа') mins = 15
  else {
    const n = /^(?:час|минуту)$/.test(words[0]) ? 1 : number(words)
    if (words[0] === 'с' && words[1] === 'половиной' && /^час(?:а|ов)?$/.test(words[2])) {
      words.splice(0, 3)
      mins = n * 60 + 30
    } else if (/^(?:час(?:а|ов)?|ч)$/.test(words[0])) {
      words.shift()
      mins = n * 60
      if (words.length) {
        if (words.join(' ') === 'с половиной') { mins += 30; words.splice(0) }
        else {
          if (words[0] === 'и') words.shift()
          const m = number(words)
          if (m >= 60) fail()
          mins += m
          if (/^(?:минут[уы]?|мин|м)$/.test(words[0])) words.shift()
        }
      }
    } else if (/^(?:минут[уы]?|мин|м)$/.test(words[0])) {
      words.shift()
      mins = n
    } else fail()
    if (words.length) fail()
  }
  return interval(mins)
}

function interval(mins) {
  if (!Number.isInteger(mins) || mins < 1 || mins > 1439) fail(t('Выберите интервал от одной минуты до 23 часов 59 минут.',
    'Choose a duration between 1 minute and 23 hours 59 minutes.'))
  return '+' + mins
}

const monthsRU = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ')
const monthsEN = 'january february march april may june july august september october november december'.split(' ')

// Use a date as a calendar-day index only. The alarm itself is always built
// from local components on the phone, never parsed as a UTC timestamp.
function calendarDay(iso) {
  const [year,month,day] = iso.split('-').map(Number)
  const index = Date.UTC(year, month - 1, day)
  if (year < 1000 || !Number.isFinite(index) || new Date(index).toISOString().slice(0,10) !== iso)
    fail(t('Проверьте число, месяц и год.', 'Check the day, month and year.'))
  return index
}

function calendarRequest(input, english) {
  // Only accept complete, unambiguous dates. Never infer a missing year or
  // pass free-form dates to Date.parse, which varies among platforms.
  const iso = /(?:^| )(?:(?:на|on|for) )?(\d{4})-(\d{2})-(\d{2})(?= |$)/.exec(input)
  const written = english
    ? /(?:^| )(?:(?:on|for) )?(?:(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]+)|([a-z]+) (\d{1,2})(?:st|nd|rd|th)?) (\d{4})(?= |$)/.exec(input)
    : /(?:^| )(?:на )?(\d{1,2})(?: ([а-я]+) |\.(\d{1,2})\.)(\d{4})(?: (?:года|г\.?))?(?= |$)/.exec(input)
  const part = iso || written
  if (!part) return {body:input, date:''}
  const [year,month,day] = iso ? iso.slice(1).map(Number) : english
    ? [+written[5], monthsEN.indexOf(written[2] || written[3]) + 1, +(written[1] || written[4])]
    : [+written[4], written[3] ? +written[3] : monthsRU.indexOf(written[2]) + 1, +written[1]]
  const date = year + '-' + two(month) + '-' + two(day)
  calendarDay(date)
  const before = input.slice(0,part.index).trim(), after = input.slice(part.index + part[0].length).trim()
  // Never combine two unrelated clock fragments either side of a date.
  if (before && after) fail()
  return {body:before || after, date:date + ' '}
}

function absolute(input) {
  const {body,date} = calendarRequest(input,false)
  let day = date, period = ''
  const words = []
  const text = body.replace(/(^| )на (завтра|сегодня)(?= |$)/g, '$1$2')
  for (const word of text.replace(/^(?:на|во?|к) /, '').split(' ')) {
    if (word === 'завтра' || word === 'сегодня') {
      if (day) fail()
      day = word === 'завтра' ? 'tomorrow ' : 'today '
    } else if (/^(?:утра|утром|дня|днем|вечера|вечером|ночи|ночью)$/.test(word)) {
      if (period) fail()
      period = word
    } else words.push(word)
  }
  if (/^(?:во?|к|на)$/.test(words[0])) words.shift()
  let h, m = 0
  const digits = /^(\d{1,2})[:.](\d{2})$/.exec(words[0])
  const half = /^пол(.+)$/.exec(words[0])
  if (digits) {
    h = +digits[1]
    m = +digits[2]
    words.shift()
  } else if (/^(?:полночь|полдень)$/.test(words[0])) {
    h = words.shift() === 'полночь' ? 0 : 12
  } else if (half || words[0] === 'четверть' || words[0] === 'пол') {
    const unit = words.shift()
    const n = ordinal.indexOf(half && unit !== 'половина' && unit !== 'половину' ? half[1] : words.shift())
    if (n < 0) fail()
    h = n || 12
    m = unit === 'четверть' ? 15 : 30
  } else if (words[0] === 'без') {
    words.shift()
    const minus = words[0] === 'четверти' ? (words.shift(), 15) : number(words)
    if (minus < 1 || minus >= 60) fail()
    if (words[0] === 'минут') words.shift()
    const to = number(words)
    if (to > 23) fail()
    h = to === 0 ? 23 : to === 1 && period ? 12 : to - 1
    m = 60 - minus
  } else {
    h = words[0] === 'час' ? 1 : number(words)
    if (/^(?:час(?:а|ов)?|ч)$/.test(words[0])) words.shift()
    if (words.join(' ') === 'с половиной') { m = 30; words.splice(0) }
    else if (words.length) {
      m = number(words)
      if (/^(?:минут[ы]?|мин|м)$/.test(words[0])) words.shift()
    }
  }
  if (words.length || h > 23 || m > 59) fail()
  if (period) {
    if (h < 1 || h > 12) fail()
    if (/^(?:веч|д)/.test(period)) h = (h % 12) + 12
    else if (/^ноч/.test(period)) h = h === 12 ? 0 : h >= 6 ? h + 12 : h
    else if (h === 12) fail(t('Уточните время цифрами, например 00:00 или 12:00.', 'Use a time such as 00:00 or 12:00.'))
  }
  return day + clock(h, m)
}

const englishNumbers = new Map([
  ...'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ').map((word,i) => [word,i]),
  ['oh',0],['thirty',30],['forty',40],['fifty',50],['sixty',60],['seventy',70],['eighty',80],['ninety',90]
])

function englishNumber(words) {
  const part = words.shift()
  if (/^\d{1,4}$/.test(part)) return Number(part)
  const n = englishNumbers.get(part)
  if (n == null) fail()
  const next = englishNumbers.get(words[0])
  if ((n === 0 || n >= 20) && next >= 0 && next < 10 && (n === 0 || next)) {
    words.shift()
    return n + next
  }
  return n
}

function amount(text) {
  if (/^(a|an)$/.test(text)) return 1
  const words = text.split(' ')
  const n = englishNumber(words)
  if (words.length) fail()
  return n
}

function englishDuration(text) {
  const duration = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (duration) {
    if (+duration[2] >= 60) fail()
    return interval(+duration[1] * 60 + +duration[2])
  }
  text = text.replace(/(\d)([hm])/g, '$1 $2').replace(/(h(?:rs?)?)(\d)/g, '$1 $2')
  if (/^(?:a )?quarter (?:of )?(?:an )?hour$/.test(text)) return '+15'
  if (/^(?:half (?:an? )?hour|a half hour)$/.test(text)) return '+30'
  const half = /^(.+?) (?:and a half hours?|hours? and a half)$/.exec(text)
  if (half) return interval(amount(half[1]) * 60 + 30)
  const words = text.split(' ')
  const hoursAt = words.findIndex(word => /^(?:hours?|hrs?|h)$/.test(word))
  const hours = hoursAt < 0 ? 0 : amount(words.slice(0, hoursAt).join(' '))
  words.splice(0, hoursAt + 1)
  if (!words.length) return interval(hours * 60)
  if (hoursAt >= 0 && words[0] === 'and') words.shift()
  if (/^(?:minutes?|mins?|m)$/.test(words.at(-1))) words.pop()
  else if (hoursAt < 0) fail()
  const minutes = amount(words.join(' '))
  if (hoursAt >= 0 && minutes >= 60) fail()
  return interval(hours * 60 + minutes)
}

function englishTime(input) {
  const {body,date} = calendarRequest(input,true)
  let day = date, period = ''
  const words = []
  const text = body.replace(/\b(?:for|on) (tomorrow|today)\b/g, '$1')
    .replace(/\bin the (morning|afternoon|evening)\b/g, '$1')
    .replace(/\bthis (morning|afternoon|evening)\b/g, 'today $1')
    .replace(/\bat night\b/g, 'night')
  for (const word of text.split(' ')) {
    if (/^(today|tomorrow|tonight)$/.test(word)) {
      if (day) fail()
      day = word === 'tomorrow' ? 'tomorrow ' : 'today '
      if (word === 'tonight' && !period) period = 'tonight'
    } else if (/^(am|pm|morning|afternoon|evening|night)$/.test(word)) {
      if (period && period !== 'tonight') fail()
      period = word
    } else words.push(word)
  }
  if (/^(at|for|by|to)$/.test(words[0])) words.shift()
  let h, m = 0, adjustment = 0
  const relation = words.findIndex(word => /^(past|after|to|before)$/.test(word))
  if (relation >= 0) {
    const part = words.splice(0, relation).join(' ').replace(/ minutes?$/, '')
    const offset = part === 'half' ? 30 : /^(a )?quarter$/.test(part) ? 15 : amount(part)
    if (offset < 1 || offset > 59) fail()
    adjustment = /^(past|after)$/.test(words.shift()) ? offset : -offset
  }
  const digits = /^(\d{1,2})[:.](\d{2})$/.exec(words[0])
  if (digits) {
    h = +digits[1]
    m = +digits[2]
    words.shift()
  } else if (/^(noon|midday|midnight)$/.test(words[0])) {
    if (period) fail()
    h = words.shift() === 'midnight' ? 0 : 12
  } else {
    h = englishNumber(words)
    if (words[0] === "o'clock" || words[0] === 'oclock') words.shift()
    else if (words.length) m = englishNumber(words)
  }
  if (words.length || h > 23 || m > 59 || (adjustment && m)) fail()
  if (period) {
    if (h < 1 || h > 12) fail()
    const pm = period === 'night' ? h >= 6 && h < 12 : !/^(am|morning)$/.test(period)
    h = h % 12 + (pm ? 12 : 0)
  }
  // Apply "to" after converting the reference hour, including noon and midnight.
  const minutes = (h * 60 + m + adjustment + 1440) % 1440
  return day + clock(Math.floor(minutes / 60), minutes % 60)
}

function englishAlarm(input) {
  const phrase = input.replace(/’/g, "'").replace(/([a-z])-([a-z])/g, '$1 $2')
    .replace(/(\d)([ap])(?=\.? ?m\b)/g, '$1 $2').replace(/\b([ap])\.? ?m\b\.?/g, '$1m')
    .replace(/^please /, '').replace(/ please$/, '').replace(/^(?:can|could|would) you (?:please )?/, '')
    .replace(/^(?:for )?(today|tomorrow) ((?:set|create|add|wake|alarm) .+)$/, '$2 $1')
  const action = /^(?:(?:(?:set|create|add|start|open|show|change|move|turn on)(?: up)? (?:me )?)?(?:(?:a|an|the|my) )?(?:wake up )?alarm(?: clock)?(?: for me)?|wake me(?: up)?|wake up(?: me)?|i (?:want|need) to (?:wake|get) up|how (?:long (?:can i sleep|do i have|left)|much (?:sleep(?: can i get| do i have)?|time(?: is left| do i have)?))(?: (?:until|before|till) (?:my |the )?alarm)?|how long (?:until|till|before)(?: (?:my |the )?alarm)?)(?=[ :]|$)[ :]*/.exec(phrase)
  const request = phrase.slice(action?.[0].length || 0)
  if (action && !request) {
    if (action[0].startsWith('how ')) fail(missingTime)
    return ''
  }
  const text = request.replace(/^(?:for|until|till|before|to) /, '')
  if (text.startsWith('in ')) {
    if (!action && !/(?:[ \d](?:hours?|hrs?|minutes?|mins?|[hm]|half)|:\d{2})$/.test(text)) return null
    return englishDuration(text.slice(3))
  }
  if (action && / (?:from now|later)$/.test(text)) return englishDuration(text.replace(/ (?:from now|later)$/, ''))
  if (action && / (?:hours?|minutes?|hrs?|mins?)$/.test(text)) return englishDuration(text)
  if (action) return englishTime(text)
  // Allow isolated dictated times, without capturing notes, calls or negated commands.
  if (!/^(?:at |today |tomorrow |tonight |half past |(?:a )?quarter |noon$|midnight$)| (?:am|pm|morning|afternoon|evening|tonight|today|tomorrow|o'clock)$|\d{4}(?:-| |$)/.test(text)) return null
  try { return englishTime(text) } catch { return null }
}

export function validateAlarm(value) {
  if (typeof value !== 'string' || (value !== '' &&
      !/^(?:(?:today|tomorrow|\d{4}-\d{2}-\d{2}) )?(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) &&
      !(/^\+[1-9]\d{0,3}$/.test(value) && Number(value) <= 1439))) fail()
  if (/^\d{4}-/.test(value)) calendarDay(value.slice(0,10))
  return value
}

export function parseAlarm(text) {
  if (typeof text !== 'string' || text.length > 300) return null
  let phrase = text.trim().toLowerCase().replace(/ё/g, 'е').replace(/[.!?]+$/, '')
    .replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim()
  // Recognise only the name of this app and references to this phone.
  // Leave the entire remaining sentence (including negations) to the parser.
  if (/(?:^| )(?:будильник|разбуди|alarm|wake)(?= |$)/.test(phrase)) {
    phrase=phrase
      .replace(/(?:^| )(?:(?:в|через|с помощью) (?:приложени[еяи] )?[«"]?(?:пульс[уеа]?|pulse)[»"]?|на (?:моем |этом )?(?:айфоне|iphone|телефоне|андроиде|android))(?= |$)/g,'')
      .replace(/(?:^| )(?:(?:in|via|through|using) (?:the )?pulse(?: app)?|on (?:my|this) (?:iphone|android phone|phone))(?= |$)/g,'')
      .trim()
  }
  for (let n = 0; n < 4; n++) {
    phrase = stripName(phrase).replace(/^(?:(?:hey )?(?:iskra|pulse|dot)[ :—-]+|please )/, '')
    phrase = phrase.replace(/^(?:искра|точка|дот|гала|галя|gala|galya|пожалуйста|(?:(?:в|через|с помощью) (?:приложени[ея] )?)?[«"]?(?:пульс[уеа]?|pulse)[»"]?)[ :—-]+(?:и )?/, '')
  }
  phrase = phrase.replace(/ пожалуйста(?= |$)/g, '')
    .replace(/^(?:на )?(завтра|сегодня) ((?:поставь|заведи|установи|разбуди|будильник) .+)$/, '$2 $1')
    .replace(/^((?:поставь|заведи|установи)(?: мне)?) (?:на )?(завтра|сегодня) будильник /, '$1 будильник $2 ')
  if (/[a-z]/.test(phrase) && !/[а-я]/.test(phrase)) {
    const value = englishAlarm(phrase)
    return value == null ? null : {kind:'alarm', value: validateAlarm(value)}
  }
  const action = /^(?:(?:(?:поставь|поставить|заведи|завести|установи|установить|включи|создай|добавь|запусти|настрой|открой|покажи|включить|поменяй|перенеси) (?:мне )?)?будильник(?: мне)?|(?:разбуди|буди|подними)(?: меня)?|хочу (?:проснуться|встать)|(?:сколько (?:мне )?(?:осталось )?(?:поспать|спать|(?:времени )?до будильника)))(?=[ :]|$)[ :]*/.exec(phrase)
  if (action) {
    phrase = phrase.slice(action[0].length)
    if (!phrase && action[0].startsWith('сколько')) fail(missingTime)
  } else if (!phrase.startsWith('через ')) {
    const time = phrase.replace(/^(?:поставь|заведи|установи) (?:мне )?(?=на |в )/, '')
    if (!/^(?:(?:во? |на )?\d{1,2}:\d{2}|.+ (?:утра|вечера|ночи|дня))$|(?:^| )(?:завтра|сегодня)(?: |$)|\d{4}(?:-| |$)/.test(time)) return null
    // Time alone can be dictated in the alarm editor. Let other intents
    // containing a time of day (e.g. notes) fall through without changes.
    try { return {kind:'alarm', value: validateAlarm(absolute(time))} }
    catch { return null }
  }
  phrase = phrase.replace(/^до /, '').replace(/^на через /, 'через ')
  const value = phrase ? (phrase.startsWith('через ') ? relative(phrase.slice(6)) : absolute(phrase)) : ''
  return {kind:'alarm', value: validateAlarm(value)}
}

function localDay(d) { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) }
function localClock(d) { return clock(d.getHours(), d.getMinutes()) }
function localDate(d, offset, h, m) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset, h, m) }
function repeatedHour(target) {
  // Around a fall-back transition there can be two valid instants with
  // identical local time. Android's clock intent cannot pick an offset.
  for (const step of [-86400000, 86400000]) {
    const delta = (new Date(+target + step).getTimezoneOffset() - target.getTimezoneOffset()) * 60000
    const other = new Date(+target + delta)
    if (delta && localDay(other) === localDay(target) && localClock(other) === localClock(target)) return true
  }
  return false
}

export function resolveAlarm(value, now = new Date()) {
  validateAlarm(value)
  const fixed = /^\d{4}-/.test(value) ? value.slice(0,10) : ''
  let target
  if (value.startsWith('+')) {
    // AlarmClock accepts whole minutes. Round up so we never cut the requested sleep short.
    target = new Date((Math.ceil(+now / 60000) + Number(value)) * 60000)
  } else {
    const time = value.slice(-5) || '07:00'
    const [hour, minute] = time.split(':').map(Number)
    const passed = time <= localClock(now)
    if (value.startsWith('today') && passed) fail(t('Это время сегодня уже прошло. Выберите более позднее время или завтра.', 'That time has already passed today. Choose a later time or select tomorrow.'))
    const offset = fixed ? (calendarDay(fixed) - localDay(now)) / 86400000 : Number(passed || value.startsWith('tomorrow'))
    if (fixed && (offset < 0 || (!offset && passed)))
      fail(t('Эта дата или время уже прошли. Укажите будущий момент.', 'That date or time has passed. Choose a future time.'))
    target = localDate(now, offset, hour, minute)
    // Date silently moves nonexistent local times into the next hour on spring-forward days.
    if (localClock(target) !== time || localDay(target) !== localDay(now) + offset * 86400000)
      fail(t('При переводе часов это время пропускается. Выберите другое время.', 'The clocks move forward and skip this time. Choose another time.'))
  }
  const time = localClock(target)
  const days = (localDay(target) - localDay(now)) / 86400000
  const repeated = repeatedHour(target)
  const manual = repeated ? t('При переводе часов это время повторится дважды. Проверьте нужный час вручную.', 'This time occurs twice when the clocks move back. Check the hour manually.')
    : days !== Number(time <= localClock(now)) ? t('Для этой даты укажите день вручную в «Часах».', 'Choose the day manually in the Clock app for this date.')
    : ''
  return {target, time, days, fixed, repeated, manual, shift:target.getTimezoneOffset() !== now.getTimezoneOffset()}
}

function units(n, forms, unit) {
  if (isEN) return n + ' ' + unit + (n === 1 ? '' : 's')
  const x = n % 10, y = n % 100
  return n + ' ' + forms[(y >= 11 && y <= 14) ? 2 : x === 1 ? 0 : (x >= 2 && x <= 4) ? 1 : 2]
}

export function sleepDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60
  const spoken = [h && units(h,['час','часа','часов'],'hour'),m && units(m,['минута','минуты','минут'],'minute'),
    (s || !total) && units(s,['секунда','секунды','секунд'],'second')].filter(Boolean).join(' ')
  return {digits:clock(h,m) + ':' + two(s), spoken}
}

// Resolve the relative calendar day using the local time at message creation.
// A queued request read after midnight must not jump to the following day.
function isoDay(d) {
  return [d.getFullYear(),two(d.getMonth()+1),two(d.getDate())].join('-')
}
// A correction applies only to a currently visible, unsubmitted draft.
// No words from a provider response or from a URL are interpreted here.
export function alarmShift(text) {
  if(typeof text!=='string'||text.length>100)return 0
  const phrase=text.toLowerCase().trim().replace(/[.!?]+$/,'').replace(/\s+/g,' ')
  const ru=/^(?:(?:давай|сдвинь|перенеси)(?: будильник)? )?(?:на )?([\dа-яё]+(?: [а-яё]+)?) (минут[ыуа]?|мин|час|часа) (позже|позднее|раньше)$/.exec(phrase)
  const match=ru||/^(?:(?:make it|move it|move the alarm) )?([\da-z]+(?:[ -][a-z]+)?) (minutes?|mins?|hours?) (later|earlier)$/.exec(phrase)
  if(!match)return 0
  try{
    const words=match[1].split(/[ -]/)
    const n=(ru?number:englishNumber)(words)
    const minutes=n*(/^(час|hour)/.test(match[2])?60:1)
    if(words.length||minutes<1||minutes>180)return 0
    return /^(раньше|earlier)$/.test(match[3])?-minutes:minutes
  }catch{return 0}
}
export function shiftedAlarm(at,delta,now=new Date()){
  if(!Number.isSafeInteger(at)||at<=+now||!Number.isInteger(delta)||!delta||Math.abs(delta)>180)fail()
  const date=new Date(at+delta*60000)
  const value=isoDay(date)+' '+localClock(date)
  const result=resolveAlarm(value,now)
  if(result.repeated||+result.target!==+date||date.getTimezoneOffset()!==new Date(at).getTimezoneOffset())
    fail(t('Проверьте новое время вручную из-за перевода часов.','Check the new time manually because the clocks change.'))
  return value
}
export function anchorAlarm(value,created) {
  validateAlarm(value)
  if(!value||/^\d{4}-/.test(value))return value
  const base=new Date(created)
  if(created==null||!Number.isFinite(+base))fail()
  if(value.startsWith('+')||/^\d{2}:/.test(value)){
    const {target,time}=resolveAlarm(value,base)
    return validateAlarm(isoDay(target)+' '+time)
  }
  base.setHours(12,0,0,0)
  if(value.startsWith('tomorrow'))base.setDate(base.getDate()+1)
  return validateAlarm(isoDay(base)+' '+value.slice(-5))
}
export function shortcutFor(target,now=new Date()) {
  // Apple Clock's Create Alarm action receives a time of day, not a calendar date.
  if(!(target instanceof Date)||!Number.isFinite(+target)||+target-now<60000||+target%60000!==0)return ''
  try {
    const next=resolveAlarm(localClock(target),now)
    if(next.repeated||next.manual||+next.target!==+target)return ''
    return 'shortcuts://run-shortcut?name=Pulse%20Alarm&input=text&text='+encodeURIComponent(next.time)
  } catch {return ''}
}
export function alarmFromLink(query) {
  if(!query.has('date')&&!query.has('time'))return ''
  const date=query.get('date'),time=query.get('time')
  if(query.getAll('date').length!==1||query.getAll('time').length!==1||
     !/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))return null
  try{return validateAlarm(date+' '+time)}catch{return null}
}
// External handoffs are deliberately limited to an editable, dated preview.
// Fix the day once. A late confirmation must never reschedule for another day.
export function handoffAlarm(payload, now = new Date()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).length !== 2 || !Object.hasOwn(payload,'day') ||
      !Object.hasOwn(payload,'time') || !(now instanceof Date) || !Number.isFinite(+now)) return null
  const {day,time}=payload
  if (!['next','today','tomorrow'].includes(day) || typeof time !== 'string' ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null
  try {
    const {target}=resolveAlarm(day==='next'?time:day+' '+time,now)
    return validateAlarm(isoDay(target)+' '+time)
  } catch { return null }
}

function formattedTime(target) {
  return isEN ? target.toLocaleTimeString(locale,{hour:'numeric',minute:'2-digit'}) : localClock(target)
}
function formattedDate(target) {
  return target.toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric'})
}
function relativeDay(target,now) {
  const days=(localDay(target)-localDay(now))/86400000
  return t(['Сегодня','Завтра','Послезавтра'],['Today','Tomorrow','The day after tomorrow'])[days]||''
}

// An AlarmKit read never asks for permission. Correlate each reply with one
// visible screen. Invalidate older snapshots on local writes and removals.
function observeScheduled(requestID,update) {
  const channel=window.PulseIOSAlarmKit===true&&window.webkit?.messageHandlers?.pulseAlarmStatus
  if(!channel?.postMessage)return {invalidate(){},close(){}}
  let id,deadline,refresh
  function invalidate(){
    id=null
    clearTimeout(deadline)
  }
  function receive({detail}){
    if(!id||detail?.id!==id||document.hidden)return
    invalidate()
    const values=detail.alarms
    if(detail.status!=='ok'||!Array.isArray(values)||
      !values.every(at=>Number.isSafeInteger(at)&&at>0&&at<=253402300799000&&at%60000===0)){
      update(null)
      return
    }
    const now=Date.now()
    update(new Set(values.filter(at=>at>now).sort((a,b)=>a-b)))
  }
  function check(){
    invalidate()
    clearTimeout(refresh)
    if(document.hidden)return
    refresh=setTimeout(check,60000)
    try{
      id=requestID()
      deadline=setTimeout(()=>{invalidate();update(null)},8000)
      channel.postMessage({id})
    }catch{invalidate();update(null)}
  }
  window.addEventListener('pulse-alarm-status',receive)
  document.addEventListener('visibilitychange',check)
  check()
  return {invalidate,close(){
    invalidate()
    clearTimeout(refresh)
    window.removeEventListener('pulse-alarm-status',receive)
    document.removeEventListener('visibilitychange',check)
  }}
}

// The home card exists only while the phone reports a future Pulse alarm.
// Never infer one from a draft, a shortcut, a Clock intent or a local cache.
export function mountScheduled(root,requestID=()=>crypto.randomUUID()) {
  const list=window.webkit?.messageHandlers?.pulseShowAlarms
  let alarms=new Set(),timer,nearest
  root.hidden=true
  const card=document.createElement('section')
  card.className='wake-card'
  card.innerHTML=`
    <div class="wake-head"><span>${t('Следующий будильник Pulse','Next Pulse alarm')}</span>
      <button class="quiet" type="button">${t('Все','View all')}</button></div>
    <div class="wake-values">
      <div><strong></strong><span></span></div>
      <div><b role="timer" aria-live="off"></b><span>${t('До подъёма','Until wake-up')}</span></div>
    </div>`
  const button=card.querySelector('button'),wake=card.querySelector('strong')
  const day=card.querySelector('.wake-values span'),remaining=card.querySelector('b')
  button.hidden=!list?.postMessage
  button.onclick=()=>list?.postMessage(null)
  function render(){
    clearTimeout(timer)
    const now=new Date()
    nearest=[...alarms].find(at=>at>now)
    root.hidden=!nearest||document.hidden
    if(root.hidden){
      card.remove()
      return
    }
    const target=new Date(nearest),ms=nearest-now
    const duration=sleepDuration(ms)
    wake.textContent=formattedTime(target)
    day.textContent=relativeDay(target,now)||formattedDate(target)
    remaining.textContent=duration.digits
    remaining.setAttribute('aria-label',duration.spoken)
    if(card.parentNode!==root)root.replaceChildren(card)
    timer=setTimeout(render,ms%1000||1000)
  }
  function reset(){
    if(document.hidden){alarms.clear();render()}
  }
  const observer=observeScheduled(requestID,set=>{alarms=set||new Set();render()})
  function removed({detail}){
    if(!alarms.delete(detail?.at))return
    observer.invalidate()
    render()
  }
  window.addEventListener('pulse-alarm-removed',removed)
  document.addEventListener('visibilitychange',reset)
  const cleanup=()=>{
    observer.close()
    clearTimeout(timer)
    window.removeEventListener('pulse-alarm-removed',removed)
    document.removeEventListener('visibilitychange',reset)
    alarms.clear()
    nearest=null
    card.remove()
    root.hidden=true
  }
  cleanup.read=()=>{
    if(!nearest||nearest<=Date.now()||root.hidden)return ''
    const target=new Date(nearest),time=formattedTime(target)
    const date=formattedDate(target),wait=sleepDuration(nearest-Date.now()).spoken
    return t('Подъём '+date+' в '+time+'. До будильника осталось '+wait+'.',
      'Wake up on '+date+' at '+time+'. '+wait+' until your alarm.')
  }
  return cleanup
}
function isAppleWeb() {
  const nav=window.navigator
  return !window.webkit?.messageHandlers?.pickPhone &&
    (/iPhone|iPad|iPod/.test(nav?.userAgent||'') || (nav?.platform==='MacIntel'&&nav.maxTouchPoints>1))
}

// Only the explicit setup choice persists. Keep the exact preview in this
// tab's memory for one manual return after the app locks on leaving iOS.
const shortcutReturns = new WeakMap()
const shortcutKey = 'pulse-alarm-shortcut-ready'

export function mountAlarm(root, value, {back,notify,say,requestID=()=>crypto.randomUUID(),
    linked,received,offer,openInstalled,openShortcut=url=>window.location.assign(url)}) {
  const bridge = window.PulseAndroid
  const android = typeof bridge?.setAlarm === 'function'
  const native = window.webkit?.messageHandlers
  const kit = !android && window.PulseIOSAlarmKit===true && !!native?.pulseSetAlarm?.postMessage
  const safari = !kit && !android && isAppleWeb()
  const androidWeb = !android && !kit && !safari &&
    (/Android/i.test(window.navigator.userAgent) || window.navigator.userAgentData?.platform==='Android')
  // Only the iOS app can answer a signed ticket. On Android we hand off a
  // time-only preview to the APK, which holds the Clock intent permission.
  const signed = safari && typeof linked==='function'
  const panel = document.createElement('section')
  panel.className = 'sleep'
  panel.innerHTML = `
    <div class="alarm-bar">
      <button type="button" class="quiet" id="alarm-back">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg> ${t('Назад', 'Back')}
      </button>
      <button type="button" class="quiet" id="alarm-list" hidden>${t('Будильники Pulse','Pulse alarms')}</button>
    </div>
    <h1>${t('Будильник', 'Alarm')}</h1>
    <div class="sleep-face">
      <svg viewBox="0 0 260 40" fill="none" aria-hidden="true">
        <defs><linearGradient id="sleep-sky"><stop stop-color="#9f88ff" stop-opacity="0"/><stop offset=".35" stop-color="#9f88ff"/><stop offset=".65" stop-color="#74f6e5"/><stop offset="1" stop-color="#74f6e5" stop-opacity="0"/></linearGradient></defs>
        <path stroke="url(#sleep-sky)" stroke-width="1.4" d="M0 34Q55 21 104 22 M156 22Q205 21 260 34"/>
        <path fill="#ade7ff" d="M137 6a14 14 0 1 0 7 17 13 13 0 0 1-7-17Z"/>
        <path stroke="#b09bff" stroke-width="2" d="M151 7v8m-4-4h8"/>
      </svg>
      <div id="wake-receipt" hidden>
        <span><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>${t('Будильник включён в iOS','Alarm set in iOS')}</span>
        <strong id="wake-target"></strong>
      </div>
      <span id="sleep-label">${t('На сон, если лечь сейчас', 'Sleep time if you go to bed now')}</span>
      <div role="timer" aria-live="off" id="sleep-time">—</div>
      <div id="sleep-date"></div>
    </div>
    <div class="sleep-fields">
      <label>${t('Подъём в', 'Wake-up time')}<input id="alarm-time" type="time" required step="60" lang="${lang}"></label>
      <label>${t('День', 'Day')}<select id="alarm-day"><option value="">${t('Ближайший', 'Next')}</option><option value="today ">${t('Сегодня', 'Today')}</option><option value="tomorrow ">${t('Завтра', 'Tomorrow')}</option><option value="date">${t('Дата…','Pick a date…')}</option></select></label>
    </div>
    <label id="alarm-calendar-row" hidden>${t('Дата подъёма','Wake-up date')}<input type="date" id="alarm-calendar" lang="${lang}"></label>
    <div class="sleep-offsets" aria-label="${t('Сколько спать', 'Hours of sleep')}">${[6,7,8,9].map(n => '<button data-hours="' + n + '" type="button">+'+n+' '+t('ч','h')+'</button>').join('')}</div>
    <p id="sleep-note" class="fine"></p>
    <p id="sleep-error" class="warning" role="alert" hidden></p>
    <p id="alarm-state" class="fine" role="status" hidden></p>
    ${signed?'<button type="button" class="primary" id="alarm-linked">'+t('Открыть будильник в Pulse на iPhone','Open alarm in Pulse on iPhone')+'</button><p class="fine">'+t('Нужны приложение Pulse 0.10 и iOS 26+. После подтверждения Pulse проверит время в системе и вернёт подписанный результат.','Requires the Pulse 0.10 app and iOS 26+. After you confirm, Pulse will check the system schedule and return a signed result.')+'</p>':''}
    <button type="button" class="${safari||androidWeb?'primary':'secondary'}" id="alarm-installed" hidden>${t('Открыть будильник в приложении Pulse','Open alarm in the Pulse app')}</button>
    ${safari?'<h2 id="alarm-clock-label">'+t('«Часы» через «Команды»','Clock via Shortcuts')+'</h2>':''}
    <button type="button" class="${safari?'secondary':'primary'}" id="alarm-set" hidden></button>
    <p class="fine" id="alarm-help"></p>
    <div id="shortcut-options" hidden>
      <button type="button" class="secondary" id="shortcut-ready" aria-describedby="alarm-help">${t('Команда уже создана · Запустить','I already have the shortcut · Run')}<span id="shortcut-target"></span></button>
      <button type="button" class="quiet" id="shortcut-reset" hidden>${t('Команда не найдена? Настроить заново','Shortcut not found? Reset setup')}</button>
      <details id="shortcut-siri">
        <summary>${t('Как поставить через Siri','How to set an alarm with Siri')}</summary>
        <p id="siri-intro">${t('Удерживайте боковую кнопку и скажите Siri','Hold the side button and tell Siri')}</p>
        <p id="siri-command"></p>
        <button type="button" id="siri-copy" class="secondary">${t('Скопировать фразу','Copy phrase')}</button>
        <p class="fine" id="siri-copy-state" role="status" hidden></p>
        <p class="fine">${t('Проверьте день, время и звук в «Часах». Если Siri выбрала другой день, отмените будильник.','Check the day, time and sound in Clock. Cancel the alarm if Siri chose the wrong day.')}</p>
      </details>
      <details id="shortcut-setup">
        <summary>${t('Создать команду Pulse Alarm','Create the Pulse Alarm shortcut')}</summary>
        <ol>
          <li>${t('Откройте «Команды», нажмите + и назовите команду Pulse Alarm латиницей с одним пробелом.','Open Shortcuts, tap + and name the shortcut Pulse Alarm with one space.')}</li>
          <li>${t('Добавьте «Показать оповещение». Вставьте в текст «Входные данные команды» и оставьте кнопку отмены.','Add Show Alert, insert Shortcut Input in the message and keep the Cancel button.')}</li>
          <li>${t('Добавьте «Часы» → «Создать будильник». В поле времени выберите «Входные данные команды». Отключите повтор и сохраните.','Add Clock → Create Alarm. Set the time to Shortcut Input, choose no repeat and save.')}</li>
          <li>${t('Вернитесь в эту вкладку, откройте «Будильник», проверьте дату и нажмите «Команда уже создана».','Return to this tab, open Alarm, check the date and tap “I already have the shortcut”.')}</li>
        </ol>
        <button type="button" class="secondary" id="shortcut-open">${t('Открыть «Команды»','Open Shortcuts')}</button>
      </details>
    </div>
    <p class="fine">${t('Скажите «Поставь будильник на пять утра на завтра» или «Сколько осталось спать?».', 'Say “Set an alarm for 5 AM tomorrow” or “How long can I sleep?”')}</p>`
  root.replaceChildren(panel)
  const get = id => panel.querySelector('#' + id)
  const field = get('alarm-time'), day = get('alarm-day'), submit = get('alarm-set')
  const installed=get('alarm-installed')
  const canTransfer=typeof openInstalled==='function'&&!kit&&!android&&!signed&&(!linked||androidWeb)
  const calendar=get('alarm-calendar'), calendarRow=get('alarm-calendar-row')
  const note = get('sleep-note'), warning = get('sleep-error'), display = get('sleep-time'), date = get('sleep-date')
  const status=get('alarm-state'), list=get('alarm-list')
  const offsets=panel.querySelectorAll('[data-hours]')
  get('alarm-back').onclick = back
  submit.hidden = !(kit||android||safari)
  list.hidden = android ? typeof bridge.showAlarms!=='function' : !kit || !native?.pulseShowAlarms?.postMessage
  if(android)list.textContent=t('Открыть «Часы»','Open Clock')
  list.onclick = () => {
    if(closed||list.hidden||list.disabled)return
    try{android?bridge.showAlarms():native.pulseShowAlarms.postMessage(null)}
    catch{notify(t('Откройте будильники вручную.','Open your alarms manually.'))}
  }
  const choices=get('shortcut-options'), setup=get('shortcut-setup')
  const ready=get('shortcut-ready'), reset=get('shortcut-reset'), copy=get('siri-copy')
  const phrase=get('siri-command'), copied=get('siri-copy-state')
  choices.hidden = setup.hidden = !safari
  let configured=false
  if(safari)try{configured=window.localStorage.getItem(shortcutKey)==='1'}catch{}
  get('alarm-help').textContent = kit
    ? t('После подтверждения iOS создаст будильник Pulse на указанную дату. Управлять им можно в «Будильниках Pulse».','Confirm to set a one-time iOS alarm for this date. Manage it under Pulse alarms.')
    : android
    ? t('Скажите «Передай в Часы» или нажмите кнопку. После подтверждения Android может сразу включить будильник. Проверьте дату, звук и включение в «Часах».', 'Say “Send to Clock” or tap the button. Android may turn the alarm on as soon as you confirm. Check the date, sound and alarm switch in Clock.')
    : androidWeb
    ? t('В установленном Pulse нажмите «Передать в Часы» и проверьте будильник в приложении «Часы». Если Pulse не установлен, задайте время в «Часах» вручную.','In the installed Pulse app, tap “Send to Clock” and check your alarm in Clock. Without the Pulse app, set the time manually in Clock.')
    : safari
    ? ''
    : t('Здесь доступен только расчёт. Установите будильник в «Часах» телефона.', 'This preview only shows how much time you have. Set the alarm in the Clock app on your phone.')
  let plan, timer, zone, pending, timeout, closed=false, confirmed=new Set(), lastDate='', handoff=0
  const receipt=get('wake-receipt'),wake=get('wake-target')
  const help=get('alarm-help'),initialHelp=help.textContent
  const androidCheck=t('Установка не подтверждена. Проверьте день, время и включение в «Часах».','Alarm not confirmed. Check the day, time and alarm switch in Clock.')
  const previewOnly=t('Расчёт готов. Будильник ещё не установлен.','Preview only. No alarm has been set.')
  const uncertain=t('Нет подтверждения от iOS. Проверьте «Будильники Pulse» перед повтором.','No confirmation from iOS. Check Pulse alarms before trying again.')
  function report(message,ok=false){
    status.hidden=!message
    status.textContent=message
    status.classList.toggle('success',ok)
    receipt.hidden=!ok
    panel.classList.toggle('scheduled',ok)
    wake.textContent=ok?wakeTime():''
    if(kit&&!offer)help.textContent=ok?t('Выбор нового времени не отменит этот будильник. Для отмены откройте «Будильники Pulse».','Choosing a new time keeps this alarm. To cancel it, open Pulse alarms.'):initialHelp
  }
  const checkClock=t('Браузер не видит результат. Проверьте будильник в «Часах» перед повтором.','The browser cannot verify the result. Check Clock before trying again.')
  function setupState(){
    ready.hidden=configured
    reset.hidden=!configured
    submit.textContent=configured?t('Запустить Pulse Alarm','Run Pulse Alarm'):t('Настроить Pulse Alarm','Set up Pulse Alarm')
    get('alarm-help').textContent=configured
      ? t('В «Команды» передаётся только время. Проверьте дату перед запуском.','Only the time goes to Shortcuts. Check the date before running.')
      : t('Сначала создайте Pulse Alarm на iPhone. Если она уже есть, кнопка ниже запомнит ваш выбор и передаст время.','First create Pulse Alarm on your iPhone. If you have it already, the button below remembers your choice and sends the time.')
  }
  function showSetup(){
    setup.open=true
    choices.scrollIntoView?.({block:'start'})
  }
  function siriText(text){
    if(phrase.textContent!==text){
      phrase.textContent=text
      copied.hidden=true
    }
    copy.disabled=copy.hidden=get('siri-intro').hidden=!text
  }
  function updateSiri(now){
    if(!plan||plan.repeated||+plan.target-now<60000)return siriText('')
    const days=(localDay(plan.target)-localDay(now))/86400000
    const when=days===0?t('сегодня','today'):days===1?t('завтра','tomorrow'):dateText()
    siriText(t('Разбуди меня '+when+' в '+wakeTime()+'.','Wake me up '+(days>1?'on ':'')+when+' at '+wakeTime()+'.'))
  }
  if(safari){
    setupState()
    ready.disabled=true
    siriText('')
    ready.onclick=()=>runShortcut(true)
    reset.onclick=()=>{
      configured=false
      handoff=0
      shortcutReturns.delete(window)
      try{window.localStorage.removeItem(shortcutKey)}catch{}
      setupState()
      tick()
      if(plan)report(checkClock)
      showSetup()
    }
    get('shortcut-open').onclick=()=>{
      tick()
      if(closed)return
      if(plan)shortcutReturns.set(window,{at:+plan.target,zone,setup:true})
      try{openShortcut('shortcuts://')}
      catch{report(t('Откройте приложение «Команды» вручную.','Open the Shortcuts app manually.'))}
    }
    copy.onclick=async()=>{
      tick()
      const text=phrase.textContent
      if(!text||closed)return
      let message
      try{
        await window.navigator.clipboard.writeText(text)
        message=t('Фраза скопирована. Передайте её Siri.','Phrase copied. Ask Siri to set the alarm.')
      }catch{message=t('Нажмите и удерживайте фразу, затем выберите «Скопировать».','Touch and hold the phrase, then choose Copy.')}
      if(closed||text!==phrase.textContent)return
      copied.textContent=message
      copied.hidden=false
    }
  }
  async function runShortcut(markReady){
    tick()
    if(closed||!plan||submit.disabled||(!configured&&!markReady))return
    if(received&&!accepted&&!(await acceptDelivery()))return
    const link=shortcutFor(plan.target)
    if(!link)return
    if(markReady){
      configured=true
      try{window.localStorage.setItem(shortcutKey,'1')}catch{}
      setupState()
    }
    handoff=+plan.target
    shortcutReturns.set(window,{at:handoff,zone,setup:false})
    submit.disabled=ready.disabled=true
    if(linkButton)linkButton.disabled=true
    report(checkClock)
    try{openShortcut(link)}
    catch{report(t('Не удалось открыть «Команды». Проверьте имя Pulse Alarm и настройте команду заново.','Could not open Shortcuts. Check the Pulse Alarm name and reset setup.'))}
  }
  if(kit&&offer){
    panel.classList.add('return-alarm')
    help.textContent=t('Проверьте адрес в окне iOS. На первом подключении запомните код сверки.','Check the site address in the iOS prompt. Remember the first connection code.')
  }
  const linkButton=get('alarm-linked')
  let linking=false,accepted=false
  // An addressed Clock handoff must first be claimed by this installation.
  // If a network round trip consumed the user gesture, keep the same draft
  // ready for one synchronous tap. No handoff counts as a verified alarm.
  async function acceptDelivery(){
    if(linking||closed||!plan)return false
    const at=+plan.target
    linking=true
    busy(true)
    report(t('Проверяю получателя…','Checking the destination…'))
    try{
      if(await received()===false)throw Error()
      accepted=true
    }catch{
      if(!closed)report(t('Не удалось принять запрос. Проверьте привязку и соединение.','Unable to receive the request. Check your device link and connection.'))
      return false
    }finally{
      linking=false
      if(!closed){busy(false);tick()}
    }
    if(closed||!plan||+plan.target!==at||!panel.isConnected||document.hidden)return false
    if(window.navigator.userActivation?.isActive===false){
      report(t('Запрос принят. Для перехода в приложение нажмите кнопку ещё раз.','Request received. Tap again to switch to the app.'))
      return false
    }
    return true
  }
  if(linkButton)linkButton.onclick=async()=>{
    tick()
    if(closed||!plan||plan.repeated||linking||linkButton.disabled)return
    const at=+plan.target
    linking=true
    linkButton.disabled=true
    busy(true)
    try{
      await linked(at,text=>{if(!closed&&plan&&+plan.target===at)report(text)},()=>!closed&&plan&&+plan.target===at)
    }finally{
      linking=false
      if(!closed){busy(false);tick()}
    }
  }
  function busy(value){
    for(const input of [field,day,calendar,list,installed,...offsets])input.disabled=value||!!offer&&input!==list
    submit.disabled=value
  }
  function problem(message) {
    plan = null
    if(linkButton)linkButton.disabled=true
    installed.hidden=true
    if(safari){ready.disabled=true;get('shortcut-target').textContent='';siriText('')}
    clearTimeout(timer)
    warning.hidden = false
    warning.textContent = message
    submit.disabled = true
    display.textContent = '—'
    display.removeAttribute('aria-label')
    date.textContent = t('Проверьте время', 'Check the time')
    note.hidden = true
    report('')
  }
  function wakeTime() {
    return formattedTime(plan.target)
  }
  function dateText() {
    return formattedDate(plan.target)
  }
  function actions(now) {
    const at=+plan.target
    const saved=confirmed.has(at)
    if(linkButton)linkButton.disabled=linking||!!plan.repeated||handoff===at
    let reason=''
    if(kit) {
      submit.textContent=saved?t('Будильник установлен','Alarm scheduled'):t('Установить в iOS','Set iOS alarm')
      if(plan.repeated)reason=plan.manual
      if(offer){
        if(at!==offer.at)reason=t('Для поправки вернитесь к задаче в браузере и откройте Pulse снова.','Make your correction in the browser task and reopen Pulse.')
        else if(!reason){
          submit.textContent=saved?t('Проверить и сообщить','Verify and report'):t('Установить и сообщить','Set and report')
        }
      }
    } else if(safari) {
      get('shortcut-target').textContent=date.textContent
      updateSiri(now)
      if(plan.repeated)reason=plan.manual
      else if(!shortcutFor(plan.target,now))reason=at-now<60000
        ?t('Осталось меньше минуты. Задайте более позднее время.','Less than a minute left. Choose a later time.')
        :t('«Часы» принимают только ближайшее время. На эту дату команда может прозвонить в другой день.','Clock accepts only the next occurrence of a time. The shortcut could ring on the wrong day.')
    } else if(android) {
      submit.textContent=plan.manual?t('Открыть «Часы»','Open Clock'):t('Передать в «Часы»','Send to Clock')
    }
    const message=[plan.rounded&&t('Время подъёма округлено вверх до минуты.', 'Wake-up time rounded up to the next minute.'),
      plan.shift&&t('В расчёте учтён перевод часов.', 'The countdown takes the clock change into account.'),
      reason||(!kit&&!safari&&plan.manual)].filter(Boolean).join(' ')
    if(note.textContent!==message)note.textContent=message
    note.hidden=!message
    submit.disabled=!!(reason||(saved&&!offer)||linking||pending||handoff===at)
    installed.hidden=!transfer(now)
    if(safari)ready.disabled=submit.disabled
  }
  function transfer(now){
    if(!canTransfer||closed||!plan||plan.repeated||+plan.target<=now)return null
    const days=(localDay(plan.target)-localDay(now))/86400000
    if(days!==0&&days!==1)return null
    return {day:days===0?'today':'tomorrow',time:plan.time}
  }
  installed.onclick=async()=>{
    if(closed||installed.hidden||installed.disabled||linking)return
    tick()
    if(!plan||!transfer(new Date()))return
    if(received&&!accepted&&!(await acceptDelivery()))return
    const payload=transfer(new Date())
    if(!payload||!panel.isConnected)return
    report(t('Проверьте дату и подтвердите установку в приложении Pulse. Браузер не видит результат. Если переход заблокирован, нажмите кнопку ещё раз.','Check the date and confirm in Pulse. The browser cannot verify the result. If the browser blocked the switch, tap again.'))
    try{openInstalled(payload)}catch{
      report(t('Не удалось открыть приложение. Проверьте будильник вручную.','Could not open the app. Check your alarm manually.'))
    }
  }
  function tick(announce=false) {
    clearTimeout(timer)
    if(!plan||closed)return
    const now=new Date(),ms=+plan.target-now
    if(ms<=0)return problem(t('Выбранное время прошло. Укажите новое время.', 'That time has passed. Choose another time.'))
    if(zone!==Intl.DateTimeFormat().resolvedOptions().timeZone||plan.time!==localClock(plan.target))
      return problem(t('Часовой пояс изменился. Укажите время заново.', 'Your time zone changed. Choose the time again.'))
    const days=(localDay(plan.target)-localDay(now))/86400000
    const when=relativeDay(plan.target,now)
    const duration=sleepDuration(ms)
    display.textContent=duration.digits
    display.setAttribute('aria-label',duration.spoken)
    display.classList.toggle('long',duration.digits.length>8)
    const time=wakeTime()
    const today=isoDay(now)
    if(lastDate!==today){
      // A preview which straddles midnight keeps its original target.
      if(lastDate&&day.value==='tomorrow '&&days===0)day.value='today '
      lastDate=today
      calendar.min=today
    }
    const calendarText=[when,dateText()].filter(Boolean).join(', ')
    date.textContent=confirmed.has(+plan.target)?calendarText:calendarText+' · '+time
    actions(now)
    if(announce&&confirmed.has(+plan.target))say?.(confirmation())
    else if(announce)say?.(t(
      'Подъём '+dateText()+' в '+time+'. На сон '+duration.spoken+'. '+(kit?'Подтвердите установку в iOS.':android?'Проверьте время перед передачей в Часы.':'Проверьте будильник в Часах.'),
      'Wake up on '+dateText()+' at '+time+'. You have '+duration.spoken+' to sleep. '+(kit?'Confirm the iOS alarm.':android?'Check the time before sending it to Clock.':'Check your alarm in Clock.')
    ))
    timer=setTimeout(tick,ms%1000||1000)
  }
  function preview(request,announce=false) {
    if(pending||linking||closed)return
    if(safari)shortcutReturns.delete(window)
    if(!request)return problem(t('Укажите время подъёма.', 'Choose a wake-up time.'))
    try{
      zone=Intl.DateTimeFormat().resolvedOptions().timeZone
      plan=resolveAlarm(request)
      plan.rounded=request.startsWith('+')
      field.value=plan.time
      calendar.value=isoDay(plan.target)
      day.value=plan.fixed?'date':request.startsWith('tomorrow')?'tomorrow ':request.startsWith('today')?'today ':''
      calendarRow.hidden=day.value!=='date'
      warning.hidden=true
      if(handoff===+plan.target)report(checkClock)
      else if(confirmed.has(+plan.target))report(confirmation(),true)
      else report(previewOnly)
      tick(announce)
    }catch(error){problem(error.message)}
  }
  field.oninput=day.onchange=calendar.onchange=()=>{
    calendarRow.hidden=day.value!=='date'
    const prefix=day.value==='date'?calendar.value+' ':day.value
    preview(field.value&&prefix+field.value)
  }
  for(const button of offsets)button.onclick=()=>preview('+'+Number(button.dataset.hours)*60,true)
  function confirmation(){
    return t('iOS подтвердила будильник на ','iOS scheduled an alarm for ')+dateText()+' · '+wakeTime()
  }
  function finish(result) {
    if(closed||!pending||pending.id!==result?.id||pending.at!==result.at)return
    clearTimeout(timeout)
    pending=null
    busy(false)
    if(!plan||+plan.target!==result.at)return
    const ok=result.status==='scheduled'
    if(ok){
      observer?.invalidate()
      confirmed.add(result.at)
    }
    tick()
    if(!plan)return
    if(ok){
      const answer=confirmation()
      report(answer,true)
      say?.(answer+t('. На сон осталось ','. Time left to sleep is ')+display.getAttribute('aria-label')+'.')
      panel.scrollIntoView?.({block:'start'})
      return
    }
    const errors={
      denied:t('Нет разрешения. Разрешите будильники для Pulse в настройках iOS.','Allow alarms for Pulse in iOS Settings.'),
      cancelled:t('Установка отменена.','Cancelled.'),
      stale:t('Время изменилось. Проверьте дату и время заново.','Time changed. Review the date and time again.')
    }
    report(Object.hasOwn(errors,result.status)?errors[result.status]:uncertain)
  }
  const receive=event=>finish(event.detail)
  function removed(event){
    if(closed||!Number.isSafeInteger(event.detail?.at))return
    observer?.invalidate()
    confirmed.delete(event.detail.at)
    if(plan&&+plan.target===event.detail.at){report(t('Будильник отменён.','Alarm cancelled.'));tick()}
  }
  function review(){
    tick()
    if(!plan)return warning.textContent
    if((androidWeb&&!installed.hidden)||(linkButton&&!linkButton.disabled)){
      const button=linkButton||installed
      return t('Для перехода нажмите «','To continue, tap “')+button.textContent+t('».','”.')
    }
    if(submit.disabled)return note.textContent||status.textContent
    if(kit){
      observer?.invalidate()
      pending={id:requestID(),at:+plan.target,...(offer?{ticket:offer.ticket}:{})}
      busy(true)
      report(t('Ожидаю подтверждения iOS…','Waiting for iOS confirmation…'))
      const request=pending
      timeout=setTimeout(()=>finish({...request,status:'failed'}),90000)
      try{native.pulseSetAlarm.postMessage(request)}catch{finish({...request,status:'failed'})}
      return ''
    }
    if(!android||plan.manual)return safari
      ? t('Проверьте время и нажмите «','Review the time and tap “')+submit.textContent+t('».','”.')
      : t('Установите будильник в «Часах» вручную.','Set the alarm manually in the Clock app.')
    try{
      bridge.setAlarm(plan.target.getHours(),plan.target.getMinutes(),+plan.target)
      report(androidCheck)
    }catch{
      report(androidCheck)
      return t('Откройте «Часы» на телефоне и проверьте будильник вручную.','Open Clock on your phone and check the alarm manually.')
    }
    return ''
  }
  submit.onclick=()=>{
    tick()
    if(!plan||submit.disabled)return
    if(safari)return configured?runShortcut(false):showSetup()
    if(android&&plan.manual){
      report(androidCheck)
      try{bridge.showAlarms()}catch{notify(androidCheck)}
      return
    }
    const message=review()
    if(message)notify(message)
  }
  if(kit){
    window.addEventListener('pulse-alarm',receive)
    window.addEventListener('pulse-alarm-removed',removed)
  }
  let initial=value===null?null:String(value||'').trim()
  const returning=safari&&initial===''&&shortcutReturns.get(window)
  if(safari)shortcutReturns.delete(window)
  if(returning){
    const target=new Date(returning.at)
    initial=isoDay(target)+' '+localClock(target)
    if(!returning.setup){
      handoff=returning.at
      configured=true
      setupState()
    }
  }
  if(initial){
    try{validateAlarm(initial)}
    catch{
      try{initial=(parseAlarm(initial)||parseAlarm(t('Будильник ','Alarm ')+initial)).value}
      catch{initial=null}
    }
  }
  if(initial===null)problem(invalidTime)
  else{
    const seed=initial||'07:00'
    if(!seed.startsWith('+')){
      field.value=seed.slice(-5)
      day.value=seed.slice(0,-5)
      if(/^\d{4}-/.test(seed)){
        day.value='date'
        calendarRow.hidden=false
        calendar.value=seed.slice(0,10)
      }
    }
    if(returning&&returning.zone!==Intl.DateTimeFormat().resolvedOptions().timeZone){
      problem(t('Часовой пояс изменился. Укажите время заново.','Your time zone changed. Choose the time again.'))
    }else{
      preview(seed,Boolean(initial)&&!returning)
      if(returning?.setup&&plan)setup.open=true
    }
  }
  if(kit&&offer)for(const input of [field,day,calendar,...offsets])input.disabled=true
  const observer=kit?observeScheduled(requestID,set=>{
    if(closed||pending)return
    const wasSaved=plan&&confirmed.has(+plan.target)
    confirmed=set||new Set()
    if(!plan)return
    const saved=confirmed.has(+plan.target)
    if(saved===wasSaved)return
    tick()
    if(!plan)return
    if(saved)report(confirmation(),true)
    else report(set?t('Этого времени больше нет в списке будильников Pulse.','This time is no longer listed in Pulse alarms.'):uncertain)
  }):null
  const cleanup=()=>{
    closed=true
    observer?.close()
    clearTimeout(timer)
    clearTimeout(timeout)
    window.removeEventListener('pulse-alarm',receive)
    window.removeEventListener('pulse-alarm-removed',removed)
    panel.remove()
  }
  cleanup.read=()=>{
    tick()
    if(!plan)return warning.textContent
    const duration=display.getAttribute('aria-label')
    return t('До '+plan.time+' осталось '+duration,duration+' left until '+wakeTime())
  }
  cleanup.requestReview=review
  cleanup.shift=delta=>{
    if(offer)return t('Исправьте время в браузере Pulse и снова откройте приложение.','Edit the time in the Pulse browser tab and reopen the app.')
    if(closed||pending||linking||!plan||handoff===+plan.target||confirmed.has(+plan.target))
      return t('Можно сдвинуть только черновик. Проверьте уже установленные сигналы.','Only a pending draft can move. Check any scheduled alarms.')
    if(zone!==Intl.DateTimeFormat().resolvedOptions().timeZone)
      return t('Часовой пояс изменился. Укажите время заново.','Time zone changed. Choose a new time.')
    const value=shiftedAlarm(+plan.target,delta)
    preview(value)
    return t('Черновик. Подъём ','Draft. Wake up on ')+dateText()+' · '+wakeTime()+'. '+cleanup.read()
  }
  return cleanup
}
