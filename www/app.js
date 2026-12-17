import {labels,validate,interpret,href,uuid7,screenFor,guard} from './core.js'
import {mountAlarm} from './alarm.js'
import {mountCompanion} from './companion.js'
import {createVoice} from './voice.js'
import {icon as i,escape as e,wave} from './ui.js'
import {access,openDB} from './vault.js'
import {mountMedia} from './media.js'

const $=sel=>document.querySelector(sel)
const main=$('main'),nav=$('nav'),header=$('header')
const android=window.PulseAndroid
const native=android||window.webkit?.messageHandlers?.pickPhone
const voice=createVoice()
const listen=async()=>{
 const result=await voice.listen()
 if(result&&vault)resetTimer()
 return result
}
const media=['photo','video','camera','audio']
const actions=['photo','video','camera','audio','youtube','music','apple','maps','contact','call','sms','email','x','web','note','form','podcast','weather','translate','telegram','wiki']
const compact={translate:'Перевод',music:'YT Music',apple:'Apple Music',contact:'Контакты'}
const states={draft:'На проверке',unknown:'Проверьте итог',closed:'Закрыто',saved:'Сохранено',cancelled:'Отменено'}
const tips={
 podcast:'Откройте Apple Podcasts или найдите передачу по названию.',
 wiki:'Поищите статью в русской Википедии.',telegram:'Укажите публичное имя пользователя или канала. Сообщение не отправляется.',
 translate:'Текст передаётся в Google Переводчик в адресе страницы. Не указывайте личные данные.',weather:'Откроется поиск прогноза погоды Google по указанному месту.',
 x:'Откроется редактор X. Текст попадёт в ссылку. Проверьте аккаунт и нажмите «Опубликовать» в X.',
 call:'Сверьте номер. Вызов нужно подтвердить на телефоне.',sms:'Откроется диалог с этим номером. Текст и отправка остаются за вами.',
 email:'Откроется черновик письма на этот адрес.',web:'Сверьте адрес перед переходом. Не вводите секреты по ссылкам из чата.',
 form:'Скопируйте поля для отдельного расширения Pulse или заполните их вручную. Сайт может сразу прочитать введённые данные.',
 note:'Заметка сохраняется только на этом устройстве.',maps:'Откроется поиск в Apple Картах.',
 youtube:'Введите запрос или оставьте поле пустым, чтобы открыть YouTube.',music:'Введите трек или исполнителя. Пустое поле откроет YouTube Music.',apple:'Введите трек или исполнителя. Пустое поле откроет Apple Music.'
}
const hints={wiki:'Запрос',weather:'Город',translate:'Текст на русском',telegram:'@username',x:'Текст поста',web:'https://example.org/',note:'Что запомнить?',call:'+48 000 000 000',sms:'+48 000 000 000',email:'name@example.org',maps:'Место или адрес',form:'{"site":"https://example.org/path","fields":{"Имя":"Анна","Город":"Варшава"}}'}
let vault,exists=false,busy=false,epoch=0,cleanup,timer,toast,section,pending='',recording,items=[],connected=false,mediaUntil=0,code='',pollId=0
const guest=()=>({items:[],guest:true,save:async()=>{}})
const notify=msg=>{
 const node=$('#toast')
 node.hidden=false;node.textContent=msg
 clearTimeout(toast);toast=setTimeout(()=>node.hidden=true,4400)
}
const btn=(id,title,cls='secondary')=>'<button type="button" class="'+cls+'" id="'+id+'">'+title+'</button>'
const badge=k=>'<span class="badge '+k+'">'+i(k)+'</span>'
const date=t=>new Date(t).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const back=()=>btn('back',i('close')+' Закрыть','quiet')
const title=k=>'<div class="line">'+badge(k)+'<h1>'+labels[k]+'</h1></div>'
function on(id,fn){
 const node=$('#'+id)
 if(node)node.onclick=async ev=>{try{await fn(ev)}catch(err){notify(err.message)}}
}
function drawNav(){
 nav.hidden=!vault
 if(!vault)return
 nav.innerHTML=[['home','Пульс'],['inbox','Из ChatGPT'],['clock','Журнал'],['shield','Доступ']].map(([key,title])=>
 btn('tab-'+key,i(key)+title+(key==='inbox'&&items.length?'<b>'+items.length+'</b>':''),key===section?'active':'')).join('')
 on('tab-home',()=>home());on('tab-inbox',inbox);on('tab-clock',journal);on('tab-shield',settings)
}
function render(html,key='home'){
 cleanup?.();cleanup=null;voice.stopVoice();recording=null
 $('#toast').hidden=true
 section=key
 header.innerHTML='<button class="brand" id="brand">'+i('home')+'<span>ArtSoul <strong>Pulse</strong></span></button>'+
 (vault?'<div class="topControls">'+(key==='companion'||html.includes('id="speak"')?'':'<button id="say" aria-label="Голосовая команда">'+i('mic')+'</button>')+btn('status',vault.guest?'Демо '+i('shield'):i('lock')+' Закрыть','status')+'</div>':'')
 on('say',dictate)
 on('brand',()=>vault&&home());on('status',()=>vault.guest?settings():lock())
 drawNav()
 main.innerHTML=html;on('back',()=>home())
 window.scrollTo(0,0)
}
function resetTimer(){
 clearTimeout(timer)
 if(vault)timer=setTimeout(lock,120000)
}
function lock(){
 voice.reset();epoch++;busy=false;vault=null;items=[];connected=false;pending='';code='';mediaUntil=0
 clearTimeout(timer);pollId++
 if(exists)return login()
 vault=guest();home()
}
for(const ev of ['pointerdown','keydown','input'])window.addEventListener(ev,resetTimer,{passive:true})
window.addEventListener('gala-lock',lock)
function sharedText(){
 if(!vault||!android?.takeSharedText)return false
 const text=android.takeSharedText()
 if(!text)return false
 try{guard(text)}catch(err){notify(err.message);return false}
 pending=text;home()
 notify('Текст получен. Проверьте его и нажмите «Готово».')
 return true
}
window.addEventListener('gala-shared',sharedText)
window.addEventListener('pagehide',lock)
window.addEventListener('gala-input',ev=>{
 if(typeof ev.detail==='string'&&ev.detail.length<=4096){
  pending=ev.detail
  if(vault)home()
 }
})
// A system file picker can temporarily hide Safari. Conceal the UI and allow a short round trip.
let picking=0,hidden=0
document.addEventListener('click',ev=>{
 if(ev.target.type==='file')picking=Date.now()
},true)
document.addEventListener('change',ev=>{if(ev.target.type==='file')picking=0},true)
document.addEventListener('cancel',ev=>{if(ev.target.type==='file')picking=0},true)
if(!native)document.addEventListener('visibilitychange',()=>{
 if(document.hidden){
  hidden=Date.now();document.body.classList.add('covered')
  if(hidden-picking>2000)lock()
 }else{
  if(hidden&&Date.now()-hidden>60000)lock()
  picking=hidden=0;document.body.classList.remove('covered');poll()
 }
})
function login(then=home){
 vault=null
 render('<div class="intro">'+wave()+'<h1>'+(exists?'Войти в Pulse':'Защитите Pulse')+'</h1><p>'+(exists?'Введите фразу и PIN на этом устройстве.':'Для задач из чата и локального журнала создайте отдельную фразу и PIN. Восстановления нет.')+'</p></div>'+
 '<form id="gate" autocomplete="off"><label>Секретная фраза<input type="password" maxlength="160" minlength="12" placeholder="Минимум 12 символов" id="phrase" autocomplete="new-password" required></label>'+
 '<label>PIN-код<input type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6 цифр" autocomplete="new-password" id="pin" required></label>'+
 (!exists?'<label>Повторите PIN-код<input type="password" inputmode="numeric" maxlength="6" placeholder="Ещё раз" id="again" autocomplete="new-password" required></label>':'')+
 '<button class="primary" id="enter">'+i('lock')+(exists?'Разблокировать':'Включить защиту')+'</button></form>'+
 (!exists?btn('cancel','Вернуться в демо','quiet'):'')+'<p class="fine">Не сообщайте фразу и PIN голосовому помощнику. Они нужны только на этом экране.</p>')
 on('cancel',()=>{vault=guest();home()})
 $('#gate').onsubmit=async ev=>{
  ev.preventDefault()
  if(busy)return
  if(!exists&&$('#pin').value!==$('#again').value)return notify('Коды не совпадают.')
  const stamp=epoch
  busy=true;$('#enter').disabled=true;if($('#cancel'))$('#cancel').disabled=true
  try{
   const promise=access($('#phrase').value,$('#pin').value,!exists)
   ev.target.reset()
   const v=await promise
   exists=true
   if(epoch!==stamp){lock();return}
   vault=v;resetTimer();if(!sharedText())then();poll()
  }catch(err){if(stamp===epoch){login(then);notify(err.message)}}
  finally{busy=false}
 }
}
function home(){
 if(!vault)return
 render('<section class="hero"><button id="speak" aria-label="Продиктовать команду">'+wave()+'<span>'+i('mic')+'</span></button><h1 id="prompt">Что открыть?</h1></section>'+
 '<form id="commandbox"><input id="command" aria-label="Команда" autocomplete="off" placeholder="Например, открой YouTube Music" maxlength="12000"><button id="go">Готово</button></form>'+
 '<div id="inbound"></div><div class="featured">'+
 btn('companion',i('companion')+'<span>Искра<small>Поговорить</small></span>','feature')+
 btn('alarm',i('alarm')+'<span>Будильник<small>Время на сон</small></span>','feature')+
 '</div><div class="section"><h2>Действия</h2>'+btn('help',i('help')+' Примеры','quiet')+'</div>'+
 '<div class="grid">'+actions.map(k=>btn(k,badge(k)+(compact[k]||labels[k]),'action')).join('')+'</div>'+
 (vault.guest?'<p class="fine">Демо без сохранения. Для связи с чатом откройте «Из ChatGPT».</p>':''))
 if(pending){$('#command').value=pending;pending=''}
 for(const kind of actions)on(kind,()=>route(kind,$('#command').value))
 on('alarm',()=>route('alarm',$('#command').value))
 on('companion',()=>route('companion'))
 $('#commandbox').onsubmit=ev=>{
  ev.preventDefault()
  execute($('#command').value)
 }
 on('help',examples);on('speak',dictate);summary()
}
function examples(){
 const list=['Давай поговорим','Разбуди меня в семь утра','Будильник через восемь часов','Открой YouTube Music','Найди джаз на YouTube','Открой фотографии','Покажи видео','Включи камеру','Открой аудио','Позвони маме','Открой телефон','Напиши СМС','Открой почту','Пост в X: Первый тест Pulse','Заметка: послушать новый альбом','Открой сайт example.org','Открой заявление','Открой Telegram','Найди джаз в Apple Music','Найди подкасты','Найди в Википедии Самарканд','Проложи маршрут до Варшавы','Погода в Варшаве','Переведи на английский доброе утро','Открой журнал','Открой входящие','Открой настройки']
 render(back()+'<h1>Голосовые команды</h1><p>Нажмите на пример или продиктуйте свою команду на главной. Pulse распознаёт короткие фразы. Скажите «Включи озвучивание», чтобы слышать названия действий. Для управления кнопками голосом используйте «Настройки» › «Универсальный доступ» › «Управление голосом» на iPhone, если поддерживается ваш язык. Подтверждения остаются за вами.</p>'+
 list.map((x,j)=>btn('sample'+j,e(x))).join('')+
 '<p class="fine">Речь может обрабатываться сервисом диктовки. Не произносите секреты.</p>')
 list.forEach((s,j)=>on('sample'+j,()=>{pending=s;home()}))
}
function execute(text,fromVoice=false){
 if(!vault)return
 try{
  guard(text)
  const cmd=text.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/^(?:(?:искра|точка|галя)[, ]+)?(?:(?:через )?(?:пульс|pulse)[, ]+)?/,'')
  if(cmd==='заблокируй пульс')return lock()
  if(section==='alarm'&&/^(?:передай (?:будильник )?в часы|покажи подтверждение|сколько (?:мне )?(?:осталось )?(?:спать|времени|до будильника|времени до будильника))$/.test(cmd)){
   const message=cmd.startsWith('сколько')?cleanup.read():cleanup.requestReview()
   if(message){notify(message);if(fromVoice)voice.speak(message)}
   return
  }
  if(cmd==='включи озвучивание'||cmd==='выключи озвучивание'){speakEnabled=cmd.startsWith('включи');localStorage.setItem('pulse-say',speakEnabled?'1':'0');settings();say('Озвучивание включено');return}
  const key=screenFor(text)
  const navTo={clock:journal,home,inbox,shield:settings,help:examples}
  if(Object.hasOwn(navTo,key))return navTo[key]()
  let task
  if(key)task={kind:key,value:''}
  else if($('#alarm-time')&&/^(?:в |на |завтра |сегодня |\d{1,2}(?:[: ]|$)|семь |восемь )/.test(cmd))task=interpret('Будильник '+cmd)
  else task=interpret(text)
  route(task.kind,task.value,fromVoice)
  if(labels[task.kind]&&task.kind!=='alarm')say(labels[task.kind]+'. Проверьте действие на экране.')
 }catch(err){notify(err.message);if(fromVoice)say(err.message)}
}
async function dictate(){
 if(recording){voice.stopVoice();return}
 const btn=$('#speak')||$('#say'), prompt=$('#prompt')
 if(!btn)return
 recording=btn;btn.classList.add('listening')
 btn.setAttribute('aria-label','Остановить запись')
 if(prompt)prompt.textContent='Слушаю…'
 try{
  const result=await listen()
  if(recording!==btn||!vault)return
  if(!result)return notify('Нет голосовой команды.')
  if($('#command'))$('#command').value=result
  execute(result,true)
 }catch(err){
  if(recording!==btn)return
  $('#command')?.focus();notify(err.message)
 }finally{
  if(recording===btn){
   recording=null;btn.classList.remove('listening')
   btn.setAttribute('aria-label','Голосовая команда')
   if(prompt)prompt.textContent='Что открыть?'
  }
 }
}
function route(kind,value='',fromVoice=false){
 if(kind==='companion'){
  render('','companion')
  cleanup=mountCompanion(main,{back:home,notify,execute:text=>execute(text,true),listen,speak:voice.speak,stopVoice:voice.stopVoice})
  return
 }
 if(kind==='alarm'){
  render('','alarm')
  cleanup=mountAlarm(main,value,{back:home,notify,say:fromVoice?voice.speak:say})
  return
 }
 if(kind==='contact'&&value.length>60)value=''
 if(media.includes(kind)){
  render('')
  cleanup=mountMedia(main,kind,{notify,back:home,sendImage:native?undefined:sendImage})
 }else if(kind==='contact')contacts(value)
 else edit(kind,value)
}
function edit(kind,value=''){
 const multi=['note','x','form'].includes(kind)
 const placeholder=hints[kind]||'Поиск или пустая строка'
 render(back()+title(kind)+'<p>'+tips[kind]+'</p><label>'+(multi?'Текст':kind==='email'?'Адрес':['call','sms'].includes(kind)?'Номер телефона':kind==='web'?'Ссылка':'Поиск')+
 (multi?'<textarea rows="6" maxlength="12000" id="value"></textarea>':'<input id="value" maxlength="512" inputmode="'+(['call','sms'].includes(kind)?'tel':kind==='web'?'url':kind==='email'?'email':'text')+'">')+'</label>'+
 (kind==='call'?btn('pick',i('contact')+' Выбрать контакт'):'')+
 (kind==='form'?btn('sample','Пример заявления'):'')+
 btn('prepare',kind==='note'?'Сохранить заметку':'Проверить действие','primary')+
 (vault.guest?'<p class="fine">В демо журнал очищается при выходе из приложения.</p>':''))
 $('#value').placeholder=placeholder;$('#value').value=value
 on('pick',()=>contacts(''));on('sample',()=>$('#value').value=hints.form)
 on('prepare',()=>prepare(validate(kind,$('#value').value)))
}
function contacts(name){
 const hasPicker=native||navigator.contacts?.select
 render(back()+title('contact')+(name?'<div class="card">Запрос из команды · '+e(name)+'</div>':'')+
 '<p>Выберите человека и номер самостоятельно. Pulse не читает всю адресную книгу.</p>'+
 (hasPicker?btn('nativePick','Выбрать в контактах','primary'):'')+
 '<input type="file" id="vcf" accept=".vcf,text/vcard,text/x-vcard" hidden>'+
 btn('loadVcf','Открыть карточку .vcf',hasPicker?'secondary':'primary')+
 '<div id="numbers"></div><p class="fine">На iPhone откройте контакт, выберите «Поделиться контактом» и сохраните карточку в «Файлы». Откройте её здесь. Для разового звонка проще скопировать номер.</p>'+
 btn('manual','Вставить номер')+
 (!native?'<details><summary>Выбор через «Быстрые команды»</summary><p>Один раз создайте свою команду с именем Pulse Contact. Добавьте «Выбрать контакт», получение телефонных номеров, «Выбрать из списка», меню с выбранным номером и вариантами «Отмена» и «Позвонить». Только в ветку «Позвонить» поместите действие звонка на выбранный номер. Сначала протестируйте его с предупреждением вместо звонка.</p><p>Проверьте свою команду перед запуском. Она работает отдельно от Pulse.</p><a class="secondary" href="shortcuts://run-shortcut?name=Pulse%20Contact">Запустить Pulse Contact</a></details>':''))
 on('manual',()=>edit('call'));on('loadVcf',()=>$('#vcf').click())
 const box=$('#numbers')
 function choose(numbers){
  if(!box.isConnected)return
  const list=[...new Set(numbers.flatMap(n=>{try{return [validate('call',n).value]}catch{return []}}))]
  if(!list.length){notify('Не удалось выделить номер. Вставьте его вручную.');return}
  box.innerHTML='<p>Выберите номер для сверки</p>'+list.map((n,j)=>btn('num'+j,e(n))).join('')
  list.forEach((n,j)=>on('num'+j,()=>edit('call',n)))
 }
 on('nativePick',async()=>{
   if(android)return android.pickPhone()
   if(native)return native.postMessage(null)
   const result=await navigator.contacts.select(['tel'],{multiple:false})
   choose(result[0]?.tel||[])
 })
 $('#vcf').onchange=async ev=>{
  const file=ev.target.files[0];ev.target.value=''
  if(!file)return
  if(file.size>65536)return notify('Выберите одну карточку до 64 КБ.')
  try{
   const v=(await file.text()).replace(/\r?\n[ \t]/g,'')
   if((v.match(/^BEGIN:VCARD\s*$/gim)||[]).length!==1)throw Error()
   choose([...v.matchAll(/^(?:item\d+\.)?TEL(?:;[^:\r\n]*)?:(?:tel:)?([^\r\n]+)$/gim)].map(m=>m[1]))
  }catch{notify('Нужна одна карточка контакта в формате vCard.')}
 }
}
window.addEventListener('gala-phone',ev=>{if(vault&&$('#numbers')&&ev.detail)edit('call',ev.detail)})
async function save(next,after){
 if(busy||!vault)return
 busy=true
 const stamp=epoch
 try{
  await vault.save(next)
  if(stamp===epoch){vault.items=next;after()}
 }catch(err){if(stamp===epoch){lock();notify(err.message)}}
 finally{if(stamp===epoch)busy=false}
}
function prepare(proposal){
 const prior=vault.items.find(t=>t.kind===proposal.kind&&t.value===proposal.value&&['draft','unknown'].includes(t.state))
 if(prior){review(prior);notify('Уже есть похожая задача. Проверьте её статус.');return}
 if(vault.items.length>=200)throw Error('Удалите завершённые записи из журнала.')
 const t={...proposal,id:uuid7(),created:Date.now(),state:proposal.kind==='note'?'saved':'draft'}
 return save([t,...vault.items],()=>review(t))
}
function review(task,approved=false){
 const {kind,value,state}=task
 const link=href(task)
 const label={x:'Открыть редактор X',call:'Вызвать '+value,sms:'Открыть Сообщения',email:'Открыть Почту',maps:'Открыть Карты',form:'Открыть сайт',web:'Открыть сайт'}
 const text=kind==='form'?JSON.stringify(JSON.parse(value),null,2):value||labels[kind]
 render(back()+title(kind)+'<div class="card task" dir="auto">'+e(text)+'</div>'+
 (link?'<p class="fine">'+e(link.startsWith('https:')?new URL(link).hostname:labels[kind])+' · '+e(date(task.created))+'</p>':'')+
 (['x','note','form'].includes(kind)?btn('copy',i('copy')+' Скопировать'):'')+
 '<p>'+(kind==='note'&&vault.guest?'Заметка в демо исчезнет при блокировке.':tips[kind]||'Проверьте запрос и приложение.')+'</p>'+
 (state==='draft'?btn('allow',i('shield')+' Разрешить один раз','primary')+btn('dismiss','Отменить'):
 approved?'<a id="open" class="primary" rel="noopener noreferrer" href="'+e(link)+'">'+e(label[kind]||'Открыть '+labels[kind])+'</a><p class="fine">Переход может открыть сайт вместо приложения. Если уйти с этого экрана, ссылка будет закрыта.</p>':
 state==='unknown'?'<p class="warning">Разрешение выдано. Проверьте итог в другом приложении перед повтором.</p>'+btn('close','Я проверил, закрыть задачу','primary'):
 '<div class="row">'+i('check')+states[state]+'</div>'+btn('delete','Удалить запись')))
 const update=(state,go)=>{
  const updated={...task,state}
  return save(vault.items.map(t=>t.id===updated.id?updated:t),()=>go(updated))
 }
 on('allow',()=>update('unknown',t=>review(t,true)))
 on('dismiss',()=>update('cancelled',journal))
 on('close',()=>update('closed',journal))
 on('delete',()=>save(vault.items.filter(t=>t.id!==task.id),journal))
 on('copy',()=>copy(value))
 const a=$('#open')
 if(a){
  a.oncontextmenu=a.ondragstart=()=>false
  a.onclick=ev=>{
   if(!ev.isTrusted||!vault||a.dataset.used){ev.preventDefault();return}
   a.dataset.used='true'
   setTimeout(()=>{a.removeAttribute('href');if(vault&&a.isConnected)review(task)},0)
  }
 }
}
async function copy(text){
 try{await navigator.clipboard.writeText(text);notify('Скопировано в системный буфер.')}
 catch{const area=document.createElement('textarea');area.value=text;main.append(area);area.select();notify('Скопируйте выделенный текст вручную.')}
}
function journal(){
 render('<h1>Журнал</h1><p>'+(vault.guest?'В демо задачи исчезают при блокировке.':'Задачи хранятся на этом устройстве. Статус внешнего действия проверяете вы.')+'</p>'+
 (vault.items.map((t,j)=>btn('task'+j,badge(t.kind)+'<span>'+labels[t.kind]+'<small>'+states[t.state]+' · '+date(t.created)+'</small></span>','entry')).join('')||'<div class="card">Пока нет задач</div>'),'clock')
 vault.items.forEach((t,j)=>on('task'+j,()=>review(t)))
}
function settings(){
 render('<h1>Доступ</h1><p>ArtSoul Pulse · 0.3</p>'+
 '<div class="card">'+(vault.guest?'Демо без личного журнала. Для входящих задач включите защиту.':'Локальный журнал зашифрован. Автоблокировка через 2 минуты бездействия или при уходе из приложения.')+'</div>'+
 (vault.guest?btn('setup','Создать фразу и PIN','primary'):btn('lock','Заблокировать','primary'))+
 btn('voice',speakEnabled?'Выключить озвучивание':'Включить озвучивание')+
 '<p>Озвучиваются названия действий и время на сон. У Искры свои настройки разговора. Речь может обрабатывать поставщик сервиса. Системное разрешение даёте вы.</p>'+
 '<h2>Что хранится</h2><p>Ключ журнала зависит от фразы и PIN. Оба вводятся только здесь. Сброса нет. Очистка данных удалит журнал. При выборе файла Safari может оставлять сеанс открытым до минуты. Защита журнала не заменяет блокировку телефона.</p>'+
 (native?'':'<p>Для облачной очереди используется аккаунт ChatGPT. Фраза защищает локальный журнал, а не аккаунт или облачную очередь. Черновики доступны 30 минут. При приёме или отклонении текст удаляется из очереди. Снимок доступен до 10 минут. Просроченные записи очищаются при следующем действии в сервисе.</p>')+
 '<p>Не используйте прототип для платежей и секретных данных. Проверяйте номера и адреса перед переходом.</p>','shield')
 on('lock',lock);on('setup',()=>login())
 on('voice',()=>{speakEnabled=!speakEnabled;localStorage.setItem('pulse-say',speakEnabled?'1':'0');settings();say('Озвучивание включено')})
}
let speakEnabled=localStorage.getItem('pulse-say')==='1'
function say(text){
 if(speakEnabled)return voice.speak(text)
}
async function api(name,data){
 const res=await fetch('./api/'+name,data?{method:'POST',headers:{'Content-Type':'application/json','X-Pulse':'1'},body:JSON.stringify(data)}:{cache:'no-store'})
 if(!res.ok||!res.headers.get('content-type')?.includes('json'))throw Error(res.status===409?'Эта задача уже принята или устарела.':'Проверьте вход через ChatGPT и соединение.')
 return res.json()
}
async function poll(){
 if(!vault||vault.guest||native||document.hidden)return
 const seq=++pollId,stamp=epoch
 try{
  const result=await api('inbox')
  if(seq!==pollId||stamp!==epoch)return
  connected=true;items=result.items;mediaUntil=result.mediaUntil
  if(!mediaUntil)code=''
 }catch{if(seq!==pollId||stamp!==epoch)return;connected=false;items=[]}
 summary();drawNav()
}
function summary(){
 if($('#inbound')){
  $('#inbound').innerHTML=items.length?btn('unread',i('inbox')+' Задачи из ChatGPT · '+items.length,'incoming'):''
  on('unread',inbox)
 }
 if(!$('#queue'))return
 $('#queue').innerHTML=(connected?'<p class="signal">Очередь доступна · '+date(Date.now())+'</p>':'<p>Нет связи с очередью. Обновите после входа.</p>')+
 (mediaUntil>Date.now()?'<div class="card">Доступ к снимку до '+e(date(mediaUntil))+(code?'<strong class="code">'+code+'</strong>':'')+btn('revoke','Отозвать снимок')+'</div>':'')+
 (items.map(t=>btn('q'+t.id,badge(t.kind)+'<span>'+e(labels[t.kind])+'<small>'+date(t.created)+' · Открыть запрос</small></span>','entry')).join('')||(connected?'<div class="card">Новых задач нет</div>':''))
 for(const t of items)on('q'+t.id,()=>proposal(t))
 on('revoke',revoke)
}
function inbox(){
 render('<h1>Из ChatGPT</h1>'+
 (android?'<p>Выделите команду в чате и нажмите «Поделиться» → ArtSoul Pulse или вставьте её на главной. Перед выполнением проверьте текст. Облачная очередь доступна в веб-версии.</p>':
 native?'<p>Эта локальная сборка принимает текст через «Быстрые команды» и Siri. Для облачной очереди откройте веб-версию.</p>':
 vault.guest?'<p>Войдите под тем же аккаунтом ChatGPT и задайте локальную фразу и PIN для этого браузера.</p>'+btn('protect','Включить защиту','primary'):
 '<div id="queue"></div>'+btn('refresh','Обновить'))+
 '<h2>Как передать команду</h2><p>В чате подключите ArtSoul Pulse, если он доступен. Попросите использовать инструмент pulse_prepare.</p><div class="card">Через ArtSoul Pulse найди джаз в YouTube Music. Передай задачу на мой телефон.</div>'+
 btn('example',i('copy')+' Скопировать просьбу')+
 '<p>Откройте Pulse и примите задачу. Если плагин недоступен, вставьте ответ в поле на главной. Приложение не управляет телефоном в фоне.</p>','inbox')
 on('protect',()=>login(inbox));on('refresh',poll);on('example',()=>copy('Вызови ArtSoul Pulse, инструмент pulse_prepare, kind music, value jazz. Дай ссылку на входящие.'))
 summary();poll()
}
function proposal(t){
 const clean=validate(t.kind,t.value)
 render(back()+title(t.kind)+'<p>Из ChatGPT · '+date(t.created)+'</p><div class="card task">'+e(t.value||labels[t.kind])+'</div><p>Принять в Pulse для проверки? Внешнее действие потребует отдельного подтверждения.</p>'+btn('receive','Принять','primary')+btn('reject','Отклонить'),'inbox')
 const resolve=async status=>{
  const stamp=epoch
  await api('resolve',{id:t.id,status})
  if(stamp!==epoch)return
  items=items.filter(x=>x.id!==t.id)
  if(status==='dismissed')inbox()
  else if(media.includes(t.kind)||t.kind==='contact'||t.kind==='alarm')route(t.kind,clean.value)
  else await prepare(clean)
  poll()
 }
 on('receive',()=>resolve('received'));on('reject',()=>resolve('dismissed'))
}
async function revoke(){
 const stamp=epoch
 await api('remove-image',{})
 if(stamp===epoch){code='';mediaUntil=0;inbox();notify('Снимок удалён из очереди.')}
}
async function sendImage(image){
 if(vault.guest){
  if(confirm('Чтобы передать изображение, сначала настройте локальный вход. После этого выберите снимок заново. Перейти к настройке?'))login(()=>route('photo'))
  return
 }
 if(!confirm('Передать уменьшенную копию этого кадра в личную очередь Pulse на 10 минут? Предыдущий снимок будет заменён. Чат получит его только по одноразовому коду.'))return
 const stamp=epoch
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,1080/Math.max(image.naturalWidth,image.naturalHeight))
 canvas.width=Math.max(1,Math.round(scale*image.naturalWidth));canvas.height=Math.max(1,Math.round(scale*image.naturalHeight))
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
 let jpeg
 for(const q of [.84,.65,.42,.23]){jpeg=canvas.toDataURL('image/jpeg',q).split(',')[1];if(jpeg.length<=400000)break}
 canvas.width=0
 if(!jpeg||jpeg.length>400000){notify('Кадр слишком большой. Попробуйте другое фото.');return}
 const res=await api('share-image',{jpeg})
 if(stamp!==epoch)return
 ++pollId
 code=res.code;mediaUntil=res.expires
 const request='Используй ArtSoul Pulse, инструмент pulse_view_image. Код снимка '+code+'. Опиши, что видишь.'
 render(back()+'<h1>Снимок готов</h1><p>Вставьте просьбу в свой чат с подключённым ArtSoul Pulse. Код действителен до '+date(mediaUntil)+' и только для этого аккаунта.</p><div class="card task">'+e(request)+'</div>'+btn('copy',i('copy')+' Скопировать просьбу','primary')+btn('revoke','Отозвать снимок')+'<p class="fine">Это одноразовый код снимка. Не вводите PIN телефона и секретную фразу в чате. После просмотра копия может оставаться в переписке.</p>','inbox')
 on('copy',()=>copy(request));on('revoke',revoke)
}
function launch(){
 const current=new URL(location.href)
 const key=current.searchParams.get('open')||current.hash.slice(1)
 if(!native && key){
  try{history.replaceState(null,'',current.pathname)}catch{}
 }
 if(key==='inbox')return inbox()
 if(key==='voice')return examples()
 if(actions.includes(key)||key==='companion'||key==='alarm')return route(key)
 home()
}
window.addEventListener('hashchange',()=>{if(vault&&location.hash)launch()})
async function boot(){
 try{
  exists=await openDB()
  if(exists)login(launch)
  else{vault=guest();if(!sharedText())launch()}
  setInterval(poll,15000)
 }catch{main.innerHTML='<h1>Хранилище недоступно</h1><p>Разрешите хранение данных сайта в Safari и перезагрузите страницу.</p>'}
}
boot()
