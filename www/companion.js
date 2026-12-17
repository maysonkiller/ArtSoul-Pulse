import {guard, interpret, labels, screenFor} from './core.js'
import {icon} from './ui.js'

const tips = [
  'Выберите цвет и за пять минут найдите вокруг пять его оттенков. Снимите их крупным планом. Получится своя палитра дня.',
  'Запишите три звука за окном. Попробуйте придумать начало истории, в которой слышны все три.',
  'Возьмите обычную чашку и нарисуйте её одной непрерывной линией. Затем повторите рисунок другой рукой.'
]
const music = {
  'расслабиться': ['тихий джаз', 'акустическая гитара'],
  'сосредоточиться': ['лоу-фай без слов', 'фортепианный минимализм'],
  'взбодриться': ['солнечный фанк', 'танцевальный соул']
}
const help = 'Могу подсказать время, предложить идею или подготовить команду. Скажите «Погода в Казани», «Поставь будильник на 7 утра» или «Заметка, купить краски». Проверить и продолжить можно только на экране.'
const screens = {clock:'Журнал', home:'Главная', inbox:'Входящие', shield:'Настройки', help:'Примеры команд'}
const internal = {
  'заблокируй пульс':'Заблокировать Pulse',
  'включи озвучивание':'Включить озвучивание',
  'выключи озвучивание':'Выключить озвучивание'
}
const ask = [
  [/^(?:позвони|набери)$/, 'Кому позвонить? Назовите имя или номер.', 'позвони '],
  [/^(?:какая )?погода$/, 'Для какого города поискать прогноз?', 'погода в '],
  [/^(?:заметка|создай заметку|запиши|запомни)$/, 'Что записать в заметку?', 'заметка: '],
  [/^(?:переведи|переведи на английский)$/, 'Какую фразу перевести на английский?', 'переведи '],
  [/^(?:(?:поставь|заведи|установи)(?: мне)? будильник|разбуди меня)$/, 'Во сколько хотите проснуться?', 'будильник ']
]

const normalize = text => text.trim().toLowerCase().replace(/ё/g, 'е')
  .replace(/[.!?…]+$/, '').replace(/\s+/g, ' ').trim()

function taskFor(text) {
  const cmd = normalize(text).replace(/^(?:(?:галя|точка)[, ]+)?(?:(?:через )?(?:пульс|pulse)[, ]+)?/, '')
  if (Object.hasOwn(internal, cmd)) return {text, title:internal[cmd], value:''}
  const screen = screenFor(text)
  if (screen) return {text, title:screens[screen] || labels[screen], value:''}
  const {kind, value} = interpret(text)
  const detail = kind !== 'alarm' ? value : value.startsWith('+') ? 'Через ' + Number(value) + ' мин.'
    : value.replace('tomorrow ', 'Завтра в ').replace('today ', 'Сегодня в ')
  return {text, title:labels[kind], value:detail}
}

// Only the user's words or locally defined templates may enter the command parser.
// The model is downstream of this function and can only supply plain reply text.
export function createDialogue() {
  let name = '', last = '', context = '', index = 0, offer = ''
  return (input, {now = new Date(), useModel = false, previousAnswer} = {}) => {
    guard(input)
    const raw = input.trim().replace(/^искра[\s,:—!.-]+/iu, '').trim()
    const q = normalize(raw)
    const pending = offer, previous = context
    context = offer = ''
    const reply = (answer, topic = '', suggestion = '') => {
      last = answer
      context = topic
      offer = suggestion
      return {answer}
    }
    const preview = task => {
      last = ''
      return {answer:'Проверьте команду и нажмите на неё, чтобы продолжить.', task}
    }
    if (/^(?:стоп|хватит|отмена|отмени|остановись|замолчи|тише|заверши(?:ть)? (?:диалог|разговор)|выключи микрофон)$/.test(q)) {
      return {answer:'Остановилась. Микрофон выключен.', end:true, silent:true}
    }
    if (/^(?:пока|до встречи|до свидания|спокойной ночи|на этом все)$/.test(q)) {
      return {answer:name ? 'До встречи, ' + name + '!' : 'До встречи!', end:true}
    }
    if (/^(?:нет|не надо|не нужно|не хочу|давай потом)$/.test(q)) return reply('Хорошо. О чём поговорим?')
    const yes = /^(?:да|давай|конечно|хочу|попробуем|ага|хорошо|поищи|найди)$/.test(q)
    if (pending && yes) return preview(taskFor(pending))
    for (const [pattern, prompt, prefix] of ask) {
      if (pattern.test(q)) return reply(prompt, prefix)
    }
    if (q === 'помощь') return reply(help)
    if (screenFor(raw) === 'companion') return reply('Я на связи. О чём хочется поговорить?')
    if (previous === 'будильник ' && /^(?:\d|в |на |завтра |сегодня |через |семь|восемь)/.test(q)) {
      try { return preview(taskFor(previous + raw)) } catch (error) { return reply(error.message, previous) }
    }

    let problem
    try { return preview(taskFor(raw)) } catch (error) { problem = error.message }

    const named = /^(?:(?:привет|здравствуй)[ ,!]+)?(?:меня зовут|мое имя|зови меня|называй меня)\s+([\p{L}][\p{L}'’-]{0,40})$/u.exec(q)
    if (named) {
      // Preserve the spelling the person typed, including ё.
      const word = raw.replace(/[.!?…]+$/, '').trim().split(/\s+/).pop()
      name = word[0].toUpperCase() + word.slice(1)
      return reply('Приятно познакомиться, ' + name + '! Буду помнить ваше имя до конца этой беседы.')
    }
    if (/^(?:как меня зовут|помнишь,? как меня зовут|ты помнишь мое имя|кто я|что ты (?:знаешь|помнишь) обо мне)$/.test(q)) {
      return reply(name ? 'Вас зовут ' + name + '.' : 'Пока не знаю вашего имени. Можете сказать «Меня зовут Саша».')
    }
    if (/^забудь (?:имя|мое имя)$/.test(q)) {
      name = ''
      return reply('Больше не буду использовать имя в разговоре.')
    }
    if (/^(?:как тебя зовут|ты кто|кто ты|ты галя|расскажи о себе|как тебя (?:называть|звать))$/.test(q)) {
      return reply('Я Искра, голосовой помощник Pulse. У меня нет доступа к вашей переписке в ChatGPT.')
    }
    if (/^(?:помощь|помоги|что (?:ты )?умеешь|что (?:ты )?можешь|как (?:это работает|ты работаешь)|какие есть команды|примеры команд)$/.test(q)) return reply(help)
    if (/^(?:(?:скажи|подскажи)[, ]+)?(?:время|который (?:сейчас )?час|сколько (?:сейчас )?(?:времени|время)|какое (?:сейчас )?время)(?: сейчас)?$/.test(q)) {
      return reply('Сейчас ' + now.toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'}) + '.', 'date')
    }
    if (/^(?:сегодняшняя дата|какая (?:сегодня )?дата|какое (?:сегодня )?число|какой (?:сегодня )?день(?: недели)?)(?: сегодня)?$/.test(q)
        || (previous === 'date' && /^(?:а )?(?:вчера|завтра|сегодня|послезавтра)$/.test(q))) {
      const day = q.split(' ').pop()
      const delta = ({вчера:-1, завтра:1, послезавтра:2})[day] || 0
      const date = new Date(now)
      date.setDate(date.getDate() + delta)
      return reply((delta ? day[0].toUpperCase() + day.slice(1) : 'Сегодня') + ' ' +
        date.toLocaleDateString('ru-RU', {weekday:'long', day:'numeric', month:'long'}) + '.', 'date')
    }

    if (/^(?:открой|открыть|позвони|набери|погода|заметка|запомни|переведи|смс|сайт|письмо|телеграм|пост|разбуди|(?:поставь |установи |заведи )?будильник)(?: |$)|^(?:https?:|\{|\+?\d)/.test(q)) {
      return reply(problem)
    }

    const again = /^(?:а )?(?:еще|еще одну|еще вариант|другой вариант|что еще|дальше|продолжай|еще идею|давай еще|другую)$/.test(q)
    if (/^(?:повтори|повтори еще раз|что ты сказала|скажи еще раз)$/.test(q)) {
      return reply(last || previousAnswer || 'С чего начнём?', previous, pending)
    }
    if (/^(?:привет|приветик|здравствуй(?:те)?|добрый (?:вечер|день)|доброе утро|искра|ты здесь|ты тут|ты меня слышишь)$/.test(q)) {
      return reply('Привет' + (name ? ', ' + name : '') + '! Я Искра. Как проходит день?', 'mood')
    }
    if (/^(?:спасибо|благодарю|большое спасибо|спасибо большое)$/.test(q)) return reply('Пожалуйста! Чем ещё помочь?')
    if (/^(?:посоветуй|подбери|предложи) музыку$|^что послушать$|^хочу (?:послушать )?музыку$/.test(q)) {
      return reply('Хочется расслабиться, сосредоточиться или взбодриться?', 'music')
    }
    const mood = Object.keys(music).find(key => q.includes(key))
    if ((previous === 'music' && mood) || (Object.hasOwn(music, previous) && (again || mood))) {
      const theme = mood || previous
      index = theme === previous ? (index + 1) % music[theme].length : 0
      const genre = music[theme][index]
      return reply('Как вам такой вариант — ' + genre + '? Подготовить поиск в YouTube Music?', theme, 'Найди ' + genre + ' в YouTube Music')
    }
    if (/^(?:подскажи |дай |предложи )?(?:идея|идею|идея на вечер|идею на вечер|идею для фото|идею для творчества|мне скучно|чем заняться|что поделать)$/.test(q)
        || previous === 'idea' && (again || yes)) {
      index = previous === 'idea' ? (index + 1) % tips.length : 0
      return reply(tips[index] + ' Предложить ещё идею?', 'idea')
    }
    if (/^(?:как (?:ты|дела|твои дела|у тебя дела|настроение)|а (?:ты|у тебя))$/.test(q)) {
      return reply('Я на связи и готова поболтать. Как ваше настроение?', 'mood')
    }
    if (previous === 'mood' && /^(?:все )?(?:хорошо|отлично|нормально|прекрасно|супер|замечательно)/.test(q)) {
      index = -1
      return reply('Рада слышать! Предложить идею для небольшого творческого перерыва?', 'idea')
    }
    if (ask.some(([, , prefix]) => prefix === previous) && !raw.endsWith('?')) {
      try { return preview(taskFor(previous + raw)) } catch (error) { return reply(error.message, previous) }
    }
    if (useModel) {
      last = ''
      return {prompt:raw}
    }
    if (/^(?:мне )?(?:плохо|грустно|тяжело|одиноко|устал|устала|я устал|я устала)/.test(q)) {
      index = -1
      return reply('Жаль, что день выдался непростым. Попробуйте сделать короткую паузу и немного размяться. Предложить спокойное занятие?', 'idea')
    }
    const lookup = /^(?:что такое|кто так(?:ой|ая|ие)|расскажи (?:о|об)) (.{1,140})$/u.exec(q)
    if (lookup) return reply('В базовом режиме я могу подготовить поиск в Википедии. Показать запрос?', 'wiki', 'Википедия ' + lookup[1])
    return reply('В базовом режиме я пока не умею отвечать на такой вопрос. Спросите «Что ты умеешь?» или попросите идею на вечер.')
  }
}

const languages = {
  expectedInputs:[{type:'text', languages:['ru']}],
  expectedOutputs:[{type:'text', languages:['ru']}]
}
const persona = 'Ты Искра, русскоязычный собеседник в Pulse. Отвечай только по-русски кратко, простыми предложениями без разметки. Ты можешь только беседовать. У тебя нет доступа к приложениям, вебу или данным телефона. Не утверждай, что выполнила действия. Не запрашивай секреты.'

function sphere() {
  // A pair of moving fans of light. No access to microphone samples is needed.
  let lines = ''
  for (let i = 0; i <= 30; i++) {
    const n = i / 30
    lines += '<path d="M-89 5 C-55 ' + (-136 + 85*n) + ' 64 ' + (-140 + 166*n) + ' 89 -5 C67 ' + (110 - 70*n) + ' -48 ' + (152 - 138*n) + ' -89 5Z"/>'
  }
  return `<span class="sk-glass">
    <svg viewBox="-110 -110 220 220" aria-hidden="true">
      <defs>
        <linearGradient id="sk-light" x1="0%" y1="8%" x2="95%" y2="68%">
          <stop stop-color="#f6bcff"/><stop offset=".45" stop-color="#9bbaff"/><stop offset=".74" stop-color="#69eeff"/><stop offset="1" stop-color="#c1fff0"/>
        </linearGradient>
        <g id="sk-fan" fill="none" stroke="url(#sk-light)" stroke-width=".76" stroke-opacity=".52">${lines}</g>
      </defs>
      <g class="sk-first"><use href="#sk-fan"/></g>
      <g class="sk-second"><use href="#sk-fan"/></g>
      <path class="sk-star" fill="white" d="M0-27Q2-2 23 0Q2 2 0 27Q-2 2-23 0Q-2-2 0-27M20-26Q21-18 28-17Q21-16 20-8Q19-16 12-17Q19-18 20-26"/>
      <g class="sk-bars" stroke="white" stroke-width="5" stroke-linecap="round">
        <path d="M-22-5v10"/><path d="M-11-15v30"/><path d="M0-21v42"/><path d="M11-14v28"/><path d="M22-6v12"/>
      </g>
    </svg>
  </span>`
}

const prompts = ['Что ты умеешь?', 'Идея на вечер', 'Что послушать?']
const states = {
  idle:['С чего начнём?', 'Сказать одну фразу'],
  listening:['Слушаю…', 'Остановить микрофон'],
  thinking:['Думаю…', 'Перебить и говорить'],
  speaking:['Говорю…', 'Перебить и говорить'],
  loading:['Загружаю модель…', 'Отменить загрузку']
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

export function mountCompanion(root, {back, notify, execute, listen, speak, stopVoice}) {
  const view = document.createElement('section')
  view.className = 'iskra'
  view.innerHTML = `
    <div class="sk-top">
      <button id="iskraBack" aria-label="Назад">${icon('back')}</button>
      <div>
        <h1>Искра</h1>
        <button id="iskraMode" aria-expanded="false" aria-controls="iskraInfo">
          <span>Базовый режим</span><svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
        </button>
      </div>
      <button id="iskraClear" aria-label="Очистить беседу" title="Очистить беседу" disabled>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7"/></svg>
      </button>
    </div>
    <div id="iskraInfo" hidden>
      <p>В базовом режиме я отвечаю по готовым сценариям. Знаю время, помню ваше имя в этой беседе и помогаю с командами Pulse.</p>
      <p id="iskraAvailability"></p>
      <button id="iskraModel" class="secondary" hidden></button>
      <label id="iskraPicker" hidden>Выбрать локальную модель GGUF
        <input type="file" accept=".gguf,application/octet-stream">
      </label>
      <button id="iskraUnload" class="secondary" hidden>Отключить модель</button>
      <p>Модель может ошибаться. Её ответы не запускают команды. Переход на другой экран Pulse очищает разговор.</p>
    </div>
    <div class="sk-center">
      <button id="iskraOrb">${sphere()}</button>
      <div id="iskraState" role="status"></div>
      <p id="iskraHint"></p>
    </div>
    <div class="sk-actions">
      <button id="iskraTalk">${icon('mic')}Сказать</button>
      <button id="iskraLive">${icon('audio')}Диалог</button>
      <button id="iskraCut">${icon('mic')}Перебить</button>
      <button id="iskraStop">${icon('stop')}Стоп</button>
    </div>
    <div id="iskraLog" role="log" aria-label="Разговор с Искрой" aria-live="polite" tabindex="0" hidden></div>
    <div id="iskraExamples">${prompts.map(title => '<button>' + title + '</button>').join('')}</div>
    <form id="iskraAsk">
      <input id="iskraText" autocomplete="off" maxlength="12000" placeholder="Напишите Искре…" aria-label="Сообщение Искре">
      <button id="iskraSend" aria-label="Отправить">${icon('up')}</button>
    </form>
    <p class="sk-privacy">${icon('shield')}<span>При выходе беседа исчезнет. Диктовку может обрабатывать внешний сервис.</span></p>`
  root.replaceChildren(view)
  const get = id => view.querySelector('#iskra' + id)
  const log = get('Log'), input = get('Text'), picker = get('Picker').querySelector('input')
  const browserModel = window.LanguageModel
  const nativeModel = !!window.PulseAndroid
  let chat = createDialogue(), model = null, fileModel = false, history = '', lastAnswer = ''
  let availability = 'unavailable'
  let phase = 'idle', live = false, closed = false, revision = 0, controller
  let atBottom = true
  log.onscroll = () => { atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 4 }
  const resize = window.ResizeObserver && new window.ResizeObserver(() => {
    if (atBottom) log.scrollTop = log.scrollHeight
  })
  resize?.observe(log)

  function mode() {
    const loading = phase === 'loading'
    const ready = availability === 'available', install = availability === 'downloadable'
    const available = ready || install || nativeModel
    get('Mode').querySelector('span').textContent = model ? 'ИИ на устройстве'
      : available ? 'Базовый · Подключить ИИ' : 'Базовый режим'
    get('Availability').textContent = model ? 'Для свободной беседы подключена локальная модель.'
      : available ? 'Для свободной беседы можно подключить модель на устройстве.' +
        (nativeModel ? ' Выберите доверенный файл GGUF размером до 512 МБ. Файл остаётся на телефоне.' : '')
      : availability === 'downloading' ? 'Браузер загружает модель. Попробуйте позже.'
      : 'В этом браузере нет встроенной модели с поддержкой русского языка.'
    get('Picker').hidden = loading || !!model || !nativeModel
    get('Model').hidden = loading || !!model || !(ready || install)
    get('Model').textContent = ready ? 'Подключить ИИ браузера' : 'Загрузить ИИ браузера'
    get('Unload').hidden = !model
    if (phase === 'idle') {
      get('Hint').textContent = model ? 'Свободная беседа с локальной моделью'
        : 'Простые ответы и команды без ИИ'
    }
  }

  function state(next) {
    phase = view.dataset.phase = next
    view.dataset.live = String(live)
    const idle = next === 'idle'
    get('State').textContent = idle && log.childElementCount ? 'Я на связи' : states[next][0]
    get('Orb').setAttribute('aria-label', states[next][1])
    get('Talk').hidden = get('Live').hidden = !idle
    get('Cut').hidden = !['thinking','speaking'].includes(next)
    get('Stop').hidden = idle
    get('Examples').hidden = !idle || !!log.childElementCount
    get('Clear').disabled = !log.childElementCount && !model && !input.value
    if (!idle) {
      get('Hint').textContent = next === 'loading' ? 'Можно отменить в любой момент'
        : live ? 'Диалог · микрофон включится после ответа'
        : next === 'listening' ? 'Одна фраза' : 'Коснитесь сферы, чтобы перебить'
    }
    mode()
  }

  function panel(open) {
    get('Info').hidden = !open
    get('Mode').setAttribute('aria-expanded', String(open))
  }

  function stop() {
    revision++
    live = false
    controller?.abort()
    controller = null
    // Aborting a native inference terminates its worker and frees the weights.
    if (phase === 'thinking' && fileModel) unload()
    if (phase !== 'idle') stopVoice()
    state('idle')
  }
  const current = id => !closed && id === revision
  function unload() {
    const old = model
    model = null
    fileModel = false
    history = ''
    try { old?.destroy()?.catch?.(() => {}) } catch {}
  }
  function clear() {
    stop()
    unload()
    chat = createDialogue()
    lastAnswer = ''
    log.replaceChildren()
    log.hidden = true
    view.classList.remove('sk-chat')
    input.value = picker.value = ''
    state('idle')
    panel(false)
  }
  // Android momentarily hides the WebView while the system recogniser or
  // picker is on top. The native host sends gala-lock on a real lock.
  function hidden() { if (document.hidden && !nativeModel) stop() }
  function cleanup() {
    if (closed) return
    closed = true
    resize?.disconnect()
    clear()
    document.removeEventListener('visibilitychange', hidden)
    window.removeEventListener('pagehide', cleanup)
    window.removeEventListener('gala-lock', cleanup)
    view.remove()
  }
  document.addEventListener('visibilitychange', hidden)
  window.addEventListener('pagehide', cleanup)
  window.addEventListener('gala-lock', cleanup)

  if (browserModel?.availability && browserModel.create) {
    Promise.resolve().then(() => browserModel.availability(languages)).then(result => {
      if (!closed) { availability = result; mode() }
    }).catch(() => {})
  }

  async function connect(file) {
    if (closed || (document.hidden && !nativeModel) || model) return
    if (file) {
      if (!nativeModel || !/\.gguf$/i.test(file.name) || !file.size || file.size > 512 * 1024 * 1024) {
        return notify('Нужен файл GGUF размером до 512 МБ.')
      }
    } else {
      if (!['available', 'downloadable'].includes(availability)) return
      if (!window.confirm('Подключить встроенную модель? Браузер может загрузить несколько гигабайт данных. Для загрузки лучше использовать Wi-Fi.')) return
    }
    stop()
    panel(false)
    state('loading')
    const id = revision
    controller = new AbortController()
    const {signal} = controller
    try {
      let session
      if (file) {
        const {loadGGUF} = await import('./gguf.js')
        if (!current(id)) return
        session = await loadGGUF(file, {signal})
      } else {
        session = await browserModel.create({...languages, initialPrompts:[{role:'system',content:persona}], signal})
      }
      if (!current(id)) return await session.destroy()
      model = session
      fileModel = !!file
      notify('Модель подключена. Доступна свободная беседа.')
    } catch {
      if (current(id)) notify('Не удалось подключить модель. Доступен базовый режим.')
    } finally {
      if (current(id)) { controller = null; state('idle') }
    }
  }

  function message(text, user = false, task) {
    const row = document.createElement('div')
    row.className = user ? 'sk-user' : 'sk-answer'
    row.setAttribute('aria-label', user ? 'Вы' : 'Искра')
    row.textContent = text
    if (task) {
      const review = document.createElement('button')
      review.id = 'iskraReview'
      const label = document.createElement('span')
      label.textContent = task.title
      if (task.value) {
        const detail = document.createElement('small')
        detail.textContent = task.value
        label.append(detail)
      }
      review.append(label)
      review.insertAdjacentHTML('beforeend', icon('arrow'))
      review.onclick = () => {
        if (closed || !review.isConnected || review.disabled) return
        stop()
        review.disabled = true
        execute(task.text)
      }
      row.append(review)
    }
    log.hidden = get('Clear').disabled = false
    get('Examples').hidden = true
    view.classList.add('sk-chat')
    log.append(row)
    while (log.childElementCount > 40) log.firstElementChild.remove()
    atBottom = true
    log.scrollTop = log.scrollHeight
  }

  async function answer(text, spoken, id) {
    if (!text.trim()) return stop()
    get('Review')?.remove()
    let turn
    try {
      turn = chat(text, {useModel:!!model, previousAnswer:lastAnswer})
    } catch (error) {
      stop()
      return notify(error.message)
    }
    message(text, true)
    if (turn.prompt) {
      state('thinking')
      controller = new AbortController()
      try {
        const prompt = fileModel ? persona + '\n' + history + 'Пользователь: ' + turn.prompt : turn.prompt
        const result = await model.prompt(prompt, {signal:controller.signal})
        if (!current(id)) return
        guard(result)
        if (!result.trim()) throw Error()
        turn.answer = result.trim()
        if (fileModel) history = 'Пользователь: ' + turn.prompt.slice(0,200) + '\nИскра: ' + result.slice(0,320) + '\n'
      } catch {
        if (!current(id)) return
        unload()
        turn = {answer:'Не удалось получить ответ от модели. Включён базовый режим.', end:true}
      } finally {
        if (current(id)) controller = null
      }
    }
    if (turn.end || turn.task) live = false
    lastAnswer = turn.answer
    message(turn.answer, false, turn.task)
    if (!spoken || turn.silent) return stop()
    state('speaking')
    let ok = false
    try { ok = await speak(turn.answer) } catch {}
    if (!current(id)) return
    if (!ok) {
      stop()
      return notify('Озвучивание недоступно. Ответ на экране.')
    }
    if (!live) return stop()
    // Avoid feeding the end of the synthesised response into recognition.
    await pause(300)
    if (current(id)) hear(id)
  }

  async function hear(id) {
    if (document.hidden) return stop()
    state('listening')
    try {
      const text = await listen()
      if (current(id)) await answer(text, true, id)
    } catch (error) {
      if (!current(id)) return
      stop()
      input.focus()
      notify(error.message || 'Напишите сообщение или нажмите микрофон на клавиатуре.')
    }
  }
  function start(continuous) {
    if (closed || document.hidden) return
    stop()
    panel(false)
    input.blur()
    live = continuous
    hear(revision)
  }
  function send(text) {
    if (closed || !text.trim()) return
    stop()
    panel(false)
    input.value = ''
    answer(text, false, revision)
  }

  get('Back').onclick = () => { cleanup(); back() }
  get('Clear').onclick = () => {
    stop()
    if (window.confirm('Очистить беседу и отключить локальную модель?')) clear()
  }
  get('Mode').onclick = () => { stop(); panel(get('Info').hidden) }
  get('Model').onclick = () => connect()
  picker.onchange = () => {
    const file = picker.files?.[0]
    picker.value = ''
    if (file) connect(file)
  }
  get('Unload').onclick = () => { stop(); unload(); state('idle'); panel(false) }
  get('Talk').onclick = () => start(false)
  get('Live').onclick = () => {
    if (window.confirm('Начать диалог? После каждого голосового ответа микрофон включится снова. Нажмите «Стоп», чтобы закончить. Для проверки команд диалог остановится.')) start(true)
  }
  get('Stop').onclick = stop
  get('Cut').onclick = () => start(live)
  get('Orb').onclick = () => ['loading','listening'].includes(phase) ? stop() : start(live)
  input.onfocus = () => { stop(); panel(false) }
  input.oninput = () => {
    if (phase !== 'idle') stop()
    get('Clear').disabled = !input.value && !model && !log.childElementCount
  }
  get('Ask').onsubmit = event => { event.preventDefault(); send(input.value) }
  get('Examples').querySelectorAll('button').forEach(button => button.onclick = () => send(button.textContent))
  view.onkeydown = event => { if (event.key === 'Escape') { stop(); panel(false) } }
  state('idle')
  return cleanup
}
