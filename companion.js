import {guard, interpret, isOpenRequest, labels, normalizeRequest, screenFor, telegramSearch} from './core.js'
import {resolveAlarm, sleepDuration, alarmShift, shiftedAlarm} from './alarm.js'
import {controlFor} from './controls.js'
import {icon} from './ui.js'
import {workspaceCommand} from './workspace.js'
import {assistantName, isEN, lang, locale, t, wakeMatch} from './locale.js'

const tips = isEN ? [
  'Pick a color. Can you find five shades of it around you in five minutes? Take a close-up of each one to make a palette for today.',
  'Listen for three sounds outside. Imagine how a story featuring all three might begin.',
  'Draw a cup without lifting your pen. Now switch hands and see how the drawing changes.'
] : [
  'Выберите цвет и за пять минут найдите вокруг пять его оттенков. Снимите их крупным планом. Получится своя палитра дня.',
  'Запишите три звука за окном. Попробуйте придумать начало истории, в которой слышны все три.',
  'Возьмите обычную чашку и нарисуйте её одной непрерывной линией. Затем повторите рисунок другой рукой.'
]
const music = {
  relax:[/расслаб|отдохн|успокои|relax|unwind|calm|chill/, t('тихий джаз','soft jazz'), t('акустическая гитара','acoustic guitar')],
  focus:[/сосредоточ|работ|учеб|focus|concentrate|study|work/, t('лоу-фай без слов','instrumental lo-fi'), t('фортепианный минимализм','minimalist piano')],
  energy:[/взбодр|бодрост|энерги|energ|wake up|upbeat|dance/, t('солнечный фанк','upbeat funk'), t('танцевальный соул','dance soul')]
}
const help = t(
  'Скажите «Открой YouTube Music», «Открой камеру» или «Поставь будильник на 7 утра». Перед звонком или отправкой сообщения нужно ваше подтверждение.',
  'Try “Open YouTube Music”, “Open the camera” or “Set an alarm for 7 AM”. Calls and messages need your confirmation.'
)
const screens = {
  clock:t('Журнал','History'), home:t('Главная','Home'), inbox:t('Входящие','Inbox'),
  shield:t('Настройки','Settings'), help:t('Примеры команд','Voice commands')
}
const internal = {
  'заблокируй пульс':t('Заблокировать Pulse','Lock Pulse'),
  'включи озвучивание':t('Включить озвучивание','Turn voice replies on'),
  'выключи озвучивание':t('Выключить озвучивание','Turn voice replies off'),
  'lock pulse':t('Заблокировать Pulse','Lock Pulse'),
  'turn voice replies on':t('Включить озвучивание','Turn voice replies on'),
  'turn voice replies off':t('Выключить озвучивание','Turn voice replies off')
}
const ask = [
  ['call', /^(?:позвони|набери|call|dial|make a call)$/, t('Кому позвонить? Назовите имя или номер.', 'Who would you like to call? Say a name or number.'), t('позвони ', 'call ')],
  ['weather', /^(?:(?:какая )?погода|weather|(?:what's|what is|how's|how is) the weather(?: like)?(?: today)?)$/, t('Для какого города поискать прогноз?', 'Which city would you like the forecast for?'), t('погода в ', 'weather in ')],
  ['note', /^(?:заметка|создай заметку|запиши|запомни|(?:(?:make|write|take|create|add) (?:a )?)?note)$/, t('Что записать в заметку?', 'What should the note say?'), t('заметка: ', 'note: ')],
  ['translate', /^(?:переведи|переведи на английский|translate(?: (?:in)?to english)?)$/, t('Какую фразу перевести на английский?', 'What would you like to translate into English?'), t('переведи ', 'translate ')],
  ['alarm', /^(?:(?:поставь|заведи|установи)(?: мне)? будильник|разбуди меня|set (?:me )?(?:an? )?alarm|wake me up)$/, t('Во сколько хотите проснуться?', 'What time would you like to wake up?'), t('будильник ', 'alarm ')]
]
const normalize = text => text.trim().toLowerCase().replace(/ё/g, 'е').replace(/’/g, "'")
  .replace(/[.!?…]+$/, '').replace(/\s+/g, ' ').trim()

function taskFor(text) {
  const command = normalizeRequest(text)
  const cmd = normalize(command)
  if (Object.hasOwn(internal, cmd)) return {text, title:internal[cmd], value:''}
  if (/^(?:настрой голос|проверь микрофон|тест микрофона|голос|микрофон|voice setup|check microphone|test microphone)$/.test(cmd)) {
    return {text, title:t('Настройка голоса', 'Voice setup'), value:''}
  }
  const work = workspaceCommand(command)
  if (work) return {text, title:t('Задача для ИИ', 'AI task'), value:work.text}
  const screen = screenFor(text)
  if (screen) return {text, kind:screen, title:screens[screen] || labels[screen], value:''}
  const search = telegramSearch(text)
  if (search !== null) return {text, title:labels.telegram, value:search}
  const {kind, value} = interpret(text)
  const detail = kind !== 'alarm' ? value : value.startsWith('+') ? t('Через ', 'In ') + Number(value) + t(' мин.', ' min')
    : value.replace('tomorrow ', t('Завтра в ', 'Tomorrow at ')).replace('today ', t('Сегодня в ', 'Today at '))
  const task = {text, kind, title:labels[kind], value:detail}
  if (kind === 'alarm' && value) task.alarmValue = value
  return task
}

// Only a complete user request to open a known destination, without a
// recipient, search, draft or other payload, can bypass the preview.
function directOpen(text, task) {
  return task?.text === text && task.value === '' && isOpenRequest(text) &&
    ['camera','photo','video','audio','youtube','music','apple','sms','telegram'].includes(task.kind)
}

// Anchor a relative phrase at the user turn, even if the review happens after midnight.
// The date is local. Converting to an ISO UTC timestamp can change its calendar day.
function alarmPreview(task, now) {
  const {target, time} = resolveAlarm(task.alarmValue, now)
  const pad = n => String(n).padStart(2, '0')
  const day = [target.getFullYear(),pad(target.getMonth() + 1),pad(target.getDate())].join('-')
  const label = target.toLocaleDateString(locale, {year:'numeric', month:'long', day:'numeric'}).replace(/\sг\.$/u,' года')
  const duration = sleepDuration(target - now).spoken
  const heading = t('Подъём ' + label + ' в ' + time + '.', 'Wake up on ' + label + ' at ' + time + '.')
  task.alarm = {at:+target, value:day + ' ' + time, zone:Intl.DateTimeFormat().resolvedOptions().timeZone, heading}
  const answer = heading + t(
    ' Если лечь сейчас, на сон останется ' + duration + '. Нажмите на карточку, чтобы проверить и поставить будильник.',
    ' You have ' + duration + ' to sleep if you go to bed now. Tap the card to review and set the alarm.'
  )
  return {answer, task}
}

function alarmError(alarm, now = new Date()) {
  if (alarm.at <= +now) return t('Время подъёма прошло. Назовите новое время.', 'That wake-up time has passed. Choose a new time.')
  if (alarm.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone)
    return t('Часовой пояс изменился. Назовите время заново.', 'Your time zone changed. Choose the time again.')
  try {
    if (+resolveAlarm(alarm.value, now).target === alarm.at) return ''
  } catch (error) { return error.message }
  return t('Из-за перевода часов проверьте время вручную.', 'Check the time manually because the clocks change.')
}

function dateReply(q, now) {
  const day = q.split(' ').pop()
  const delta = ({вчера:-1, завтра:1, послезавтра:2, yesterday:-1, tomorrow:1})[day] || 0
  const date = new Date(now)
  date.setDate(date.getDate() + delta)
  const label = isEN ? delta < 0 ? 'Yesterday was ' : delta ? 'Tomorrow is ' : 'Today is '
    : delta ? day[0].toUpperCase() + day.slice(1) + ' ' : 'Сегодня '
  return label + date.toLocaleDateString(locale, {weekday:'long', day:'numeric', month:'long'}) + '.'
}

// Only the user's words or locally defined templates may enter the command parser.
// The model is downstream of this function and can only supply plain reply text.
export function createDialogue() {
  let name = '', last = '', context = '', index = 0, offer = '', alarmCard
  return (input, {now = new Date(), useModel = false, previousAnswer, quick, deviceReply} = {}) => {
    guard(input)
    const raw = wakeMatch(input) ?? wakeMatch(input, 'Галя') ?? wakeMatch(input, 'Гала') ??
      wakeMatch(input, 'Galya') ?? wakeMatch(input, 'Gala') ?? input.trim()
    const q = normalize(raw)
    const command = normalize(normalizeRequest(input))
    const pending = offer, previous = context, previousAlarm = alarmCard
    context = offer = ''
    alarmCard = undefined
    const reply = (answer, topic = '', suggestion = '') => {
      last = answer
      context = topic
      offer = suggestion
      return {answer}
    }
    const preview = task => {
      last = ''
      if (task.alarmValue) {
        const turn = alarmPreview(task, now)
        alarmCard = turn.task
        return turn
      }
      return {answer:t('Нажмите «' + task.title + '», чтобы проверить команду.', 'Tap “' + task.title + '” to review this command.'), task}
    }
    // A reply from the device router replaces stale offers and can be
    // repeated, but must never become input to the local command parser.
    if (deviceReply) return reply(deviceReply)
    if (/^(?:стоп|хватит(?: слушать)?|отмена|отмени|остановись|замолчи|(?:заверши(?:ть)?|закончи(?:ть)?|останови) (?:диалог|разговор)|конец разговора|(?:выключи|отключи) микрофон|stop|stop listening|stop talking|cancel|quiet|(?:end|stop|close) (?:the )?(?:chat|conversation|voice chat)|turn off (?:the )?(?:mic|microphone))$/.test(command)) {
      return {answer:t('Микрофон выключен.', 'The microphone is off.'), end:true, silent:true}
    }
    if (/^(?:пока|до встречи|до свидания|спокойной ночи|на этом все|bye|goodbye|good night|see you(?: later)?|that's all)$/.test(q)) {
      return {answer:t('До встречи', 'See you soon') + (name ? ', ' + name : '') + '!', end:true}
    }
    // Inside a conversation, a bare "repeat" means the last reply. Explicit
    // track and video commands still go to the player.
    const repeat = /^(?:(?:пожалуйста|please)[, ]+)?(?:повтори|повтори еще раз|что ты сказала|скажи еще раз|repeat(?: that)?|what did you say|say (?:it|that) again)(?:[, ]+(?:пожалуйста|please))?$/.test(q)
    if (previousAlarm && (repeat || /^(?:сколько (?:мне )?(?:осталось )?(?:спать|до (?:будильника|подъема)|времени до (?:будильника|подъема)|времени на сон)|сколько осталось|how (?:long can i sleep|much (?:time|sleep) (?:is left|do i have))|time left)$/.test(q))) {
      const error = alarmError(previousAlarm.alarm, now)
      if (error) return reply(error)
      return preview({...previousAlarm,alarmValue:previousAlarm.alarm.value})
    }
    const delta=previousAlarm && alarmShift(command)
    if(delta){
      const error=alarmError(previousAlarm.alarm,now)
      if(error)return reply(error)
      try{
        const alarmValue=shiftedAlarm(previousAlarm.alarm.at,delta,now)
        return preview({...previousAlarm,alarmValue,value:alarmValue})
      }catch(error){ return reply(error.message) }
    }
    if (repeat) {
      return reply(last || previousAnswer || t('С чего начнём?', 'Where shall we start?'), previous, pending)
    }
    // Never pass suggestions, reconstructed follow-ups or replies to this hook.
    const action = quick?.(input.trim())
    if (typeof action === 'string' && action) {
      if (controlFor(input)?.type === 'scroll') {
        context = previous
        offer = pending
        alarmCard = previousAlarm
        return {scrolled:true}
      }
      return reply(action)
    }
    if (/^(?:нет|не надо|не нужно|не хочу|давай потом|no|no thanks|no thank you|nope|not now|maybe later|never mind)$/.test(q)) {
      return reply(t('Хорошо. О чём поговорим?', 'Sure. What’s on your mind?'))
    }
    const yes = /^(?:да|давай|конечно|хочу|попробуем|ага|хорошо|поищи|найди|yes(?: please)?|yep|yeah|sure|please|okay|ok|go ahead|let's try|search|find it)$/.test(q)
    if (pending && yes) return preview(taskFor(pending))
    for (const [topic, pattern, prompt] of ask) {
      if (pattern.test(q)) return reply(prompt, topic)
    }
    if (/^(?:помощь|помоги|что (?:ты )?умеешь|что (?:ты )?можешь|как (?:это работает|ты работаешь)|какие есть команды|примеры команд|help|help me|what can you do(?: for me)?|how (?:does this|do you) work|how can you help(?: me)?)$/.test(q)) return reply(help)
    if (!q || /^(?:алло|алле|галя|гала|gala|galya)$/.test(command) || q === normalize(assistantName()) || screenFor(raw) === 'companion') {
      return reply(t('Я на связи. О чём хочется поговорить?', 'I’m here. What would you like to talk about?'))
    }
    // “Call me Ana” is an introduction, whereas “call Ana” is a command.
    const named = /^(?:(?:привет|здравствуй|hi|hello|hey)[ ,!]+)?(?:меня зовут|мое имя|зови меня|называй меня|my name is|my name's|call me|you can call me|i'm called)\s+([\p{L}][\p{L}'-]{0,40})$/u.exec(q)
    if (named) {
      const word = raw.replace(/[.!?…]+$/, '').trim().split(/\s+/).pop()
      name = word[0].toUpperCase() + word.slice(1)
      return reply(t('Приятно познакомиться, ' + name + '! Буду помнить ваше имя до конца этой беседы.', 'Nice to meet you, ' + name + '! I’ll remember your name during this chat.'))
    }
    if (/^(?:как меня зовут|помнишь,? как меня зовут|ты помнишь мое имя|кто я|что ты (?:знаешь|помнишь) обо мне|what(?:'s| is) my name|do you (?:know|remember) my name|who am i|what do you (?:know|remember) about me)$/.test(q)) {
      return reply(name ? t('Вас зовут ', 'Your name is ') + name + '.' : t('Пока не знаю вашего имени. Можете сказать «Меня зовут Саша».', 'I don’t know yet. You can say “My name is Alex”.'))
    }
    if (/^(?:забудь (?:имя|мое имя)|forget my name)$/.test(q)) {
      name = ''
      return reply(t('Больше не буду использовать имя в разговоре.', 'I’ll stop using your name in this chat.'))
    }
    if (/^(?:как тебя зовут|ты кто|кто ты|ты галя|расскажи о себе|как тебя (?:называть|звать)|who are you|what(?:'s| is) your name|what (?:should|can) i call you|tell me about yourself)$/.test(q)) {
      return reply(t('Я ' + assistantName() + ', голосовой помощник Pulse. У меня нет доступа к вашей переписке в ChatGPT.',
        'I’m ' + assistantName() + ', your voice assistant in Pulse. I can’t access your ChatGPT conversations.'))
    }
    if (/^(?:как (?:переименовать тебя|изменить твое имя)|how (?:can|do) i (?:rename you|change your name))$/.test(q)) {
      return reply(t('Откройте «Доступ» и выберите «Имя помощника».', 'Open Settings and choose Assistant name.'))
    }
    if (/^(?:(?:скажи|подскажи)[, ]+)?(?:время|который (?:сейчас )?час|сколько (?:сейчас )?(?:времени|время)|какое (?:сейчас )?время)(?: сейчас)?$|^(?:what time is it|what(?:'s| is) the time|time|tell me the time|current time)(?: (?:right )?now)?$/.test(q)) {
      return reply(t('Сейчас ', 'It’s ') + now.toLocaleTimeString(locale, {hour:'2-digit', minute:'2-digit'}) + '.', 'date')
    }
    if (/^(?:сегодняшняя дата|какая (?:сегодня )?дата|какое (?:сегодня )?число|какой (?:сегодня )?день(?: недели)?)(?: сегодня)?$|^(?:what(?:'s| is) (?:the date|today's date)|what day(?: of the week)? is (?:it|today)|what date is it|today's date|date)(?: today)?$/.test(q)
        || (previous === 'date' && /^(?:а |and |what about |how about )?(?:вчера|завтра|сегодня|послезавтра|today|yesterday|tomorrow)$/.test(q))) {
      return reply(dateReply(q, now), 'date')
    }
    const followup = ask.find(([topic]) => topic === previous)
    if (followup?.[0] === 'alarm' && /^(?:\d|в |на |завтра |сегодня |через |семь|восемь|at |for |in |tomorrow|today)/.test(q)) {
      try { return preview(taskFor(followup[3] + raw)) } catch (error) { return reply(error.message, previous) }
    }
    let problem
    try { return preview(taskFor(input.trim())) } catch (error) { problem = error.message }
    // Keep an invalid recipient or an unsupported message body out of a
    // connected model too. Only the phone's messaging app can send it.
    if (/^(?:отправь|пошли|сообщение|напиши (?:смс|сообщение|письмо)|send|text|message|(?:write|draft) (?:an? )?(?:text|message|email))(?:[\s,:]|$)/.test(command)) {
      return reply(t('Скажите «Открой сообщения». Получателя и текст укажите на телефоне.', 'Say “Open Messages”. Choose the recipient and write the message on your phone.'))
    }
    if (/^(?:открой|открыть|позвони|набери|погода|заметка|запомни|переведи|смс|сайт|письмо|телеграм|пост|разбуди|(?:поставь |установи |заведи )?будильник|open|call|dial|weather|note|translate|sms|website|email|telegram|post|wake me|(?:set (?:an )?)?alarm)(?: |$)|^(?:https?:|\{|\+?\d)/.test(command)) {
      return reply(problem)
    }

    const again = /^(?:а )?(?:еще|еще одну|еще вариант|другой вариант|что еще|дальше|продолжай|еще идею|давай еще|другую|more|another|another one|one more|anything else|what else|another idea|something else|keep going|go on|next)(?: please)?$/.test(q)
    if (/^(?:привет|приветик|здравствуй(?:те)?|добрый (?:вечер|день)|доброе утро|ты здесь|ты тут|ты меня слышишь|hi|hello|hi there|hello there|hey|good (?:morning|afternoon|evening)|are you there|can you hear me)$/.test(q)) {
      const greeting = t('Привет', 'Hi') + (name ? ', ' + name : '') + '!'
      return reply(greeting + t(' Я ' + assistantName() + '. Как проходит день?', ' I’m ' + assistantName() + '. How’s your day going?'), 'mood')
    }
    if (/^(?:спасибо|благодарю|большое спасибо|спасибо большое|thanks|thank you|thanks a lot|thank you so much)$/.test(q)) {
      return reply(t('Пожалуйста! Чем ещё помочь?', 'You’re welcome! What else can I help with?'))
    }
    if (/^(?:посоветуй|подбери|предложи) музыку$|^что послушать$|^хочу (?:послушать )?музыку$|^(?:music ideas|what (?:should|can) i listen to|(?:suggest|recommend|pick) (?:some )?music|i want to listen to music)$/.test(q)) {
      return reply(t('Хочется расслабиться, сосредоточиться или взбодриться?', 'Would you like to relax, focus or get some energy?'), 'music')
    }
    const mood = Object.keys(music).find(key => music[key][0].test(q))
    if ((previous === 'music' && mood) || (Object.hasOwn(music, previous) && (again || mood))) {
      const theme = mood || previous
      index = theme === previous ? (index + 1) % 2 : 0
      const genre = music[theme][index + 1]
      return reply(t('Как вам такой вариант — ' + genre + '? Подготовить поиск в YouTube Music?',
        'How about ' + genre + '? Would you like a YouTube Music search for it?'), theme,
        t('Найди ' + genre + ' в YouTube Music', 'Find ' + genre + ' on YouTube Music'))
    }
    if (/^(?:подскажи |дай |предложи )?(?:идея|идею|идея на вечер|идею на вечер|идею для фото|идею для творчества|мне скучно|чем заняться|что поделать)$|^(?:give me (?:an |a creative )?idea|what should i do(?: tonight)?|i'm bored|i am bored|creative idea|idea for tonight|ideas for tonight|suggest an activity)$/.test(q)
        || previous === 'idea' && (again || yes)) {
      index = previous === 'idea' ? (index + 1) % tips.length : 0
      return reply(tips[index] + t(' Предложить ещё идею?', ' Want another idea?'), 'idea')
    }
    if (/^(?:как (?:ты|дела|твои дела|у тебя дела|настроение)|а (?:ты|у тебя)|how are you(?: doing)?|how's it going|what about you|and you|what's up)$/.test(q)) {
      return reply(t('Я на связи. Как ваше настроение?', 'I’m here and ready to chat. How are you feeling?'), 'mood')
    }
    if (previous === 'mood' && /^(?:все |i'm |i am |pretty )?(?:хорошо|отлично|нормально|прекрасно|супер|замечательно|good|great|fine|well|happy|okay|fantastic|wonderful)/.test(q)) {
      index = -1
      return reply(t('Приятно слышать! Предложить идею для небольшого творческого перерыва?', 'Glad to hear it! Would you like an idea for a creative break?'), 'idea')
    }
    if (followup && !raw.endsWith('?')) {
      try { return preview(taskFor(followup[3] + raw)) } catch (error) { return reply(error.message, previous) }
    }
    if (useModel) {
      last = ''
      return {prompt:raw}
    }
    if (/^(?:мне |я |i'm |i am |i feel )?(?:плохо|грустно|тяжело|одиноко|устал|устала|sad|lonely|tired|exhausted|stressed|not great|bad)/.test(q)) {
      index = -1
      return reply(t('Жаль, что день выдался непростым. Попробуйте сделать короткую паузу и немного размяться. Предложить спокойное занятие?',
        'That sounds like a hard day. It might help to take a short break and stretch. Would you like a quiet activity to try?'), 'idea')
    }
    const lookup = /^(?:что такое|кто так(?:ой|ая|ие)|расскажи (?:о|об)|what is|what's|who is|who was|tell me about) (.{1,140})$/u.exec(q)
    if (lookup) return reply(t('В базовом режиме я могу подготовить поиск в Википедии. Показать запрос?',
      'In basic mode I can prepare a Wikipedia search for that. Would you like to see it?'), 'wiki', t('Википедия ', 'Wikipedia ') + lookup[1])
    return reply(t('В базовом режиме я пока не умею отвечать на такой вопрос. Спросите «Что ты умеешь?» или попросите идею на вечер.',
      'I can’t answer that in basic mode. Try “What can you do?” or ask for an idea for tonight.'))
  }
}

const languages = {
  expectedInputs:[{type:'text', languages:[lang]}],
  expectedOutputs:[{type:'text', languages:[lang]}]
}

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

const prompts = isEN ? ['What can you do?', 'Creative idea', 'Music ideas'] : ['Что ты умеешь?', 'Идея на вечер', 'Что послушать?']
const states = isEN ? {
  idle:['Where shall we start?', 'Say one phrase'],
  listening:['Listening…', 'Stop listening'],
  thinking:['Thinking…', 'Interrupt and speak'],
  routing:['Sending request…', 'Cancel request'],
  waiting:['Still here…', 'End conversation'],
  speaking:['Speaking…', 'Interrupt and speak'],
  loading:['Loading the model…', 'Cancel loading']
} : {
  idle:['С чего начнём?', 'Сказать одну фразу'],
  listening:['Слушаю…', 'Остановить микрофон'],
  thinking:['Думаю…', 'Перебить и говорить'],
  routing:['Передаю команду…', 'Прервать запрос'],
  waiting:['Я на связи…', 'Завершить разговор'],
  speaking:['Говорю…', 'Перебить и говорить'],
  loading:['Загружаю модель…', 'Отменить загрузку']
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

export function mountCompanion(root, {back, notify, execute, listen, speak, stopVoice, quick, routeDevice, startStandby, connectChat, chatModel,
  canListen = () => true, canAutoListen = canListen, openVoiceSetup, localSpeech, copy, sameAccount = () => true}) {
  const assistant = assistantName()
  const persona = t(
    'Ты ' + assistant + ', голосовой помощник Pulse. Отвечай только по-русски кратко, простыми предложениями без разметки. Ты можешь только беседовать. У тебя нет доступа к приложениям, вебу или данным телефона. Не утверждай, что выполнила действия. Не запрашивай секреты.',
    'Your name is ' + assistant + '. You are the voice assistant in Pulse. Use short, natural sentences in English and plain text. You can only chat. You cannot access apps, the web or phone data. Never claim to have performed actions or ask for secrets.'
  )
  const userLabel = t('Пользователь', 'User')
  const clearText = t('Очистить беседу', 'Clear chat')
  const view = document.createElement('section')
  view.className = 'iskra'
  view.innerHTML = `
    <div class="sk-top">
      <button id="iskraBack" aria-label="${t('Назад','Back')}">${icon('back')}</button>
      <div>
        <h1></h1>
        <button id="iskraMode" aria-expanded="false" aria-controls="iskraInfo">
          <span></span><svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
        </button>
      </div>
      <button id="iskraClear" aria-label="${clearText}" title="${clearText}" disabled>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7"/></svg>
      </button>
    </div>
    <div class="sk-account">
      <button id="iskraAccount" hidden></button>
      <button id="iskraUsage" hidden>${t('Лимиты ChatGPT','ChatGPT usage')}</button>
    </div>
    <div id="iskraInfo" hidden>
      <p>${t('В базовом режиме я отвечаю по готовым сценариям. Знаю время, помню ваше имя в этой беседе и помогаю с командами Pulse.', 'Basic mode uses preset replies. I can tell the time, remember your name during this chat and help with Pulse commands.')}</p>
      <p id="iskraAvailability"></p>
      <button id="iskraChat" class="secondary" hidden>${t('Продолжить с ChatGPT','Continue with ChatGPT')}</button>
      <button id="iskraModel" class="secondary" hidden></button>
      <label id="iskraPicker" hidden>${t('Выбрать локальную модель GGUF','Choose a GGUF model from this device')}
        <input type="file" accept=".gguf,application/octet-stream">
      </label>
      <button id="iskraUnload" class="secondary" hidden>${t('Отключить модель','Disconnect model')}</button>
      <p>${t('Модель может ошибаться. Её ответы не запускают команды.', 'Models can make mistakes. Their replies cannot run commands.')}</p>
      <button id="iskraRename" class="quiet">${icon('note')}${t('Доступ → Имя помощника', 'Settings → Assistant name')}</button>
    </div>
    <div class="sk-center">
      <button id="iskraOrb">${sphere()}</button>
      <div id="iskraState" role="status"></div>
      <p id="iskraHint"></p>
      <p id="iskraPartial" aria-live="off" hidden></p>
    </div>
    <div class="sk-actions">
      <button id="iskraLive" aria-describedby="iskraHint">${icon('audio')}${t('Начать разговор','Start conversation')}</button>
      <button id="iskraTalk">${icon('mic')}<span></span></button>
      <button id="iskraReplay">${icon('companion')}<span></span></button>
      <button id="iskraCut">${icon('mic')}${t('Перебить','Interrupt')}</button>
      <button id="iskraStop">${icon('stop')}<span></span></button>
    </div>
    <div class="sk-options">
      <button id="iskraStandby" hidden>${icon('audio')}<span></span></button>
      <button id="iskraVoiceSetup" hidden>${icon('sliders')}${t('Настроить голос', 'Voice setup')}</button>
    </div>
    <div id="iskraLog" role="log" aria-live="polite" tabindex="0" hidden></div>
    <div id="iskraExamples">${prompts.map(title => '<button>' + title + '</button>').join('')}</div>
    <p id="iskraVoiceNote" role="status" hidden></p>
    <button id="iskraRetry" aria-describedby="iskraVoiceNote" hidden>${icon('mic')}<span></span></button>
    <button id="iskraCopy" class="quiet" hidden>${t('Скопировать ответ','Copy answer')}</button>
    <form id="iskraAsk">
      <input id="iskraText" autocomplete="off" enterkeyhint="send" maxlength="12000" aria-describedby="iskraVoiceNote" placeholder="${t('Ваше сообщение…', 'Type a message…')}" aria-label="${t('Сообщение', 'Message')}">
      <button id="iskraSend" aria-label="${t('Отправить','Send')}">${icon('up')}</button>
    </form>
    <p class="sk-privacy">${icon('shield')}<span id="iskraPrivacy"></span></p>`
  root.replaceChildren(view)
  const get = id => view.querySelector('#iskra' + id)
  const log = get('Log'), input = get('Text'), picker = get('Picker').querySelector('input')
  const partial = get('Partial'), note = get('VoiceNote')
  const keyboardHelp = t('Коснитесь поля и нажмите микрофон на клавиатуре. Затем нажмите ↑.', 'Tap the text field, then the microphone on your keyboard. Tap ↑ to send.')
  const ios = /iPhone|iPad|iPod/.test(window.navigator.userAgent) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  view.querySelector('h1').textContent = assistant
  if ([...assistant].length > 12) view.querySelector('h1').className = 'sk-long'
  log.setAttribute('aria-label', t('Беседа · ', 'Chat with ') + assistant)
  if (isEN) input.placeholder = 'Message ' + assistant + '…'
  get('Standby').querySelector('span').textContent = t('Ждать обращения «' + assistant + '»', 'Listen for “' + assistant + '”')
  const browserModel = window.LanguageModel
  const nativeModel = !!window.PulseAndroid
  let chat = createDialogue(), model = chatModel || null, fileModel = false, history = '', lastAnswer = ''
  let availability = 'unavailable'
  let phase = 'idle', live = false, closed = false, revision = 0, controller, reachedLimit = false
  let narration = '', keyboardReply = false, retry = null
  let atBottom = true, alarmTimer
  log.onscroll = () => { atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 4 }
  const resize = window.ResizeObserver && new window.ResizeObserver(() => {
    if (atBottom) log.scrollTop = log.scrollHeight
  })
  resize?.observe(log)

  function viaChat() { return !!model && model === chatModel }
  function mode() {
    const loading = phase === 'loading'
    get('Account').hidden = !connectChat
    get('Account').textContent = viaChat() ? t('На телефоне','Use local mode') : t('Мой ChatGPT','My ChatGPT')
    get('Usage').hidden = !reachedLimit && (!viaChat() || !model.usage)
    get('Copy').hidden = !copy || !narration || !lastAnswer || phase !== 'idle'
    const ready = availability === 'available', install = availability === 'downloadable'
    const available = ready || install || nativeModel
    get('Mode').querySelector('span').textContent = viaChat() ? t('ChatGPT · тариф', 'ChatGPT · plan')
      : model ? t('ИИ на устройстве', 'On-device AI')
      : available ? t('Базовый · Подключить ИИ', 'Basic · Enable AI') : t('Базовый режим', 'Basic mode')
    get('Availability').textContent = viaChat()
      ? t('Для ответов на вопросы Pulse отправляет текст в ваш ChatGPT. История ChatGPT управляется отдельно.',
          'Pulse sends questions to your connected ChatGPT account. Your ChatGPT history is managed separately.')
      : model ? t('Для свободной беседы подключена локальная модель.', 'An on-device model is ready for conversation.')
      : available ? t('Для свободной беседы можно подключить модель на устройстве.', 'You can enable an on-device model for conversation.') +
        (nativeModel ? t(' Выберите доверенный файл GGUF размером до 512 МБ. Файл остаётся на телефоне.', ' Choose a trusted GGUF file up to 512 MB. It stays on your phone.') : '')
      : availability === 'downloading' ? t('Браузер загружает модель. Попробуйте позже.', 'Your browser is downloading a model. Try again later.')
      : t('В этом браузере нет встроенной модели с поддержкой русского языка.', 'This browser has no built-in model with English support.')
    get('Chat').hidden = loading || !connectChat || viaChat()
    get('Picker').hidden = loading || !!model || !nativeModel
    get('Model').hidden = loading || !!model || !(ready || install)
    get('Model').textContent = ready ? t('Подключить ИИ браузера', 'Enable browser AI') : t('Загрузить ИИ браузера', 'Download browser AI')
    get('Unload').hidden = !model
    get('Unload').textContent = viaChat() ? t('Базовый режим для этой беседы', 'Use basic mode for this chat') : t('Отключить модель', 'Disconnect model')
    if (phase === 'idle') {
      get('Hint').textContent = viaChat() ? t('Текст вопросов отправляется в ChatGPT', 'Questions are sent to ChatGPT')
        : model ? t('Свободная беседа с локальной моделью', 'Chat with an on-device model')
        : window.PulseLocalSpeech?.enabled?.() ? t('Распознавание речи на устройстве', 'On-device speech recognition')
        : !canListen() ? t('Для ввода голосом нажмите «Диктовка»', 'Tap Dictate to use your keyboard microphone')
        : t('Простые ответы и команды без ИИ', 'Basic replies and commands without AI')
    }
    get('Privacy').textContent = viaChat() ? t('Диктовку может обрабатывать внешний сервис. История ChatGPT хранится отдельно.', 'A speech service may process your voice. ChatGPT manages its own history.') : t('При выходе беседа в Pulse исчезнет. Диктовку может обрабатывать внешний сервис.', 'Leaving clears this chat in Pulse. A speech service may process your voice.')
  }

  function startButtons() {
    const idle = phase === 'idle'
    const mic = canListen()
    const dictate = !mic || retry !== null
    const label = dictate ? t('Диктовка', 'Dictate') : t('Одна фраза', 'One phrase')
    if (idle) get('Orb').setAttribute('aria-label', dictate ? label : states.idle[1])
    get('Talk').querySelector('span').textContent = label
    get('Live').hidden = !idle || dictate || !canAutoListen()
    get('Retry').hidden = !idle || !mic || retry === null
    get('Retry').querySelector('span').textContent = retry
      ? t('Повторить и продолжить разговор', 'Retry and resume conversation')
      : t('Повторить запись', 'Try microphone again')
  }

  function state(next) {
    phase = view.dataset.phase = next
    view.dataset.live = String(live)
    const idle = next === 'idle'
    const mic = canListen(), handsFree = mic && canAutoListen()
    view.dataset.standby = String(handsFree && typeof startStandby === 'function')
    delete view.dataset.recording
    partial.textContent = ''
    partial.hidden = true
    get('State').textContent = idle && log.childElementCount ? t('Я на связи', 'Ready when you are') : states[next][0]
    get('Orb').setAttribute('aria-label', states[next][1])
    startButtons()
    get('Talk').hidden = get('Replay').hidden = !idle
    get('Replay').querySelector('span').textContent = narration ? t('Озвучить', 'Read aloud') : t('Проверить звук', 'Test sound')
    get('Cut').hidden = !['thinking','speaking'].includes(next)
    get('Stop').hidden = idle
    get('Stop').querySelector('span').textContent = live ? t('Завершить разговор','End conversation') : t('Стоп','Stop')
    get('Examples').hidden = !!log.childElementCount || !note.hidden
    get('Standby').hidden = view.dataset.standby !== 'true'
    get('Standby').disabled = !idle
    get('VoiceSetup').hidden = !window.PulseLocalSpeech || !openVoiceSetup
    get('VoiceSetup').lastChild.textContent = handsFree ? t('Настроить голос','Voice setup') : t('Подключить диалог','Enable voice chat')
    get('VoiceSetup').disabled = !idle
    view.dataset.options = String(!get('VoiceSetup').hidden || !get('Standby').hidden)
    get('Clear').disabled = !log.childElementCount && !model && !input.value
    if (!idle) {
      get('Hint').textContent = next === 'loading' ? t('Можно отменить в любой момент', 'You can cancel at any time')
        : next === 'waiting' ? t('Было тихо. Снова включаю микрофон…', 'It was quiet. Starting the microphone again…')
        : next === 'routing' ? t('Жду ответа от Pulse', 'Waiting for Pulse')
        : live && next === 'listening' ? t('Чтобы закончить, скажите «Стоп»', 'Say “Stop” to end the conversation')
        : live ? t('После ответа снова слушаю', 'Listening resumes after I reply')
        : next === 'listening' ? t('Одна фраза', 'One phrase') : t('Коснитесь сферы, чтобы перебить', 'Tap the sphere to interrupt')
    }
    mode()
  }

  function panel(open) {
    get('Info').hidden = !open
    get('Mode').setAttribute('aria-expanded', String(open))
  }

  function voiceNote(text = '', keyboard = false, retryMode = null) {
    keyboardReply = keyboard
    retry = retryMode
    startButtons()
    note.textContent = text
    note.hidden = !text
    get('Examples').hidden = !!log.childElementCount || !note.hidden
    if (text && !keyboard) note.scrollIntoView?.({block:'nearest'})
  }
  function keyboardInput(reason = '', retryMode = null) {
    if (!canListen() && ios && !reason) {
      reason = t('Браузер не поддерживает распознавание речи. Откройте Pulse в Safari или используйте диктовку.', 'This browser does not support speech recognition. Open Pulse in Safari or use keyboard dictation.')
    }
    const help = /клавиатур|keyboard/i.test(reason) ? '' : keyboardHelp
    voiceNote([reason, help, t('Озвучу ответ после отправки.', 'I’ll read the reply aloud when you send.')].filter(Boolean).join(' '), true, retryMode)
    // On iOS the keyboard can open only during a user gesture. Keep this
    // synchronous on the next tap even if the previous listen failed async.
    focusInput()
  }
  function focusInput() {
    input.focus()
    input.scrollIntoView?.({block:'center'})
  }

  function stop(endConsent = true) {
    revision++
    if (endConsent !== false && viaChat()) model.endConversation?.()
    if(live)localSpeech?.endDialog()
    live = false
    const interruptedFile = phase === 'thinking' && fileModel && controller
    controller?.abort()
    controller = null
    // Aborting a native inference terminates its worker and frees the weights.
    if (interruptedFile) unload()
    if (phase !== 'idle') stopVoice()
    state('idle')
  }
  const current = id => !closed && view.isConnected && id === revision && sameAccount() && (!viaChat() || !model.current || model.current())
  function unload() {
    const old = model
    model = null
    fileModel = false
    history = ''
    try { old?.destroy()?.catch?.(() => {}) } catch {}
  }
  function clear() {
    reachedLimit = false
    clearTimeout(alarmTimer)
    stop()
    unload()
    chat = createDialogue()
    lastAnswer = narration = ''
    voiceNote()
    log.replaceChildren()
    log.hidden = true
    view.classList.remove('sk-chat')
    input.value = picker.value = ''
    state('idle')
    panel(false)
  }
  // Android momentarily hides the WebView while the system recogniser or
  // picker is on top. The native host sends gala-lock on a real lock.
  function hidden() {
    if (!document.hidden || (nativeModel && phase === 'listening')) return
    if (live || retry !== null) voiceNote(t('Разговор завершён. Начните заново, когда будете готовы.', 'Conversation ended. Start again when you’re ready.'))
    stop()
  }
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
        return notify(t('Нужен файл GGUF размером до 512 МБ.', 'Choose a GGUF file up to 512 MB.'))
      }
    } else {
      if (!['available', 'downloadable'].includes(availability)) return
      if (!window.confirm(t('Подключить встроенную модель? Браузер может загрузить несколько гигабайт данных. Для загрузки лучше использовать Wi-Fi.', 'Enable the built-in model? Your browser may download several gigabytes. A Wi-Fi connection is recommended.'))) return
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
        session = await loadGGUF(file, {signal, lang})
      } else {
        session = await browserModel.create({...languages, initialPrompts:[{role:'system',content:persona}], signal})
      }
      if (!current(id)) return await session.destroy()
      model = session
      fileModel = !!file
      notify(t('Модель подключена. Доступна свободная беседа.', 'The model is ready. You can start chatting.'))
    } catch {
      if (current(id)) notify(t('Не удалось подключить модель. Доступен базовый режим.', 'Couldn’t load the model. Basic mode is available.'))
    } finally {
      if (current(id)) { controller = null; state('idle') }
    }
  }

  function message(text, user = false, task, silent = false) {
    const row = document.createElement('div')
    row.className = user ? 'sk-user' : 'sk-answer'
    row.setAttribute('aria-label', user ? t('Вы','You') : assistant)
    if (silent) row.setAttribute('aria-live', 'off')
    // Keep the full spoken reply but avoid a stale, second countdown above the live timer.
    row.textContent = task?.alarm?.heading || text
    if (task) {
      const review = document.createElement('button')
      review.id = 'iskraReview'
      const label = document.createElement('span')
      label.textContent = task.alarm ? t('Проверить будильник', 'Review alarm') : task.title
      if (task.value) {
        const detail = document.createElement('small')
        detail.textContent = task.value
        label.append(detail)
        if (task.alarm) {
          detail.setAttribute('role','timer')
          detail.setAttribute('aria-live','off')
          const countdown = () => {
            const remaining = task.alarm.at - Date.now()
            if (remaining <= 0) {
              detail.textContent = t('Время подъёма прошло.', 'Wake-up time has passed.')
              review.disabled = true
              return
            }
            detail.textContent = t('На сон ', 'Sleep time ') + sleepDuration(remaining).digits
            alarmTimer = setTimeout(countdown, remaining % 1000 || 1000)
          }
          countdown()
        }
      }
      review.append(label)
      review.insertAdjacentHTML('beforeend', icon('arrow'))
      review.onclick = () => {
        if (!current(revision) || !review.isConnected || review.disabled) return
        stop()
        review.disabled = true
        if (task.alarm) {
          clearTimeout(alarmTimer)
          const error = alarmError(task.alarm)
          if (error) return notify(error)
          return execute(JSON.stringify({pulse:1,kind:'alarm',value:task.alarm.value}))
        }
        execute(task.text)
      }
      row.append(review)
    }
    log.hidden = get('Clear').disabled = false
    get('Examples').hidden = true
    view.classList.add('sk-chat')
    log.append(row)
    while (log.childElementCount > 40) log.firstElementChild.remove()
    // Start a long answer at its first line, keeping review buttons visible.
    atBottom = user || !!task || row.offsetHeight <= log.clientHeight
    log.scrollTop = atBottom ? log.scrollHeight : log.scrollHeight - row.offsetHeight - 8
  }

  async function answer(text, spoken, id, userInput = true) {
    if (!current(id)) return
    if (document.hidden || !text.trim()) return stop()
    let turn
    try {
      let deviceReply
      if (userInput && routeDevice) {
        guard(text)
        const request = new AbortController()
        try {
          // A synchronous null/undefined means local. Preserve the initiating
          // gesture for those commands. A routed request never falls back to
          // opening an app on the sender, even on failure or cancellation.
          const result = routeDevice(text.trim(), {signal:request.signal})
          if (result != null) {
            clearTimeout(alarmTimer)
            get('Review')?.remove()
            controller = request
            state('routing')
            deviceReply = await result
            if (typeof deviceReply !== 'string' || !deviceReply.trim()) throw Error()
            guard(deviceReply)
          }
        } catch {
          deviceReply = t('Не удалось подтвердить передачу команды. Проверьте Pulse на выбранном устройстве.',
            'Could not confirm delivery. Check Pulse on the selected device.')
        } finally {
          if (controller === request) controller = null
        }
        if (!current(id)) return
      }
      turn = chat(text, {deviceReply, useModel:!!model, previousAnswer:lastAnswer, quick:userInput ? quick : undefined})
      if (!current(id)) return
    } catch (error) {
      clearTimeout(alarmTimer)
      get('Review')?.remove()
      narration = ''
      stop()
      voiceNote(error.message)
      return notify(error.message)
    }
    if (turn.scrolled) {
      // Appending messages here would reset the scroll position and bury the
      // command card. Keep an explicitly started voice chat listening.
      atBottom = false
      if (!live) return stop()
      return resume(id)
    }
    clearTimeout(alarmTimer)
    get('Review')?.remove()
    message(text, true)
    narration = ''
    if (userInput && directOpen(text.trim(), turn.task)) {
      // Keep the initiating tap for the host. A model reply, repeat,
      // suggestion or partial transcript never enters this branch.
      lastAnswer = narration = turn.task.title
      message(lastAnswer)
      stop()
      return execute(turn.task.text)
    }
    if (turn.prompt) {
      state('thinking')
      controller = new AbortController()
      try {
        const prompt = fileModel ? persona + '\n' + history + userLabel + ': ' + turn.prompt : turn.prompt
        const result = await model.prompt(prompt, {signal:controller.signal})
        if (!current(id)) return
        if (typeof result !== 'string' || !result.trim()) throw Error()
        if (!viaChat()) guard(result)
        turn.answer = viaChat() ? result : result.trim()
        if (fileModel) history = userLabel + ': ' + turn.prompt.slice(0,200) + '\n' + assistant + ': ' + result.slice(0,320) + '\n'
      } catch (error) {
        if (!current(id)) return
        const reason = typeof error?.userMessage === 'string' && error.userMessage.trim()
        reachedLimit = viaChat() && error?.limit === true
        const errorText = viaChat()
          ? (reason || t('Ответ из ChatGPT не получен.', 'No reply from ChatGPT.')) + t(' Включён базовый режим.', ' Switched to basic mode.')
          : t('Не удалось получить ответ от модели. Включён базовый режим.', 'The model couldn’t reply. Switched to basic mode.')
        unload()
        turn = {answer:errorText, end:true}
      } finally {
        if (current(id)) controller = null
      }
    }
    if (turn.end || turn.task) {
      if (viaChat()) model.endConversation?.()
      if(live)localSpeech?.endDialog()
      live = false
    }
    lastAnswer = turn.answer
    // A provider reply is plain text, never a command. Apply speech limits
    // here, including when a previously displayed reply is repeated aloud.
    try { guard(turn.answer) } catch { turn.silent = true }
    message(turn.answer, false, turn.task, turn.silent)
    if (!turn.silent) narration = turn.task?.alarm?.heading || turn.answer
    if (!spoken || turn.silent) return stop(!!turn.silent)
    return readAloud(turn.answer, id)
  }

  async function readAloud(text, id) {
    state('speaking')
    let ok = false
    try { ok = await speak(text,{keepDialog:live}) } catch {}
    if (!current(id)) return
    if (!ok) {
      if (live && !document.hidden && canAutoListen()) {
        voiceNote(t('Звук недоступен. Ответ на экране, разговор продолжается.', 'Sound unavailable. Read the reply on screen. The conversation continues.'))
        return resume(id)
      }
      stop()
      voiceNote(narration
        ? t('Звук не запустился. Ответ на экране. Проверьте громкость и нажмите «Озвучить».', 'Sound didn’t start. You can read the reply here. Check the volume and tap Read aloud.')
        : t('Звук не запустился. Проверьте громкость и нажмите «Проверить звук».', 'Sound didn’t start. Check the volume and tap Test sound.'))
      return
    }
    if (!live) return stop(false)
    return resume(id)
  }

  async function resume(id, quiet = 0) {
    // Avoid feeding the end of the synthesised response into recognition.
    if (quiet) state('waiting')
    await pause(quiet ? 900 : 300)
    if (!current(id) || !live) return
    if (document.hidden) return stop()
    if (!canAutoListen()) {
      stop()
      return keyboardInput(t('Браузер ждёт нажатия для следующей реплики.', 'Tap to start the microphone for your next turn.'), true)
    }
    // Let the completed turn settle instead of retaining a chain of
    // promises for the lifetime of a long conversation.
    void hear(id, true, quiet)
  }

  async function hear(id, automatic = false, quiet = 0) {
    if (!current(id)) return
    if (document.hidden) return stop()
    state('listening')
    let text, receiving = true, hadPartial = false
    try {
      text = await listen(status => {
        if (!receiving || !current(id) || phase !== 'listening') return
        if (status.phase === 'partial') hadPartial = true
        view.dataset.recording = status.phase
        if (status.message) get('State').textContent = status.message
        // Partial results are temporary captions only. Never copy them into
        // a draft, send them to a model or use them as a command.
        let caption = status.text || ''
        try { guard(caption) } catch { caption = '' }
        partial.textContent = caption.slice(-160)
        partial.hidden = !caption
      }, automatic ? 'auto' : live ? 'dialog' : undefined)
    } catch (error) {
      if (!current(id)) return
      // Only a clearly empty turn may be retried automatically. Never
      // repeat prompts after denial, an incomplete result or cancellation.
      if (live && !hadPartial && error?.code === 'no-speech' && quiet < 2 && canAutoListen()) {
        return resume(id, quiet + 1)
      }
      const retryLive = live
      stop()
      keyboardInput(error?.message || t('Не удалось распознать речь.', 'Could not recognize speech.'), retryLive)
      if (!error?.code && error?.message) notify(error.message)
      return
    } finally {
      receiving = false
    }
    if (!current(id)) return
    if (!text?.trim()) {
      stop()
      return voiceNote(t('Нет голосовой команды. ', 'No voice command. ') + keyboardHelp)
    }
    return answer(text, true, id)
  }
  function start(continuous) {
    if (!current(revision) || document.hidden) return
    stop(false)
    panel(false)
    if (!canListen()) return keyboardInput()
    voiceNote()
    input.blur()
    live = continuous
    if(live)localSpeech?.beginDialog()
    hear(revision)
  }
  function send(text, userInput = true) {
    if (!current(revision) || !text.trim()) return
    stop(false)
    panel(false)
    const spoken = userInput && keyboardReply
    voiceNote()
    input.value = ''
    if (spoken) input.blur()
    answer(text, spoken, revision, userInput)
  }

  get('Back').onclick = () => { cleanup(); back() }
  get('Account').onclick = () => {
    if (!current(revision)) return
    if (viaChat()) return clear()
    get('Chat').click()
  }
  get('Usage').onclick = () => {
    if (reachedLimit && !closed && sameAccount()) return window.PulseChatPlan?.usage?.()
    if (!current(revision) || !viaChat()) return
    stop()
    model.usage?.()
  }
  get('Copy').onclick = () => {
    if (!current(revision) || !narration || !lastAnswer) return
    try { guard(lastAnswer); copy?.(lastAnswer) } catch (error) { notify(error.message) }
  }
  get('Clear').onclick = () => {
    stop()
    const question = viaChat() ? t('Очистить текст в Pulse и отключить модель для этой беседы? История в ChatGPT останется.', 'Clear the text in Pulse and switch to basic mode? This won’t change your ChatGPT history.')
      : model ? t('Очистить беседу и отключить локальную модель?', 'Clear this chat and disconnect the on-device model?')
      : t('Очистить беседу?', 'Clear this chat?')
    if (window.confirm(question)) clear()
  }
  get('Mode').onclick = () => { stop(); panel(get('Info').hidden) }
  get('Model').onclick = () => connect()
  get('Rename').onclick = () => {
    if (closed) return
    stop()
    execute(t('Открой настройки', 'Open settings'))
  }
  get('Chat').onclick = () => {
    if (closed || !connectChat) return
    stop()
    connectChat()
  }
  get('Standby').onclick = () => {
    if (closed || !startStandby || !canAutoListen() || phase !== 'idle') return
    stop()
    input.blur()
    panel(false)
    startStandby()
  }
  picker.onchange = () => {
    const file = picker.files?.[0]
    picker.value = ''
    if (file) connect(file)
  }
  get('Unload').onclick = () => { stop(); unload(); state('idle'); panel(false) }
  get('Talk').onclick = () => retry !== null ? focusInput() : start(false)
  get('Retry').onclick = () => {
    if (phase === 'idle' && retry !== null) start(retry)
  }
  get('VoiceSetup').onclick = () => {
    if (closed || phase !== 'idle' || !openVoiceSetup) return
    stop()
    openVoiceSetup()
  }
  get('Replay').onclick = () => {
    if (closed || document.hidden || phase !== 'idle') return
    stop()
    panel(false)
    if (!keyboardReply) voiceNote()
    readAloud(narration || t('Я на связи. Звук работает.', 'I’m here. Sound is working.'), revision)
  }
  get('Live').onclick = () => {
    if (!current(revision) || document.hidden || !canAutoListen() || phase !== 'idle' || retry !== null) return
    if (window.confirm(t('После каждого ответа Pulse снова включит микрофон, пока открыт этот экран. Сервис распознавания может обрабатывать голос вне телефона. Не диктуйте секреты. По прямой просьбе можно открыть музыку, камеру или сообщения. Скажите «Стоп» или нажмите «Завершить разговор».', 'Pulse will listen again after each reply while this screen is open. A speech provider may process audio outside your device. Do not speak secrets. You can ask to open music, the camera or Messages. Say “Stop” or tap End conversation.'))) start(true)
  }
  get('Stop').onclick = stop
  get('Cut').onclick = () => start(live)
  get('Orb').onclick = () => {
    if (['loading','listening','waiting','routing'].includes(phase)) return stop()
    if (phase === 'idle' && retry !== null) return focusInput()
    start(live)
  }
  input.onfocus = () => { stop(false); panel(false) }
  input.oninput = () => {
    if (phase !== 'idle') stop()
    get('Clear').disabled = !input.value && !model && !log.childElementCount
  }
  get('Ask').onsubmit = event => { event.preventDefault(); send(input.value) }
  get('Examples').querySelectorAll('button').forEach(button => button.onclick = () => send(button.textContent, false))
  view.onkeydown = event => { if (event.key === 'Escape') { stop(); panel(false) } }
  state('idle')
  return cleanup
}
