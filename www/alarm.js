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

function absolute(input) {
  let day = '', period = ''
  const words = []
  for (const word of input.replace(/^(?:на|во?|к) /, '').split(' ')) {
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

function englishTime(text) {
  let day = '', period = ''
  const words = []
  text = text.replace(/\bin the (morning|afternoon|evening)\b/g, '$1')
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
  if (!/^(?:at |today |tomorrow |tonight |half past |(?:a )?quarter |noon$|midnight$)| (?:am|pm|morning|afternoon|evening|tonight|today|tomorrow|o'clock)$/.test(text)) return null
  try { return englishTime(text) } catch { return null }
}

export function validateAlarm(value) {
  if (typeof value !== 'string' || (value !== '' &&
      !/^(?:(?:today|tomorrow) )?(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) &&
      !(/^\+[1-9]\d{0,3}$/.test(value) && Number(value) <= 1439))) fail()
  return value
}

export function parseAlarm(text) {
  if (typeof text !== 'string' || text.length > 300) return null
  let phrase = text.trim().toLowerCase().replace(/ё/g, 'е').replace(/[.!?]+$/, '')
    .replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim()
  for (let n = 0; n < 4; n++) {
    phrase = stripName(phrase).replace(/^(?:(?:hey )?(?:iskra|pulse)[ :—-]+|please )/, '')
    phrase = phrase.replace(/^(?:искра|точка|гала|галя|gala|galya|пожалуйста|(?:(?:в|через|с помощью) (?:приложени[ея] )?)?[«"]?(?:пульс[ае]?|pulse)[»"]?)[ :—-]+(?:и )?/, '')
  }
  phrase = phrase.replace(/ пожалуйста(?= |$)/g, '')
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
    if (!/^(?:(?:во? |на )?\d{1,2}:\d{2}|.+ (?:утра|вечера|ночи|дня))$/.test(time)) return null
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
  let target
  if (value.startsWith('+')) {
    // AlarmClock accepts whole minutes. Round up so we never cut the requested sleep short.
    target = new Date((Math.ceil(+now / 60000) + Number(value)) * 60000)
  } else {
    const time = value.slice(-5) || '07:00'
    const [hour, minute] = time.split(':').map(Number)
    const passed = time <= localClock(now)
    if (value.startsWith('today') && passed) fail(t('Это время сегодня уже прошло. Выберите более позднее время или завтра.', 'That time has already passed today. Choose a later time or select tomorrow.'))
    const offset = Number(passed || value.startsWith('tomorrow'))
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
  return {target, time, days, manual, shift:target.getTimezoneOffset() !== now.getTimezoneOffset()}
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

export function mountAlarm(root, value, {back,notify,say}) {
  const bridge = window.PulseAndroid
  const android = typeof bridge?.setAlarm === 'function'
  const panel = document.createElement('section')
  panel.className = 'sleep'
  panel.innerHTML = `
    <button type="button" class="quiet" id="alarm-back">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg> ${t('Назад', 'Back')}
    </button>
    <h1>${t('Будильник', 'Alarm')}</h1>
    <div class="sleep-face">
      <svg viewBox="0 0 260 40" fill="none" aria-hidden="true">
        <defs><linearGradient id="sleep-sky"><stop stop-color="#9f88ff" stop-opacity="0"/><stop offset=".35" stop-color="#9f88ff"/><stop offset=".65" stop-color="#74f6e5"/><stop offset="1" stop-color="#74f6e5" stop-opacity="0"/></linearGradient></defs>
        <path stroke="url(#sleep-sky)" stroke-width="1.4" d="M0 34Q55 21 104 22 M156 22Q205 21 260 34"/>
        <path fill="#ade7ff" d="M137 6a14 14 0 1 0 7 17 13 13 0 0 1-7-17Z"/>
        <path stroke="#b09bff" stroke-width="2" d="M151 7v8m-4-4h8"/>
      </svg>
      <span>${t('На сон, если лечь сейчас', 'Sleep time if you go to bed now')}</span>
      <div role="timer" aria-live="off" id="sleep-time">—</div>
      <div id="sleep-date"></div>
    </div>
    <div class="sleep-fields">
      <label>${t('Подъём в', 'Wake-up time')}<input id="alarm-time" type="time" required step="60" lang="${lang}"></label>
      <label>${t('День', 'Day')}<select id="alarm-day"><option value="">${t('Ближайший', 'Next')}</option><option value="today ">${t('Сегодня', 'Today')}</option><option value="tomorrow ">${t('Завтра', 'Tomorrow')}</option></select></label>
    </div>
    <div class="sleep-offsets" aria-label="${t('Сколько спать', 'Hours of sleep')}">${[6,7,8,9].map(n => '<button data-hours="' + n + '" type="button">+'+n+' '+t('ч','h')+'</button>').join('')}</div>
    <p id="sleep-note" class="fine"></p>
    <p id="sleep-error" class="warning" role="alert" hidden></p>
    <button type="button" class="primary" id="alarm-set" hidden>${t('Передать в «Часы»', 'Send to Clock')}</button>
    <p class="fine" id="alarm-help"></p>
    <p class="fine">${t('Скажите «Разбуди меня в семь утра» или «Будильник через восемь часов».', 'Say “Wake me up at seven in the morning” or “Set an alarm in eight hours”.')}</p>`
  root.replaceChildren(panel)
  const get = id => panel.querySelector('#' + id)
  const field = get('alarm-time'), day = get('alarm-day'), submit = get('alarm-set')
  const note = get('sleep-note'), warning = get('sleep-error'), display = get('sleep-time'), date = get('sleep-date')
  get('alarm-back').onclick = back
  submit.hidden = !android
  get('alarm-help').textContent = android
    ? t('Скажите «Передай в Часы» или нажмите кнопку. После подтверждения Android может сразу включить будильник. Проверьте дату, звук и включение в «Часах».', 'Say “Send to Clock” or tap the button. Android may turn the alarm on as soon as you confirm. Check the date, sound and alarm switch in Clock.')
    : t('Здесь доступен только расчёт. Установите будильник в «Часах» телефона.', 'This preview only shows how much time you have. Set the alarm in the Clock app on your phone.')
  let plan, timer, zone
  function problem(message) {
    plan = null
    clearTimeout(timer)
    warning.hidden = false
    warning.textContent = message
    submit.disabled = true
    display.textContent = '—'
    display.removeAttribute('aria-label')
    date.textContent = t('Проверьте время', 'Check the time')
    note.hidden = true
  }
  function wakeTime() {
    return isEN ? plan.target.toLocaleTimeString(locale, {hour:'numeric', minute:'2-digit'}) : plan.time
  }
  function tick(announce = false) {
    clearTimeout(timer)
    if (!plan) return
    const now = new Date()
    const ms = +plan.target - now
    if (ms <= 0) return problem(t('Выбранное время прошло. Укажите новое время.', 'That time has passed. Choose another time.'))
    if (zone !== Intl.DateTimeFormat().resolvedOptions().timeZone || plan.time !== localClock(plan.target))
      return problem(t('Часовой пояс изменился. Укажите время заново.', 'Your time zone changed. Choose the time again.'))
    const days = (localDay(plan.target) - localDay(now)) / 86400000
    const when = t(['Сегодня','Завтра','Послезавтра'], ['Today','Tomorrow','The day after tomorrow'])[days] || ''
    const label = plan.target.toLocaleDateString(locale, {day:'numeric', month:'long'})
    const duration = sleepDuration(ms)
    display.textContent = duration.digits
    display.setAttribute('aria-label', duration.spoken)
    const time = wakeTime()
    date.textContent = [when, label].filter(Boolean).join(', ') + ' · ' + time
    if (announce) say?.(t(
      'Подъём ' + when.toLowerCase() + ' в ' + time + '. На сон ' + duration.spoken +
        (android ? '. Проверьте время перед передачей в Часы.' : '. Установите будильник в Часах.'),
      'Wake up ' + when.toLowerCase() + ' at ' + time + '. You have ' + duration.spoken + ' to sleep.' +
        (android ? ' Check the time before sending it to Clock.' : ' Set the alarm in the Clock app.')
    ))
    timer = setTimeout(tick, ms % 1000 || 1000)
  }
  function preview(request, announce = false) {
    if (!request) return problem(t('Укажите время подъёма.', 'Choose a wake-up time.'))
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone
      plan = resolveAlarm(request)
      field.value = plan.time
      day.value = request.startsWith('tomorrow') ? 'tomorrow ' : request.startsWith('today') ? 'today ' : ''
      warning.hidden = true
      note.textContent = [request.startsWith('+') && t('Время подъёма округлено вверх до минуты.', 'Wake-up time rounded up to the next minute.'),
        plan.shift && t('В расчёте учтён перевод часов.', 'The countdown takes the clock change into account.'),plan.manual].filter(Boolean).join(' ')
      note.hidden = !note.textContent
      submit.textContent = plan.manual ? t('Открыть «Часы»', 'Open Clock') : t('Передать в «Часы»', 'Send to Clock')
      submit.disabled = false
      tick(announce)
    } catch (error) { problem(error.message) }
  }
  field.oninput = day.onchange = () => preview(field.value && day.value + field.value)
  for (const button of panel.querySelectorAll('[data-hours]')) {
    button.onclick = () => preview('+' + Number(button.dataset.hours) * 60, true)
  }
  submit.onclick = () => {
    tick()
    if (!android || !plan) return
    try {
      if (plan.manual) bridge.showAlarms()
      else bridge.setAlarm(plan.target.getHours(), plan.target.getMinutes(), +plan.target)
    } catch { notify(t('Откройте «Часы» на телефоне и проверьте будильник вручную.', 'Open Clock on your phone and check the alarm manually.')) }
  }

  let initial = String(value || '').trim()
  if (initial) {
    try { validateAlarm(initial) }
    catch {
      try { initial = (parseAlarm(initial) || parseAlarm(t('Будильник ', 'Alarm ') + initial)).value }
      catch { initial = null }
    }
  }
  if (initial === null) problem(invalidTime)
  else {
    const seed = initial || '07:00'
    if (!seed.startsWith('+')) {
      field.value = seed.slice(-5)
      day.value = seed.slice(0,-5)
    }
    preview(seed, Boolean(initial))
  }
  const cleanup = () => { clearTimeout(timer); panel.remove() }
  cleanup.read = () => {
    tick()
    if (!plan) return warning.textContent
    const duration = display.getAttribute('aria-label')
    return t('До ' + plan.time + ' осталось ' + duration, duration + ' left until ' + wakeTime())
  }
  cleanup.requestReview = () => {
    tick()
    if (!plan) return warning.textContent
    if (!android || plan.manual) return t('Установите будильник в «Часах» вручную.', 'Set the alarm manually in the Clock app.')
    // The bridge always shows its own confirmation with the exact local date.
    // An utterance can request that dialog but cannot accept it.
    try { bridge.setAlarm(plan.target.getHours(), plan.target.getMinutes(), +plan.target) }
    catch { return t('Откройте «Часы» на телефоне и проверьте будильник вручную.', 'Open Clock on your phone and check the alarm manually.') }
    return ''
  }
  return cleanup
}
