import {guard,isStructuredRequest} from './core.js'
import {t} from './locale.js'
import {icon} from './ui.js'

const modes = {
  phone: {
    title:t('Телефон','Phone'),
    examples:[
      t('Составь короткий план съёмки ролика на телефон.','Plan a short video I can shoot on my phone.'),
      t('Подготовь список дел на завтра по открытым задачам проекта.','Make a checklist for tomorrow from open project tasks.')
    ]
  },
  pc: {
    title:t('ПК','PC'),
    examples:[
      t('Запусти тесты в подключённом проекте и объясни ошибки.','Run the tests in the connected project and explain any failures.'),
      t('Сравни две версии документа и перечисли изменения.','Compare two versions of the document and list the changes.')
    ]
  },
  web: {
    title:t('Сайт','Website'),
    examples:[
      t('Проверь главную страницу на узком экране и предложи правки.','Check the homepage on a narrow screen and suggest fixes.'),
      t('Подготовь черновик раздела с ответами на частые вопросы.','Draft a frequently asked questions section.')
    ]
  }
}

// Recognise a request to draft a task only. The remainder is always editable text.
export function workspaceCommand(text) {
  if (isStructuredRequest(text) || text.length>12000) return null
  const match = /^(?:(?:открой|создай|подготовь|поставь)\s+)?задач[ау]\s+для\s+(?:моего\s+)?(компьютера|пк|ноутбука|сайта|веб-сайта|телефона|ии|chatgpt)(?=$|[\s,:.?!—–-])/iu.exec(text.trim())
    || /^(?:(?:open|create|prepare|draft)\s+(?:an?\s+)?)?(?:task\s+for\s+(?:(?:the|my)\s+)?(computer|pc|laptop|website|site|phone|ai|chatgpt)|(?:ai|chatgpt)\s+task)(?=$|[\s,:.?!—–-])/iu.exec(text.trim())
  if (!match) return null
  const target = match[1] || ''
  const mode = /^(компьютера|пк|ноутбука|computer|pc|laptop)$/iu.test(target) ? 'pc'
    : /сайта|site/iu.test(target) ? 'web' : 'phone'
  return {mode,text:text.trim().slice(match[0].length).replace(/^[\s,:.?!—–-]+/u,'')}
}

const privacy = t('Укажите проект по названию. Уберите личные данные, ссылки и ключи.',
  'Use the project name. Remove personal details, links and keys.')
function draft(mode, text) {
  guard(text)
  const plain = text.normalize('NFKC').replace(/\p{Cf}/gu,'').trim()
  if (!plain || text.length>2000) throw Error(t('Опишите задачу в пределах 2000 знаков.','Describe the task in up to 2,000 characters.'))
  // Screen common pasted identifiers and credentials in addition to the shared guard.
  if (/@|:\/\/|www\.|[?&#]\S*?=|%[a-f\d]{2}|\b(?:login|username|bearer|cookie|credentials?|authorization|session[_-]?id|user[_-]?id)\b|логин|токен|имя пользователя|приватн\p{L}* ключ|(?:\d[ ().+-]*){7}|[a-z0-9_=-]{24,}/iu.test(plain)) throw Error(privacy)
  const guidance = t(
    'Используй доступные подключённые проекты и инструменты. Если доступа нет, подскажи первый шаг. Перед публикацией, отправкой, удалением или изменением прав спроси моё подтверждение. Покажи результат и что осталось проверить.',
    'Use available connected projects and tools. If access is missing, suggest the first step. Ask me before publishing, sending, deleting or changing permissions. Show the result and what remains to check.')
  return modes[mode].title+'\n'+text.trim()+'\n\n'+guidance
}

export function mountWorkspace(root,{initial,notify,listen,copy,native,back}) {
  const nav = root.ownerDocument.defaultView.navigator
  const share = !native && typeof nav.share==='function'
  const button = (id,label,style='secondary')=>'<button type="button" class="'+style+'" id="ws-'+id+'">'+label+'</button>'
  const get = id=>root.querySelector('#ws-'+id)
  let mode = Object.hasOwn(modes,initial?.mode) ? initial.mode : 'phone'
  let active = true
  root.innerHTML = '<div class="section"><h1>'+t('Задача для ИИ','AI task')+'</h1>'+
    button('back',icon('close')+t('Закрыть','Close'),'quiet')+'</div>'+
    '<p class="fine">'+t('Pulse готовит текст для ChatGPT. Удалённого подключения к устройствам нет.',
      'Pulse prepares a prompt for ChatGPT. There is no remote connection to your devices.')+'</p>'+
    '<section id="ws-editor"><div class="row">'+Object.entries(modes).map(([id,m])=>button(id,m.title)).join('')+'</div>'+
    '<label for="ws-text">'+t('Что нужно сделать?','What needs doing?')+'</label>'+
    '<textarea id="ws-text" rows="4" dir="auto" maxlength="2000" autocomplete="off" spellcheck="false"></textarea>'+
    '<p class="fine">'+privacy+'</p>'+
    button('mic',icon('mic')+t('Диктовать','Dictate'))+'<div role="status" id="ws-status" class="signal"></div>'+
    button('review',t('Проверить запрос','Review prompt'),'primary')+
    '<div id="ws-examples"><h2>'+t('Примеры','Examples')+'</h2>'+button('first','')+button('second','')+'</div></section>'+
    '<section id="ws-preview" hidden><h2>'+t('Запрос для ChatGPT','Prompt for ChatGPT')+'</h2>'+
    '<div id="ws-prompt" class="card task" dir="auto"></div>'+
    button('edit',icon('back')+t('Изменить','Edit'),'quiet')+
    button('copy',icon('copy')+t('Скопировать запрос','Copy prompt'),'primary')+
    (native?'':'<a id="ws-open" hidden class="secondary" target="_blank" rel="noopener noreferrer" href="https://chatgpt.com/">'+t('Открыть ChatGPT','Open ChatGPT')+'</a>')+
    (share?button('share',icon('share')+t('Поделиться…','Share…')):'')+
    '<p class="fine">'+t('Вставьте запрос в нужный чат и отправьте его сами.','Paste the prompt into the intended chat and send it yourself.')+'</p></section>'
  const field = get('text'), editor = get('editor'), preview = get('preview'), prompt = get('prompt')
  field.value = typeof initial?.text==='string' ? initial.text : ''
  function update() {
    get('examples').hidden = !!field.value.trim()
    get('review').disabled = !field.value.trim() || field.readOnly
  }
  function select(key) {
    mode = key
    for (const id of Object.keys(modes)) {
      get(id).className = id===mode?'primary quiet':'secondary quiet'
      get(id).setAttribute('aria-pressed',String(id===mode))
    }
    const examples = modes[mode].examples
    field.placeholder = examples[0]
    for (const [index,id] of ['first','second'].entries()) {
      get(id).textContent = examples[index]
      get(id).onclick = ()=>{
        field.value = examples[index]
        update()
        field.focus()
      }
    }
  }
  select(mode)
  update()
  field.oninput = update
  for (const id of Object.keys(modes)) get(id).onclick = ()=>select(id)
  get('back').onclick = back
  get('mic').onclick = async()=>{
    const mic = get('mic'), status = get('status')
    field.readOnly = mic.disabled = true
    get('examples').hidden = get('review').disabled = true
    status.textContent = t('Включаю микрофон…','Starting microphone…')
    try {
      const phrase = await listen(info=>{ if (active && info?.message) status.textContent=info.message })
      if (!active || !phrase) return
      const next = [field.value.trim(),phrase.trim()].filter(Boolean).join(' ')
      draft(mode,next)
      field.value = next
    } catch (error) {
      if (active) notify(error.message)
    } finally {
      if (active) {
        field.readOnly = mic.disabled = false
        status.textContent = ''
        update()
      }
    }
  }
  get('review').onclick = ()=>{
    try { prompt.textContent = draft(mode,field.value) }
    catch (error) { notify(error.message); return }
    editor.hidden = true
    preview.hidden = false
    if (!native) get('open').hidden = true
  }
  get('edit').onclick = ()=>{
    preview.hidden = true
    prompt.textContent = ''
    editor.hidden = false
    field.focus()
  }
  async function transfer(action) {
    if (!active || preview.hidden) return
    const text = prompt.textContent
    try {
      if (draft(mode,field.value)!==text) throw Error()
      if (action==='share') await nav.share({text})
      else {
        await copy(text)
        if (active && !native && prompt.textContent===text) get('open').hidden = false
      }
    } catch (error) {
      if (active && error.name!=='AbortError') notify(t('Проверьте запрос и попробуйте ещё раз.','Review the prompt and try again.'))
    }
  }
  get('copy').onclick = ()=>transfer('copy')
  if (share) get('share').onclick = ()=>transfer('share')
  return ()=>{
    active = false
    field.value = prompt.textContent = ''
    root.replaceChildren()
  }
}
