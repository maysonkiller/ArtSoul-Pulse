// Device-independent parsing. Preserve relative requests until the user previews
// them on the phone, whose wall clock and time zone can differ from a worker's.
const invalidTime = 'Назовите время, например «в семь утра» или «через час и десять минут».'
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
  if (mins < 1 || mins > 1439) fail('Выберите интервал от одной минуты до 23 часов 59 минут.')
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
    else if (h === 12) fail('Уточните время цифрами, например 00:00 или 12:00.')
  }
  return day + clock(h, m)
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
    phrase = phrase.replace(/^(?:искра|точка|гала|галя|gala|galya|пожалуйста|(?:(?:в|через|с помощью) (?:приложени[ея] )?)?[«"]?(?:пульс[ае]?|pulse)[»"]?)[ :—-]+(?:и )?/, '')
  }
  phrase = phrase.replace(/ пожалуйста(?= |$)/g, '')
  const action = /^(?:(?:(?:поставь|поставить|заведи|завести|установи|установить|включи|создай|добавь|запусти|настрой|открой|покажи|включить|поменяй|перенеси) (?:мне )?)?будильник(?: мне)?|(?:разбуди|буди|подними)(?: меня)?|хочу (?:проснуться|встать)|(?:сколько (?:мне )?(?:осталось )?(?:поспать|спать|(?:времени )?до будильника))|(?:set )?(?:an )?alarm)(?=[ :]|$)[ :]*(?:at )?/.exec(phrase)
  if (action) {
    phrase = phrase.slice(action[0].length)
    if (!phrase && action[0].startsWith('сколько')) fail('Чтобы посчитать время на сон, укажите время подъёма. Pulse не читает будильники в «Часах».')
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
    if (value.startsWith('today') && passed) fail('Это время сегодня уже прошло. Выберите более позднее время или завтра.')
    const offset = Number(passed || value.startsWith('tomorrow'))
    target = localDate(now, offset, hour, minute)
    // Date silently moves nonexistent local times into the next hour on spring-forward days.
    if (localClock(target) !== time || localDay(target) !== localDay(now) + offset * 86400000)
      fail('При переводе часов это время пропускается. Выберите другое время.')
  }
  const time = localClock(target)
  const days = (localDay(target) - localDay(now)) / 86400000
  const repeated = repeatedHour(target)
  const manual = repeated ? 'При переводе часов это время повторится дважды. Проверьте нужный час вручную.'
    : days !== Number(time <= localClock(now)) ? 'Для этой даты укажите день вручную в «Часах».'
    : ''
  return {target, time, days, manual, shift:target.getTimezoneOffset() !== now.getTimezoneOffset()}
}

function units(n, forms) {
  const x = n % 10, y = n % 100
  return n + ' ' + forms[(y >= 11 && y <= 14) ? 2 : x === 1 ? 0 : (x >= 2 && x <= 4) ? 1 : 2]
}

export function sleepDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60
  const spoken = [h && units(h,['час','часа','часов']),m && units(m,['минута','минуты','минут']),
    (s || !total) && units(s,['секунда','секунды','секунд'])].filter(Boolean).join(' ')
  return {digits:clock(h,m) + ':' + two(s), spoken}
}

export function mountAlarm(root, value, {back,notify,say}) {
  const bridge = window.PulseAndroid
  const android = typeof bridge?.setAlarm === 'function'
  const panel = document.createElement('section')
  panel.className = 'sleep'
  panel.innerHTML = `
    <button type="button" class="quiet" id="alarm-back">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg> Назад
    </button>
    <h1>Будильник</h1>
    <div class="sleep-face">
      <svg viewBox="0 0 260 40" fill="none" aria-hidden="true">
        <defs><linearGradient id="sleep-sky"><stop stop-color="#9f88ff" stop-opacity="0"/><stop offset=".35" stop-color="#9f88ff"/><stop offset=".65" stop-color="#74f6e5"/><stop offset="1" stop-color="#74f6e5" stop-opacity="0"/></linearGradient></defs>
        <path stroke="url(#sleep-sky)" stroke-width="1.4" d="M0 34Q55 21 104 22 M156 22Q205 21 260 34"/>
        <path fill="#ade7ff" d="M137 6a14 14 0 1 0 7 17 13 13 0 0 1-7-17Z"/>
        <path stroke="#b09bff" stroke-width="2" d="M151 7v8m-4-4h8"/>
      </svg>
      <span>На сон, если лечь сейчас</span>
      <div role="timer" aria-live="off" id="sleep-time">—</div>
      <div id="sleep-date"></div>
    </div>
    <div class="sleep-fields">
      <label>Подъём в<input id="alarm-time" type="time" required step="60" lang="ru"></label>
      <label>День<select id="alarm-day"><option value="">Ближайший</option><option value="today ">Сегодня</option><option value="tomorrow ">Завтра</option></select></label>
    </div>
    <div class="sleep-offsets" aria-label="Сколько спать">${[6,7,8,9].map(n => '<button data-hours="' + n + '" type="button">+'+n+' ч</button>').join('')}</div>
    <p id="sleep-note" class="fine"></p>
    <p id="sleep-error" class="warning" role="alert" hidden></p>
    <button type="button" class="primary" id="alarm-set" hidden>Передать в «Часы»</button>
    <p class="fine" id="alarm-help"></p>
    <p class="fine">Скажите «Разбуди меня в семь утра» или «Будильник через восемь часов».</p>`
  root.replaceChildren(panel)
  const get = id => panel.querySelector('#' + id)
  const field = get('alarm-time'), day = get('alarm-day'), submit = get('alarm-set')
  const note = get('sleep-note'), warning = get('sleep-error'), display = get('sleep-time'), date = get('sleep-date')
  get('alarm-back').onclick = back
  submit.hidden = !android
  get('alarm-help').textContent = android
    ? 'Скажите «Передай в Часы» или нажмите кнопку. После подтверждения Android может сразу включить будильник. Проверьте дату, звук и включение в «Часах».'
    : 'Здесь доступен только расчёт. Установите будильник в «Часах» телефона.'
  let plan, timer, zone
  function problem(message) {
    plan = null
    clearTimeout(timer)
    warning.hidden = false
    warning.textContent = message
    submit.disabled = true
    display.textContent = '—'
    date.textContent = 'Проверьте время'
    note.hidden = true
  }
  function tick(announce = false) {
    clearTimeout(timer)
    if (!plan) return
    const now = new Date()
    const ms = +plan.target - now
    if (ms <= 0) return problem('Выбранное время прошло. Укажите новое время.')
    if (zone !== Intl.DateTimeFormat().resolvedOptions().timeZone || plan.time !== localClock(plan.target))
      return problem('Часовой пояс изменился. Укажите время заново.')
    const days = (localDay(plan.target) - localDay(now)) / 86400000
    const when = ['Сегодня','Завтра','Послезавтра'][days] || ''
    const label = plan.target.toLocaleDateString('ru-RU', {day:'numeric', month:'long'})
    const duration = sleepDuration(ms)
    display.textContent = duration.digits
    display.setAttribute('aria-label', duration.spoken)
    date.textContent = [when, label].filter(Boolean).join(', ') + ' · ' + plan.time
    if (announce) say?.('Подъём ' + when.toLowerCase() + ' в ' + plan.time + '. На сон ' + duration.spoken +
      (android ? '. Проверьте время перед передачей в Часы.' : '. Установите будильник в Часах.'))
    timer = setTimeout(tick, ms % 1000 || 1000)
  }
  function preview(request, announce = false) {
    if (!request) return problem('Укажите время подъёма.')
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone
      plan = resolveAlarm(request)
      field.value = plan.time
      day.value = request.startsWith('tomorrow') ? 'tomorrow ' : request.startsWith('today') ? 'today ' : ''
      warning.hidden = true
      note.textContent = [request.startsWith('+') && 'Время подъёма округлено вверх до минуты.',
        plan.shift && 'В расчёте учтён перевод часов.',plan.manual].filter(Boolean).join(' ')
      note.hidden = !note.textContent
      submit.textContent = plan.manual ? 'Открыть «Часы»' : 'Передать в «Часы»'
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
    } catch { notify('Откройте «Часы» на телефоне и проверьте будильник вручную.') }
  }

  let initial = String(value || '').trim()
  if (initial) {
    try { validateAlarm(initial) }
    catch {
      try { initial = (parseAlarm(initial) || parseAlarm('Будильник ' + initial)).value }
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
    return plan ? 'До ' + plan.time + ' осталось ' + display.getAttribute('aria-label') : warning.textContent
  }
  cleanup.requestReview = () => {
    tick()
    if (!plan) return warning.textContent
    if (!android || plan.manual) return 'Установите будильник в «Часах» вручную.'
    // The bridge always shows its own confirmation with the exact local date.
    // An utterance can request that dialog but cannot accept it.
    bridge.setAlarm(plan.target.getHours(), plan.target.getMinutes(), +plan.target)
    return ''
  }
  return cleanup
}
