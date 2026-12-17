import {mountHub,deliveryStatus} from './linked-hub.js'
import {appLinks} from './app-link.js'
import {remoteRequest} from './remote-voice.js'
import {saveVerifiedNote} from './note-result.js'
import {linkAction,alarmValue,resultScreen,receiveProof,receiptFragment} from './results.js'
import {pickLocale,deviceLanguages,assistantName,defaultName,lang,locale,isEN,preference,savePreferences,stripName,t as tr} from './locale.js'
import {phraseMarkup,bindPhrases} from './phrases.js'
import {quick,createStandby} from './controls.js'
import {createPlanModel,planStatus} from './plan.js'
import {normalizeRequest,isOpenRequest,isStructuredRequest,telegramSearch,readerAllowed,labels,validate,interpret,href,uuid7,screenFor,guard} from './core.js'
import {takeHandoff,appURL,fromFragment,verifySite} from './handoff.js'
import {mountAlarm,anchorAlarm,alarmFromLink,handoffAlarm,mountScheduled,alarmShift} from './alarm.js'
import {mountCompanion} from './companion.js'
import {attachLocalSpeech,modelPanel} from './local-listen.js'
import {mountMicTest} from './mic-test.js'
import {mountWorkspace,workspaceCommand} from './workspace.js'
import {mountLauncher} from './launcher.js'
import {mountDevice,mountInstall,setupLink,staticMode} from './device.js'
import {createVoice} from './voice.js'
import {icon as i,escape as e,wave} from './ui.js'
import {access,openDB,resume,forgetTrust} from './vault.js'
import {networkTag} from './network.js'
import {watchNetwork} from './netwatch.js'
import {mountMedia} from './media.js'

const $=sel=>document.querySelector(sel)
const main=$('main'),nav=$('nav'),header=$('header')
const android=window.PulseAndroid
const native=android||window.webkit?.messageHandlers?.pickPhone
const queueEnabled=!native&&!staticMode
const hosted=staticMode&&!native&&document.querySelector('meta[name="pulse-account"]')?.content||''
const loginTarget=staticMode&&!native&&document.querySelector('meta[name="pulse-login"]')?.content||''
const webLogin=/^https:\/\/[a-z\d.-]+\.chatgpt\.site\/$/.test(loginTarget)?loginTarget:''
let siteOK=true,siteCheck=0,reviewId=''
const webExit=()=>'<a id="web-exit" href="/signout-with-chatgpt" target="_top" class="secondary">'+tr('Выйти из аккаунта на сайте','Sign out of this site')+'</a>'
function bindExit(){
 const a=$('#web-exit')
 if(!a||!hosted)return
 a.onclick=async ev=>{
  ev.preventDefault()
  const url=a.href
  siteCheck++;siteOK=false
  const old=profile
  lock()
  try{await forgetTrust(old)}finally{location.replace(url)}
 }
}
async function recheckSite(){
 if(!hosted||document.hidden||!siteOK)return
 const seq=++siteCheck
 const ok=await verifySite(hosted)
 if(seq!==siteCheck||document.hidden)return
 if(ok){if(pausedTrust)tryResume();return}
 await endWebSession()
}
async function endWebSession(){
 siteCheck++
 siteOK=false
 pausedTrust=false
 lock()
 await forgetTrust(profile).catch(()=>{})
 render('<h1>'+tr('Проверьте вход','Check sign-in')+'</h1><p>'+tr('Сеанс изменился или связь потеряна. Войдите снова.','Your session changed or the connection was lost. Sign in again.')+'</p><a class="primary" href="/" target="_top">'+tr('Проверить аккаунт','Check account')+'</a>')
}
if(hosted)setInterval(recheckSite,60000)
function openInstalled(data){
 const link=appURL(data)
 if(link&&!native&&vault&&sameAccount())location.assign(link)
}
function handleHandoff(){
 if(!vault||!native||document.hidden||!sameAccount())return false
 const draft=takeHandoff(window)
 if(!draft)return false
 openTalk=false
 if(draft.talk)route('companion')
 else if(draft.ticket)route('alarm',alarmValue(draft.at),false,{offer:draft})
 else route('alarm',handoffAlarm(draft))
 return true
}
window.addEventListener('pulse-handoff',handleHandoff)
document.documentElement.lang=lang
nav.setAttribute('aria-label',tr('Разделы','Sections'))
android?.setLanguage?.(lang)
const localSpeech=attachLocalSpeech()
const voice=createVoice()
const listen=async (onStatus,mode)=>{
 const result=await voice.listen(false,onStatus,mode)
 if(result&&vault)resetTimer()
 return result
}
const media=['photo','video','camera','audio']
const actions=['photo','video','camera','audio','youtube','music','apple','maps','contact','call','sms','email','x','web','note','form','podcast','weather','translate','telegram','wiki']
const compact={translate:tr('Перевод','Translate'),music:'YT Music',apple:'Apple Music',contact:tr('Контакты','Contacts')}
const states={draft:tr('На проверке','Review'),unknown:tr('Проверьте итог','Check the result'),closed:tr('Закрыто','Closed'),saved:tr('Сохранено','Saved'),cancelled:tr('Отменено','Cancelled')}
const tips={
 podcast:tr('Откройте Apple Podcasts или найдите передачу по названию.','Open Apple Podcasts or search by title.'),
 wiki:tr('Поищите статью в русской Википедии.','Search for an article on Wikipedia.'),telegram:tr('Укажите публичное имя пользователя или канала. Сообщение не отправляется.','Enter a public Telegram username or channel. No message is sent.'),
 translate:tr('Текст передаётся в Google Переводчик в адресе страницы. Не указывайте личные данные.','Google Translate receives this text in the URL. Avoid private information.'),weather:tr('Откроется поиск прогноза погоды Google по указанному месту.','Look up a local weather forecast on Google.'),
 x:tr('Откроется редактор X. Текст попадёт в ссылку. Проверьте аккаунт и нажмите «Опубликовать» в X.','X will open the editor with the text in the link. Verify the account before posting.'),
 call:tr('Сверьте номер. Вызов нужно подтвердить на телефоне.','Verify the number. Confirm the call on your phone.'),sms:tr('Откроется диалог с этим номером. Текст и отправка остаются за вами.','Opens Messages with this recipient. You write and send the message.'),
 email:tr('Откроется черновик письма на этот адрес.','Create an email draft to this address.'),web:tr('Сверьте адрес перед переходом. Не вводите секреты по ссылкам из чата.','Check the address before proceeding. Never enter secrets through a link in chat.'),
 form:tr('Скопируйте поля для отдельного расширения Pulse или заполните их вручную. Сайт может сразу прочитать введённые данные.','Copy these fields for the Pulse extension or fill them out yourself. The site can read any values you enter.'),
 note:tr('Заметка сохраняется только на этом устройстве.','Your note stays on this device.'),maps:tr('Откроется поиск в Apple Картах.','Search in Apple Maps.'),
 youtube:tr('Оставьте поле пустым для главной YouTube. Рекомендации видны только в YouTube.','Leave blank to open YouTube Home. Your recommendations stay in YouTube.'),music:tr('Введите трек или исполнителя. Пустое поле откроет YouTube Music.','Enter a track or artist. Leave blank to open YouTube Music.'),apple:tr('Введите трек или исполнителя. Пустое поле откроет Apple Music.','Enter a track or artist. Leave blank to open Apple Music.')
}
const hints={wiki:tr('Запрос','Search'),weather:tr('Город','City'),translate:tr('Текст на русском','Text to translate'),telegram:'@username',x:tr('Текст поста','Post text'),web:'https://example.org/',note:tr('Что запомнить?','What should I remember?'),call:'+48 000 000 000',sms:'+48 000 000 000',email:'name@example.org',maps:tr('Место или адрес','Place or address'),form:tr('{"site":"https://example.org/path","fields":{"Имя":"Анна","Город":"Варшава"}}','{"site":"https://example.org/path","fields":{"Name":"Alex","City":"Warsaw"}}')}
let hub=null,lastDelivery=null
let vault,exists=false,busy=false,epoch=0,cleanup,timer,toast,section,pending='',recording,items=[],connected=false,mediaUntil=0,code='',pollId=0
const guest=()=>({items:[],guest:true,save:async()=>{}})
const notify=msg=>{
 const node=$('#toast')
 node.hidden=false;node.textContent=msg
 clearTimeout(toast);toast=setTimeout(()=>node.hidden=true,4400)
}
const btn=(id,title,cls='secondary')=>'<button type="button" class="'+cls+'" id="'+id+'">'+title+'</button>'
const badge=k=>'<span class="badge '+k+'">'+i(k)+'</span>'
const date=t=>new Date(t).toLocaleString(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const back=()=>btn('back',i('close')+tr(' Закрыть',' Close'),'quiet')
const title=k=>'<div class="line">'+badge(k)+'<h1>'+labels[k]+'</h1></div>'
function on(id,fn){
 const node=$('#'+id)
 if(node)node.onclick=async ev=>{try{await fn(ev)}catch(err){notify(err.message)}}
}
function drawNav(){
 nav.hidden=!vault
 if(!vault)return
 nav.innerHTML=[['home',tr('Пульс','Pulse')],['inbox',queueEnabled?tr('Из ChatGPT','ChatGPT'):tr('Мой ChatGPT','My ChatGPT')],['clock',tr('Журнал','History')],['shield',tr('Доступ','Settings')]].map(([key,title])=>
 btn('tab-'+key,i(key)+title+(key==='inbox'&&items.length?'<b>'+items.length+'</b>':''),key===section?'active':'')).join('')
 on('tab-home',()=>home());on('tab-inbox',inbox);on('tab-clock',journal);on('tab-shield',settings)
}
function render(html,key='home'){
 if(!standbyNavigation)standby.stop()
 cleanup?.();cleanup=null;voice.stopVoice();recording=null
 $('#toast').hidden=true
 section=key
 header.innerHTML='<button class="brand" id="brand">'+i('home')+'<span>ArtSoul <strong>Pulse</strong></span></button>'+
 (vault?'<div class="topControls">'+(key==='companion'||html.includes('id="voice-pack"')||html.includes('id="speak"')?'':tr('<button id="say" aria-label="Голосовая команда">','<button id="say" aria-label="Voice command">')+i('mic')+'</button>')+btn('status',vault.guest?tr('Гость ','Guest ')+i('shield'):i('lock')+tr(' Закрыть',' Close'),'status')+'</div>':'')
 on('say',dictate)
 on('brand',()=>vault&&home());on('status',()=>vault.guest?settings():explicitLock())
 drawNav()
 main.innerHTML=html;on('back',()=>home())
 window.scrollTo(0,0)
}
function resetTimer(){
 clearTimeout(timer)
 if(vault&&!vault.trustId)timer=setTimeout(()=>{if(hub?.running()&&!document.hidden)resetTimer();else lock()},120000)
}
let openTalk=false
let profile='', session=null, watch, pausedTrust=false, initialized=false
const nativePlan=()=>native?planStatus():null
const sameAccount=()=>{
 if(hosted)return siteOK&&profile===hosted
 const info=nativePlan()
 return session===(info?.sessionId||null)&&profile===currentProfile(info)
}
const eligibleIP=()=>native?!!window.PulseChatPlan?.checkNetwork:staticMode&&!!(localSpeech||hosted)
const currentProfile=info=>info?.signedIn && /^(?:[\w-]{43}|[a-f0-9]{64})$/.test(info.profileId||'')?info.profileId:''
function activateVault(v,then){
 watch?.()
 vault=v
 pausedTrust=false
 if(v.trustId)watch=watchNetwork({
  check:v.check,
  invalidate(){
   if(vault!==v)return
   explicitLock()
   notify(tr('Сеть изменилась или недоступна. Введите пароль и PIN.','The network changed or is unavailable. Enter your password and PIN.'))
  }
 })
 resetTimer()
 if(!handleHandoff()&&!handleTalk()&&!sharedText())then()
 poll()
}
async function tryResume(then=home){
 const stamp=epoch
 if(document.hidden||vault||busy||!exists||!eligibleIP())return false
 pausedTrust=false
 busy=true
 if($('#enter'))$('#enter').disabled=true
 try{
  const v=await resume(profile,networkTag)
  if(stamp!==epoch||document.hidden||vault||!v)return false
  // The account can change in another tab while the public IP is checked.
  if(hosted&&!(await verifySite(hosted))){
   if(stamp===epoch)await endWebSession()
   return false
  }
  if(stamp!==epoch||document.hidden||vault)return false
  if(!sameAccount()){connectionChanged();return false}
  activateVault(v,then)
  return true
 }catch(err){
  if(stamp===epoch)notify(err.message)
  return false
 }finally{
  if(stamp===epoch){busy=false;if($('#enter'))$('#enter').disabled=false}
 }
}
function explicitLock(){
 android?.stopBackground?.()
 pausedTrust=false
 if(vault?.trustId)forgetTrust(profile,vault.trustId).catch(()=>notify(tr('Не удалось удалить быстрый вход.','Could not disable quick unlock.')))
 lock()
}
function lock(){
 reviewId='';lastDelivery=null
 window.webkit?.messageHandlers?.pulseDropReceipt?.postMessage(null)
 watch?.();watch=null;standby.stop();openTalk=false;planOptIn=false
 voice.reset();epoch++;busy=false;vault=null;items=[];connected=false;pending='';code='';mediaUntil=0
 clearTimeout(timer);pollId++
 if(exists||profile)return login()
 vault=guest();home()
}
for(const ev of ['pointerdown','keydown','input'])window.addEventListener(ev,resetTimer,{passive:true})
window.addEventListener('gala-lock',()=>{pausedTrust=!!vault?.trustId;lock()})
window.addEventListener('pulse-talk',()=>{
 if(vault)route('companion')
 else openTalk=true
})
function handleTalk(){
 if(!vault||!openTalk)return false
 openTalk=false;route('companion');return true
}
function sharedText(){
 if(!vault||!android?.takeSharedText)return false
 const text=android.takeSharedText()
 if(!text)return false
 try{guard(text)}catch(err){notify(err.message);return false}
 pending=text;home()
 notify(tr('Текст получен. Проверьте его и нажмите «Готово».','Text received. Check it, then tap Go.'))
 return true
}
window.addEventListener('gala-shared',sharedText)
window.addEventListener('pagehide',()=>{pausedTrust=pausedTrust||!!vault?.trustId;lock()})
window.addEventListener('pageshow',()=>{if(hosted)return recheckSite();if(pausedTrust&&!document.hidden)tryResume()})
window.addEventListener('gala-input',ev=>{
 if(typeof ev.detail==='string'&&ev.detail.length<=4096){
  pending=ev.detail
  if(vault)home()
 }
})
// A system file picker can temporarily hide Safari. Conceal the UI and allow a short round trip.
let picking=0,hidden=0
document.addEventListener('click',ev=>{
 if(ev.target.type==='file'){standby.stop();voice.stopVoice();picking=Date.now()}
},true)
document.addEventListener('change',ev=>{if(ev.target.type==='file')picking=0},true)
document.addEventListener('cancel',ev=>{if(ev.target.type==='file')picking=0},true)
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){standby.stop();voice.stopVoice()}
 if(!document.hidden){if(hosted)recheckSite();else if(pausedTrust)tryResume();else if(native)handleHandoff()}
 if(native)return
 if(document.hidden){
  hidden=Date.now();document.body.classList.add('covered')
  if(hosted||hidden-picking>2000){pausedTrust=pausedTrust||!!vault?.trustId;lock()}
 }else{
  if(vault&&hidden&&Date.now()-hidden>60000){pausedTrust=!!vault.trustId;lock();if(pausedTrust)tryResume()}
  picking=hidden=0;document.body.classList.remove('covered');poll()
 }
})
function login(then=home){
 watch?.();watch=null
 vault=null
 const trustChoice=eligibleIP()?'<section class="trust-choice"><label><input id="trust-device" type="checkbox"><span>'+tr('Доверять этому устройству','Trust this device')+'</span></label><p class="fine">'+
 tr('Быстрый вход до 30 дней при том же публичном IP. Любой с доступом к разблокированному устройству в этой сети сможет войти.',
    'Quick unlock for up to 30 days on the same public IP. Anyone using this unlocked device on that network can enter.')+'</p><p class="fine">'+
 tr('При входе, возврате и раз в минуту во время работы ipify увидит ваш IP. Пароль, PIN и аккаунт не передаются. При смене сети или сбое проверки потребуются оба секрета.',
    'At unlock, on return and every minute while active, ipify sees your IP. No password, PIN or account is sent. A changed IP or failed check requires both secrets.')+'</p></section>':''
 render('<div class="intro">'+wave()+'<h1>'+(exists?tr('Войти в Pulse','Unlock Pulse'):tr('Защитите Pulse','Protect Pulse'))+'</h1><p>'+(exists?tr('Введите фразу и PIN на этом устройстве.','Enter your passphrase and PIN on this device.'):tr('Для задач из чата и локального журнала создайте отдельную фразу и PIN. Восстановления нет.','Create a separate passphrase and PIN for chat tasks and local history. They cannot be recovered.'))+'</p></div>'+
 tr('<form id="gate" autocomplete="off"><label>Пароль или секретная фраза<input type="password" maxlength="160" minlength="12" placeholder="Минимум 12 символов" id="phrase" autocomplete="new-password" required></label>','<form id="gate" autocomplete="off"><label>Passphrase<input type="password" maxlength="160" minlength="12" placeholder="At least 12 characters" id="phrase" autocomplete="new-password" required></label>')+
 tr('<label>PIN-код<input type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6 цифр" autocomplete="new-password" id="pin" required></label>','<label>PIN<input type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6 digits" autocomplete="new-password" id="pin" required></label>')+
 (!exists?tr('<label>Повторите PIN-код<input type="password" inputmode="numeric" maxlength="6" placeholder="Ещё раз" id="again" autocomplete="new-password" required></label>','<label>Repeat PIN<input type="password" inputmode="numeric" maxlength="6" placeholder="Again" id="again" autocomplete="new-password" required></label>'):'')+
 trustChoice+'<button class="primary" id="enter">'+i('lock')+(exists?tr('Разблокировать','Unlock'):tr('Включить защиту','Enable protection'))+'</button></form>'+
 (hosted?webExit():profile?btn('gate-exit',tr('Выйти из ChatGPT','Sign out of ChatGPT'),'quiet'):!exists?btn('cancel',tr('Вернуться без входа','Continue as guest'),'quiet'):'')+tr('<p class="fine">Не сообщайте фразу и PIN голосовому помощнику. Они нужны только на этом экране.</p>','<p class="fine">Keep your passphrase and PIN private. Only enter them on this screen.</p>'))
 bindExit()
 on('gate-exit',()=>window.PulseChatPlan?.signOut())
 on('cancel',()=>{epoch++;busy=false;vault=guest();home()})
 $('#gate').onsubmit=async ev=>{
  ev.preventDefault()
  if(busy)return
  if(!exists&&$('#pin').value!==$('#again').value)return notify(tr('Коды не совпадают.','PINs do not match.'))
  const stamp=epoch
  busy=true;$('#enter').disabled=true;if($('#cancel'))$('#cancel').disabled=true
  try{
   if(hosted&&!(await verifySite(hosted))){
    if(stamp===epoch){ev.target.reset();await endWebSession()}
    return
   }
   if(stamp!==epoch||document.hidden)return
   const tagger=$('#trust-device')?.checked?networkTag:null
   const promise=access($('#phrase').value,$('#pin').value,!exists,{profile,tagger,active:()=>stamp===epoch&&!document.hidden&&sameAccount()})
   ev.target.reset()
   const v=await promise
   if(epoch!==stamp||document.hidden)return
   if(hosted&&!(await verifySite(hosted))){
    if(stamp===epoch)await endWebSession()
    return
   }
   if(epoch!==stamp||document.hidden)return
   if(!sameAccount())return connectionChanged()
   exists=true
   activateVault(v,then)
   if(tagger&&!v.trustId)notify(tr('Быстрый вход недоступен. Повторный вход потребует пароль и PIN.','Quick unlock is unavailable. Use your password and PIN next time.'))
  }catch(err){if(stamp===epoch){login(then);notify(err.message)}}
  finally{if(stamp===epoch)busy=false}
 }
}
const devicesButton=()=>queueEnabled?btn('devices',i('device')+tr(' Связанные устройства',' Linked devices')):''
function linkedDevices(){
 if(!vault||!queueEnabled)return
 if(vault.guest)return login(linkedDevices)
 const stamp=epoch,v=vault
 render(back()+'<section id="pairing"><div id="linked-hub"></div><div id="receiver-hub"></div><section id="test-hub"></section></section>','inbox')
 hub=mountHub($('#pairing'),{api,notify,copy,review:proposal,poll,active:()=>stamp===epoch&&vault===v&&!document.hidden})
 cleanup=()=>{hub.stop();hub=null}
}
function home(){
 if(!vault)return
 render(tr('<section class="hero"><button id="speak" aria-label="Продиктовать команду">','<section class="hero"><button id="speak" aria-label="Dictate a command">')+wave()+'<span>'+i('mic')+tr('</span></button><h1 id="prompt">Что открыть?</h1></section>','</span></button><h1 id="prompt">What should I open?</h1></section>')+
 tr('<form id="commandbox"><input id="command" aria-label="Команда" autocomplete="off" placeholder="Например, открой YouTube Music" maxlength="12000"><button id="go">Готово</button></form>','<form id="commandbox"><input id="command" aria-label="Command" autocomplete="off" placeholder="Try “Open YouTube Music”" maxlength="12000"><button id="go">Go</button></form>')+
 '<div id="voice-help" hidden role="status"></div>'+
 '<div class="voice-links">'+btn('tune-voice',i('mic')+tr(' Голос',' Voice setup'),'quiet')+btn('work-ai',i('companion')+tr(' Задача для ИИ',' AI task'),'quiet')+'</div>'+
 '<div id="scheduled" hidden></div><div id="inbound"></div><div class="featured">'+
 btn('companion',i('companion')+'<span><strong>'+e(assistantName())+'</strong><small>'+tr('Голосовой чат','Voice chat')+'</small></span>','feature')+
 btn('alarm',i('alarm')+tr('<span>Будильник<small>Время на сон</small></span>','<span>Alarm<small>Time to sleep</small></span>'),'feature')+
 '</div><div class="standby-row">'+btn('standby',i('mic')+tr('Слушать по имени','Listen for my wake name'),'quiet')+
 btn('prefs',i('sliders')+tr('Настроить','Settings'),'quiet')+'</div>'+devicesButton()+setupLink()+'<div class="section"><h2>'+tr('Действия','Actions')+'</h2>'+btn('help',i('help')+tr(' Примеры',' Examples'),'quiet')+'</div>'+
 '<div class="grid">'+actions.map(k=>btn(k,badge(k)+(compact[k]||labels[k]),'action')).join('')+'</div>'+
 (vault.guest&&!staticMode?tr('<p class="fine">Демо без сохранения. Для связи с чатом откройте «Из ChatGPT».</p>','<p class="fine">Demo mode. Nothing is saved. Open ChatGPT to connect.</p>'):''))
 cleanup=mountScheduled($('#scheduled'),uuid7)
 on('devices',linkedDevices)
 linkSetup()
 on('tune-voice',()=>route('listen'));on('work-ai',()=>route('workspace'))
 if(pending){$('#command').value=pending;pending=''}
 for(const kind of actions)on(kind,()=>route(kind,$('#command').value))
 on('alarm',()=>route('alarm',$('#command').value))
 on('companion',()=>route('companion'))
 $('#commandbox').onsubmit=ev=>{
  ev.preventDefault()
  execute($('#command').value)
 }
 on('standby',startStandby);on('prefs',settings);on('help',examples);on('speak',dictate);summary()
}
function linkSetup(){
 on('device',()=>route('device'));on('install',()=>route('install'))
}
function examples(){
 const list=isEN?['Check my phone','How to install Pulse','Let’s talk','Set an alarm for 7 AM','Wake me up in eight hours','Open YouTube Music','Find jazz on YouTube','Open photos','Show videos','Open camera','Open audio','Next track','Volume up','Scroll down','Go back','Call mom','Open phone','Open SMS','Open email','Post on X: First test','Note: Listen to a new album','Open website example.org','Read article Paris','Open form','Open Telegram','Find jazz on Apple Music','Open podcasts','Search Wikipedia for Warsaw','Directions to Prague','Weather in London','Translate good morning to English','Open history','Open inbox','Open settings']:
 ['Проверь телефон','Как установить Пульс','Давай поговорим','Разбуди меня в семь утра','Будильник через восемь часов','Открой YouTube Music','Найди джаз на YouTube','Открой фотографии','Покажи видео','Включи камеру','Открой аудио','Следующий трек','Громче','Прокрути вниз','Назад','Позвони маме','Открой телефон','Напиши СМС','Открой почту','Пост в X: Первый тест Pulse','Заметка: послушать новый альбом','Открой сайт example.org','Читай статью Париж','Открой заявление','Открой Telegram','Найди джаз в Apple Music','Найди подкасты','Найди в Википедии Самарканд','Проложи маршрут до Варшавы','Погода в Варшаве','Переведи на английский доброе утро','Открой журнал','Открой входящие','Открой настройки']
 render(back()+'<h1>'+tr('Голосовые команды','Voice commands')+'</h1><p>'+tr('Выберите пример или продиктуйте команду. В режиме ожидания начните с имени «','Pick an example or dictate a command. In standby, start with “')+e(assistantName())+tr('». Подтверждения и системные разрешения остаются за вами.','”. Approve actions and system permissions yourself.')+'</p>'+
 list.map((x,j)=>btn('sample'+j,e(x))).join('')+
 tr('<p class="fine">Речь может обрабатываться сервисом диктовки. Не произносите секреты.</p>','<p class="fine">A speech provider may process your voice. Never dictate secrets.</p>'))
 list.forEach((s,j)=>on('sample'+j,()=>{pending=s;home()}))
}
let voiceReply=Promise.resolve(),standbyNavigation=false
const indicatorNode=document.createElement('aside')
indicatorNode.id='standby-bar';indicatorNode.hidden=true
indicatorNode.innerHTML='<span role="status"></span>'+btn('stop-standby',tr('Стоп','Stop'),'quiet')
document.body.append(indicatorNode)
const standby=createStandby({
 listen:()=>voice.listen(true), speak:voice.speak, stopVoice:voice.stopVoice,
 active:()=>!!vault&&!document.hidden,
 indicator:text=>{
  indicatorNode.hidden=!text
  indicatorNode.querySelector('span').textContent=text
  document.body.classList.toggle('hands-free',!!text)
  if($('#standby'))$('#standby').setAttribute('aria-pressed',String(!!text))
 },
 async onCommand(command){
  resetTimer()
  voiceReply=Promise.resolve()
  standbyNavigation=true
  try{execute(command,true)}finally{standbyNavigation=false}
  await voiceReply
  return !!vault&&!document.hidden&&!['companion','shield','inbox','clock'].includes(section)&&
    !$('#allow')&&!$('#open')&&!$('#numbers')&&!$('#gate')&&!$('#value')
 }
})
on('stop-standby',standby.stop)
async function startStandby(){
 if(standby.running){standby.stop();return}
 if(!vault||document.hidden)return
 if(!voice.canAutoListen()||localSpeech?.enabled()&&!localSpeech.ready()){
   route('listen')
   notify(tr('Для ожидания имени подключите голос на устройстве.','Enable local voice to listen for your wake name.'));return
 }
 if(!confirm(tr('Включить ожидание имени, пока Pulse на экране? Сервис диктовки может обрабатывать всё, что слышит. Команды музыки и поиска в YouTube могут сразу открыть плеер. До 10 минут. Остановится при тишине, блокировке или по слову «Стоп». Настраивайте на стоянке.',
  'Listen for your assistant’s name while Pulse is on screen? Your speech provider may process everything the microphone hears. Music and YouTube searches may open a player immediately. Up to 10 minutes. Stops on silence, lock or when you say Stop. Set up while parked.')))return
 if(section==='companion'||section==='shield')home()
 voice.stopVoice()
 try{await standby.start()}catch(err){notify(err.message)}
}
function respond(message,spoken){
 if(!message)return
 notify(message)
 if(spoken)voiceReply=voice.speak(message)
}
// The parser runs only on a final user utterance. Do not feed assistant replies
// back as commands or substitute the sender when a destination is missing.
const players=['music','youtube','apple']
function routeDevice(text,{signal}={}){
 if(!vault)return null
 const stamp=epoch,v=vault
 const active=()=>v===vault&&stamp===epoch&&!document.hidden&&!signal?.aborted
 if(lastDelivery&&/^(?:проверь (?:результат|статус)|что с командой|check (?:the )?(?:result|status))$/iu.test(normalizeRequest(text))){
  const {id,name}=lastDelivery
  return api('where',{id},signal).then(data=>name+'. '+deliveryStatus(data.status),
   ()=>tr('Не удалось проверить результат.','Could not check the result.'))
 }
 let request=remoteRequest(text)
 const phone=/iPhone|iPad|Android|iPod/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
 if(!queueEnabled&&request?.target!=='browser'){
  if(request&&!request.error&&(!phone&&['phone','iphone','tablet','android'].includes(request.target)||phone&&request.target==='pc'))
   return tr('Для другого устройства откройте «Связанные устройства» на личном сайте Pulse.','For another device, use Linked devices on your private Pulse site.')
  return null
 }
 if(!request&&!v.guest&&!isStructuredRequest(text)&&isOpenRequest(text)&&!phone){
  try{
   const {kind,value}=interpret(text)
   if(players.includes(kind)&&!value)request={kind,value,target:'default'}
  }catch{}
 }
 if(!request)return null
 if(request.error)return request.error
 if(request.target==='browser'){
  if(!players.includes(request.kind))return tr('Для этого действия нужен телефон.','Use your phone for this action.')
  location.assign(href(request))
  return tr('Запрошен переход на сайт.','Requested the website.')
 }
 if(phone&&['phone','iphone','android'].includes(request.target)&&(request.target==='phone'||request.target===(/Android/i.test(navigator.userAgent)?'android':'iphone'))){
  if(request.kind==='alarm')route('alarm',request.value,true)
  else showPlayer(request)
  return tr('Проверьте открытие на телефоне.','Check your phone.')
 }
 if(v.guest)return tr('Откройте «Связанные устройства» и войдите в Pulse.','Open Linked devices and unlock Pulse.')
 return api('send-media',request,signal).then(async({id,device,here})=>{
  if(!active())return ''
  if(here){
   if(request.kind==='alarm')route('alarm',request.value,true)
   else showPlayer(request)
   return tr('Запрошено открытие на этом устройстве.','Requested a launch on this device.')
  }
  lastDelivery={id,name:device.name}
  // While talking, let one foreground receiver poll return before speaking.
  // Never resend an action while waiting for evidence.
  if(signal&&players.includes(request.kind)){
   for(const delay of [550,1250,1800]){
    await new Promise(resolve=>setTimeout(resolve,delay))
    if(!active()||lastDelivery?.id!==id)return ''
    const result=await api('where',{id},signal).catch(()=>null)
    if(!result)break
    if(result.status!=='pending')return device.name+'. '+deliveryStatus(result.status)
   }
  }
  return labels[request.kind]+tr(' отправлено на «',' sent to “')+device.name+
    tr('». Скажите «Проверь результат».','”. Say “Check the result”.')
 },err=>err.reason==='duplicate'?tr('Проверьте уже отправленные команды. Повтор не добавлен.','Check existing requests. No duplicate was added.'):
   err.status===409?tr('Уточните получателя в разделе «Связанные устройства».','Check the destination in Linked devices.'):
   tr('Нет подтверждения доставки. Проверьте соединение и очередь.','Delivery unconfirmed. Check the connection and inbox.'))
}
function showPlayer(task){
 const {primary,web}=appLinks(task,navigator)
 render(back()+title(task.kind)+'<p class="task">'+e(task.value||labels[task.kind])+'</p>'+
 '<a class="primary" rel="noreferrer noopener" href="'+e(primary)+'">'+tr('Открыть ','Open ')+e(labels[task.kind])+'</a>'+
 (web?'<a class="secondary" rel="noreferrer noopener" href="'+e(web)+'">'+tr('Открыть в браузере','Open in browser')+'</a>':''))
 try{location.assign(primary)}catch{}
}
function execute(text,fromVoice=false){
 if(!vault)return
 try{
  guard(text)
  const result=routeDevice(text)
  if(result){
   const stamp=epoch
   voiceReply=Promise.resolve(result).then(msg=>{
    if(!vault||stamp!==epoch||!msg||document.hidden)return
    notify(msg)
    if(fromVoice)return voice.speak(msg)
   })
   return
  }
  const raw=normalizeRequest(text)
  const cmd=raw.toLowerCase()
  if(!isStructuredRequest(text)){
   if(queueEnabled&&/^(?:(?:открой|покажи|open|show) )?(?:связанные устройства|пульт|linked devices|remote)$/.test(cmd))return linkedDevices()
   if(/^(?:открой часы|покажи будильники|открой будильники|open clock|show alarms)$/.test(cmd)){
    if(android?.showAlarms)return android.showAlarms()
    if(window.PulseIOSAlarmKit&&window.webkit?.messageHandlers?.pulseShowAlarms)return window.webkit.messageHandlers.pulseShowAlarms.postMessage(null)
    return route('alarm')
   }
   if(/^(?:настрой голос|проверь микрофон|тест микрофона|голос|микрофон|voice setup|check microphone|test microphone)$/.test(cmd))return route('listen')
   const work=workspaceCommand(raw)
   if(work)return route('workspace',work)
   const query=telegramSearch(text)
   if(query!==null)return route('launcher',{kind:'telegram',query})
  }
  if(!raw&&text.trim())return respond(tr('Да, слушаю.','I’m listening.'),fromVoice)
  if(section==='home'&&/^(?:сколько (?:мне )?(?:осталось )?(?:спать|до (?:будильника|подъ[её]ма))|когда (?:мой )?будильник|how long (?:until my alarm|can i sleep)|when is my alarm)$/.test(cmd)){
   return respond(cleanup?.read?.()||tr('Нет подтверждённого времени подъёма в Pulse.','No confirmed wake time in Pulse.'),fromVoice)
  }
  if(/^(?:заблокируй пульс|lock pulse)$/.test(cmd))return explicitLock()
  if(/^(?:останови ожидание|выключи микрофон|stop listening|stop standby)$/.test(cmd))return standby.stop()
  if(/^(?:слушай по имени|включи ожидание|hands[ -]?free mode|start standby)$/.test(cmd))return startStandby()
  if(/^(?:назад|вернись назад|вернись|go back|back)$/.test(cmd))return home()
  if(/^(?:(?:открой |покажи )?(?:возможности телефона|разрешения|доступы|проверка телефона)|проверь (?:телефон|звук|микрофон|звонки|разрешения)|что (?:ты )?умеешь|(?:open )?(?:permissions|device check)|check (?:my )?(?:phone|microphone|sound|calls|permissions))$/.test(cmd))return route('device')
  if(/^(?:как установить(?: пульс| pulse)?|установка(?: пульса)?|how to install(?: pulse)?|install pulse)$/.test(cmd))return route('install')
  if(section==='alarm'&&!isStructuredRequest(text)){
   const delta=alarmShift(cmd)
   if(delta)return respond(cleanup.shift(delta),fromVoice)
  }
  const immediate=quick(raw)
  if(immediate)return respond(immediate,false)
  if(section==='alarm'&&/^(?:передай (?:будильник )?в часы|установи в (?:айфоне|ios)|поставь в (?:айфоне|ios)|установи будильник|set ios alarm|покажи подтверждение|сколько (?:мне )?(?:осталось )?(?:спать|времени|до будильника|времени до будильника)|how (?:long can i sleep|much (?:time|sleep) (?:is left|do i have))|time left|send (?:it |alarm )?to (?:the )?clock(?: app)?|show confirmation)$/.test(cmd)){
   const read=/^(?:сколько|how|time)/.test(cmd)
   if(!read)standby.stop()
   return respond(read?cleanup.read():cleanup.requestReview(),fromVoice)
  }
  if(/^(?:(?:включи|выключи) озвучивание|(?:enable|disable) (?:voice feedback|spoken replies)|turn voice replies (?:on|off))$/.test(cmd)){
   speakEnabled=/^(?:включи|enable|turn voice replies on)/.test(cmd)
   localStorage.setItem('pulse-say',speakEnabled?'1':'0')
   return respond(speakEnabled?tr('Озвучивание включено','Voice feedback on'):tr('Озвучивание выключено','Voice feedback off'),speakEnabled)
  }
  if(/^(?:настрой имя|имя помощника|смени имя|assistant name|change your name|rename assistant|language|язык)$/.test(cmd))return settings()
  const key=screenFor(text)
  const navTo={clock:journal,home,inbox,shield:settings,help:examples}
  if(Object.hasOwn(navTo,key))return navTo[key]()
  let task
  if(key)task={kind:key,value:''}
  else if($('#alarm-time')&&/^(?:в |на |завтра |сегодня |\d{1,2}(?:[: ]|$)|семь |восемь |at |tomorrow |tonight |in \d)/.test(cmd))
   task=interpret((/[a-z]/i.test(cmd)?'Alarm ':'Будильник ')+cmd)
  else {
   const launch=/^(?:открой|запусти|зайди в|launch|open|start) (?:(?:приложение|(?:the )?app) )?([\p{L}\d][\p{L}\p{M} \d+’'-]{0,47})[.!?]?$/iu.exec(raw)
   const listenForSong=/^(?:(?:включи|поставь) (?:песню|трек)|play (?:the )?(?:track|song)) (.+)$/iu.exec(raw)
   if(listenForSong&&!/(?:youtube|music|ютуб|эпл)/iu.test(raw))task=validate('music',listenForSong[1])
   else try{task=interpret(text)}catch(err){
    if(launch&&android?.openApp&&!/(?:https?|www|сайт|website|pin|sms|код|разреш|подтверд|payment|confirm)/iu.test(launch[1])){
     standby.stop()
     android.openApp(launch[1])
     return
    }
    throw err
   }
  }
  const explicit=!isStructuredRequest(text)&&(isOpenRequest(text)||!!key)
  if(explicit&&['telegram','sms','youtube','music','apple'].includes(task.kind)&&!task.value){
   standby.stop()
   route('launcher',task,fromVoice)
   cleanup?.launch?.()
   return
  }
  if(explicit&&media.includes(task.kind)&&!task.value){
   standby.stop()
   route(task.kind)
   const prompt=tr('Для выбора нажмите кнопку на экране.','Tap the button to choose.')
   if(navigator.userActivation?.isActive){
    const input=main.querySelector('.pm-media input[type=file]')
    if(input){try{input.click();return}catch{}}
   }
   if(fromVoice)respond(labels[task.kind]+'. '+prompt,true)
   return
  }
  if(fromVoice&&android?.launchSearch&&players.includes(task.kind)&&task.value&&!isStructuredRequest(text)){
   standby.stop()
   if(android.launchSearch(task.kind,task.value))return
   return respond(tr('Проверьте, установлено ли приложение.','Check whether the app is installed.'),true)
  }
  if(standbyNavigation&&android?.openMusic&&['youtube','music','apple'].includes(task.kind)&&!isStructuredRequest(text)){
   standby.stop()
   android.openMusic(task.kind,task.value)
   return
  }
  route(task.kind,task.value,fromVoice)
  // Only an explicit local set request may bring up the native confirmation.
  // URLs, inbox previews, assistant replies and structured tasks stay previews.
  if(task.kind==='alarm'&&task.value&&(window.PulseIOSAlarmKit===true||typeof android?.setAlarm==='function')&&
      /^(?:(?:поставь|установи|заведи|создай) (?:мне )?будильник|разбуди меня|set (?:me )?(?:an? )?alarm|wake me up) /.test(cmd)){
    standby.stop()
    cleanup.requestReview()
  }
  if(labels[task.kind]&&task.kind!=='alarm')say(labels[task.kind]+tr('. Проверьте действие на экране.','. Review the action on screen.'))
 }catch(err){respond(err.message,fromVoice&&speakEnabled)}
}

async function dictate(mode){
 if(standby.running){standby.stop();return}
 if(recording){voice.stopVoice();return}
 if(localSpeech?.enabled()&&!localSpeech.ready())return route('listen')
 if(!native&&localSpeech&&!localSpeech.enabled()&&!voice.canListen()){
   if(!sessionStorage.getItem('pulse-system-choice'))return route('listen')
 }
 const btn=$('#speak')||$('#say'), prompt=$('#prompt')
 if(!btn)return
 recording=btn;btn.classList.add('listening')
 btn.setAttribute('aria-label',tr('Остановить запись','Stop recording'))
 if(prompt)prompt.textContent=tr('Слушаю…','Listening…')
 try{
  const result=await listen(event=>{
   if(recording!==btn)return
   const info=event?.text||event?.message||''
   if(prompt&&info)prompt.textContent=info
   else if(info)notify(info)
  },mode==='apps'?'apps':undefined)
  if(recording!==btn||!vault)return
  if(!result)return notify(tr('Нет голосовой команды.','No speech detected.'))
  if($('#command'))$('#command').value=result
  execute(result,true)
 }catch(err){
  if(recording!==btn)return
  const field=$('#command')
  if(field){
   const help=$('#voice-help')
   help.hidden=false
   help.textContent=err.message
   if(localSpeech)help.append(Object.assign(document.createElement('button'),{className:'secondary',textContent:tr('Настроить голос','Voice setup'),onclick:()=>route('listen')}))
   field.focus()
  }else if(queueEnabled&&section==='inbox'){
   const help=$('#inbox-help')
   if(help){
    help.hidden=false
    help.querySelector('p').textContent=err.message
    help.scrollIntoView?.({block:'center'})
   }else notify(err.message)
  }else notify(err.message)
 }finally{
  if(recording===btn){
   recording=null;btn.classList.remove('listening')
   btn.setAttribute('aria-label',tr('Голосовая команда','Voice command'))
   if(prompt)prompt.textContent=tr('Что открыть?','What should I open?')
  }
 }
}
function route(kind,value='',fromVoice=false,delivery={}){
 if(kind==='workspace'){
  render('','workspace')
  cleanup=mountWorkspace(main,{initial:value||undefined,back:home,notify,listen,copy,native:!!native})
  return
 }
 if(kind==='launcher'){
  render(back()+'<section id="launcher"></section>','launcher')
  cleanup=mountLauncher($('#launcher'),value,{native:!!native,copy,notify,
    edit:()=>edit(value.kind,''),showProfile:value=>edit('telegram',value),
    speak:text=>{if(fromVoice)voiceReply=voice.speak(text)}})
  return
 }
 if(kind==='listen'){
  render(back()+'<h1>'+tr('Настройка голоса','Voice setup')+'</h1><div id="voice-pack"></div><div id="voice-check"></div>'+
    '<h2>'+tr('Системная диктовка','System dictation')+'</h2><p>'+tr('В поле команды нажмите микрофон клавиатуры и продиктуйте текст. Затем нажмите «Готово».','Tap the microphone on your keyboard, dictate your command and tap Go.')+'</p>'+
    btn('kbd-voice',tr('Открыть поле команды','Enter command'),native?'primary':'secondary')+
    (native||voice.canListen()&&!localSpeech?.enabled()?btn('try-system',tr('Использовать микрофон системы','Try system voice input')):'')+
    btn('voice-permissions',tr('Проверить разрешения','Check permissions')),'shield')
  const mic=native?null:mountMicTest($('#voice-check'),{notify,beforeStart:()=>voice.stopVoice()})
  const setup=modelPanel($('#voice-pack'),{notify,beforeStart:()=>{mic?.reset?.();voice.stopVoice()},go:to=>{
    if(to==='dictate'||to==='apps'){home();dictate(to)}else if(to==='live'){route('companion');($('#iskraLive')?.hidden?$('#iskraTalk'):$('#iskraLive'))?.click()}else {route(to);if(to==='companion')$('#iskraTalk')?.click()}
  }})
  on('kbd-voice',()=>{home();$('#command')?.focus()})
  on('voice-permissions',()=>route('device'))
  on('try-system',()=>{sessionStorage.setItem('pulse-system-choice','yes');localSpeech?.disable();home();dictate()})
  cleanup=()=>{setup();mic?.()}
  return
 }
 if(kind==='device'||kind==='install'){
  render(back()+'<div id="device-root"></div>','shield')
  const go=to=>{
   if(to==='plan'){settings();$('#planPanel')?.scrollIntoView?.({block:'center'});return}
   if(to==='inbox')return inbox()
   if(to==='media'){
    render(back()+'<h1>'+tr('Фото и видео','Photos and videos')+'</h1>'+btn('show-photo',i('photo')+labels.photo)+btn('show-video',i('video')+labels.video))
    on('show-photo',()=>route('photo'));on('show-video',()=>route('video'));return
   }
   route(to)
  }
  cleanup=kind==='device'?mountDevice($('#device-root'),{go,voice,listen,notify}):mountInstall($('#device-root'),go)
  return
 }
 if(kind==='companion'){
  render('','companion')
  const remote=planOptIn&&session&&sameAccount()&&profile&&vault&&!vault.guest?createPlanModel():undefined
  planOptIn=false
  cleanup=mountCompanion(main,{back:home,notify,execute:text=>execute(text,true),listen,
    localSpeech,canListen:voice.canListen,canAutoListen:voice.canAutoListen,openVoiceSetup:()=>route('listen'),
    speak:voice.speak,stopVoice:voice.stopVoice,quick,startStandby,chatModel:remote,
    connectChat:inbox,copy,sameAccount,routeDevice})
  return
 }
 if(kind==='alarm'){
  render('','alarm')
  const stamp=epoch
  const active=()=>stamp===epoch&&vault&&!vault.guest&&section==='alarm'&&!document.hidden&&sameAccount()
  let claimed=!delivery.pending
  const received=async()=>{
   if(!active()||cleanup!==mounted)throw Error()
   if(!claimed){
    await api('resolve',{id:delivery.id,status:'received'})
    if(!active()||cleanup!==mounted)throw Error()
    claimed=true
    poll()
   }
  }
  const linked=delivery.id&&queueEnabled?linkAction({api:async(name,body)=>{await received();return api(name,body)},id:delivery.id,active,open:url=>location.assign(url)}):null
  const mounted=mountAlarm(main,value,{back:home,notify,requestID:uuid7,linked,received:linked?received:undefined,offer:delivery.offer,openInstalled:native?undefined:openInstalled,say:fromVoice?text=>voiceReply=voice.speak(text):say})
  cleanup=mounted
  return
 }
 if(kind==='telegram'&&!value)return route('launcher',{kind:'telegram'})
 if(kind==='contact'&&value.length>60)value=''
 if(media.includes(kind)){
  render('')
  cleanup=mountMedia(main,kind,{notify,back:home,sendImage:queueEnabled?sendImage:undefined})
  if(['audio','video'].includes(kind)){
   main.insertAdjacentHTML('beforeend',btn('mediaStandby',i('mic')+tr(' Слушать по имени',' Listen for my wake name'),'quiet'))
   on('mediaStandby',startStandby)
  }
 }else if(kind==='contact')contacts(value)
 else edit(kind,value)
}
function edit(kind,value=''){
 const multi=['note','x','form'].includes(kind)
 const placeholder=hints[kind]||tr('Поиск или пустая строка','Search or leave blank')
 render(back()+title(kind)+'<p>'+tips[kind]+'</p><label>'+(multi?tr('Текст','Text'):kind==='email'?tr('Адрес','Address'):['call','sms'].includes(kind)?tr('Номер телефона','Phone number'):kind==='web'?tr('Ссылка','Link'):tr('Поиск','Search'))+
 (multi?'<textarea rows="6" maxlength="12000" id="value"></textarea>':'<input id="value" maxlength="512" inputmode="'+(['call','sms'].includes(kind)?'tel':kind==='web'?'url':kind==='email'?'email':'text')+'">')+'</label>'+
 (kind==='call'?btn('pick',i('contact')+tr(' Выбрать контакт',' Choose a contact')):'')+
 (kind==='form'?btn('sample',tr('Пример заявления','Example form')):'')+
 btn('prepare',kind==='note'?tr('Сохранить заметку','Save note'):tr('Проверить действие','Review action'),'primary')+
 (vault.guest?tr('<p class="fine">В демо журнал очищается при выходе из приложения.</p>','<p class="fine">Demo history clears when you leave the app.</p>'):''))
 $('#value').placeholder=placeholder;$('#value').value=value
 on('pick',()=>contacts(''));on('sample',()=>$('#value').value=hints.form)
 on('prepare',()=>prepare(validate(kind,$('#value').value)))
}
function contacts(name){
 const hasPicker=native||navigator.contacts?.select
 render(back()+title('contact')+(name?tr('<div class="card">Запрос из команды · ','<div class="card">From your command · ')+e(name)+'</div>':'')+
 tr('<p>Выберите человека и номер самостоятельно. Pulse не читает всю адресную книгу.</p>','<p>Choose the person and their phone number. Pulse does not read your entire address book.</p>')+
 (hasPicker?btn('nativePick',tr('Выбрать в контактах','Choose from Contacts'),'primary'):'')+
 '<input type="file" id="vcf" accept=".vcf,text/vcard,text/x-vcard" hidden>'+
 btn('loadVcf',tr('Открыть карточку .vcf','Open a .vcf card'),hasPicker?'secondary':'primary')+
 tr('<div id="numbers"></div><p class="fine">На iPhone откройте контакт, выберите «Поделиться контактом» и сохраните карточку в «Файлы». Откройте её здесь. Для разового звонка проще скопировать номер.</p>','<div id="numbers"></div><p class="fine">On iPhone, open the contact, tap Share Contact and save it to Files. Open that card here. For a single call, you can paste the number instead.</p>')+
 btn('manual',tr('Вставить номер','Paste a number'))+
 (!native?tr('<details><summary>Выбор через «Быстрые команды»</summary><p>Один раз создайте свою команду с именем Pulse Contact. Добавьте «Выбрать контакт», получение телефонных номеров, «Выбрать из списка», меню с выбранным номером и вариантами «Отмена» и «Позвонить». Только в ветку «Позвонить» поместите действие звонка на выбранный номер. Сначала протестируйте его с предупреждением вместо звонка.</p><p>Проверьте свою команду перед запуском. Она работает отдельно от Pulse.</p><a class="secondary" href="shortcuts://run-shortcut?name=Pulse%20Contact">Запустить Pulse Contact</a></details>','<details><summary>Use Apple Shortcuts</summary><p>Create a shortcut called Pulse Contact. Add Select Contact, get the phone numbers, Choose from List and Choose from Menu. Show the selected number and provide Cancel and Call choices. Add a call only inside the Call branch. Test with an alert first.</p><p>Check the shortcut before running it. It runs separately from Pulse.</p><a class="secondary" href="shortcuts://run-shortcut?name=Pulse%20Contact">Run Pulse Contact</a></details>'):''))
 on('manual',()=>edit('call'));on('loadVcf',()=>$('#vcf').click())
 const box=$('#numbers')
 function choose(numbers){
  if(!box.isConnected)return
  const list=[...new Set(numbers.flatMap(n=>{try{return [validate('call',n).value]}catch{return []}}))]
  if(!list.length){notify(tr('Не удалось выделить номер. Вставьте его вручную.','Could not extract a number. Paste it manually.'));return}
  box.innerHTML=tr('<p>Выберите номер для сверки</p>','<p>Choose a number to check</p>')+list.map((n,j)=>btn('num'+j,e(n))).join('')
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
  if(file.size>65536)return notify(tr('Выберите одну карточку до 64 КБ.','Choose one contact card up to 64 KB.'))
  try{
   const v=(await file.text()).replace(/\r?\n[ \t]/g,'')
   if((v.match(/^BEGIN:VCARD\s*$/gim)||[]).length!==1)throw Error()
   choose([...v.matchAll(/^(?:item\d+\.)?TEL(?:;[^:\r\n]*)?:(?:tel:)?([^\r\n]+)$/gim)].map(m=>m[1]))
  }catch{notify(tr('Нужна одна карточка контакта в формате vCard.','Choose a single contact in vCard format.'))}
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
 if(prior){review(prior);notify(tr('Уже есть похожая задача. Проверьте её статус.','A similar task already exists. Check its status first.'));return}
 if(vault.items.length>=200)throw Error(tr('Удалите завершённые записи из журнала.','Remove completed history items to make room.'))
 const t={...proposal,id:uuid7(),created:Date.now(),state:proposal.kind==='note'?'saved':'draft'}
 return save([t,...vault.items],()=>review(t))
}
function review(task,approved=false){
 const {kind,value,state}=task
 const androidApp=android?.launchSearch&&[...players,'telegram'].includes(kind)
 const {primary:link,web}=!native&&[...players,'telegram'].includes(kind)?appLinks(task,navigator):
   {primary:href(task),web:androidApp?href(task):null}
 const label={x:tr('Открыть редактор X','Open the X editor'),call:tr('Вызвать ','Call ')+value,sms:tr('Открыть Сообщения','Open Messages'),email:tr('Открыть Почту','Open Mail'),maps:tr('Открыть Карты','Open Maps'),form:tr('Открыть сайт','Open website'),web:tr('Открыть сайт','Open website')}
 const text=kind==='form'?JSON.stringify(JSON.parse(value),null,2):value||labels[kind]
 render(back()+title(kind)+'<div class="card task" dir="auto">'+e(text)+'</div>'+
 (link?'<p class="fine">'+e(link.startsWith('https:')?new URL(link).hostname:labels[kind])+' · '+e(date(task.created))+'</p>':'')+
 (['x','note','form'].includes(kind)?btn('copy',i('copy')+tr(' Скопировать',' Copy')):'')+
 '<p>'+(kind==='note'&&vault.guest?tr('Заметка в демо исчезнет при блокировке.','This demo note disappears when Pulse locks.'):tips[kind]||tr('Проверьте запрос и приложение.','Review the request and its destination.'))+'</p>'+
 (state==='draft'?btn('allow',i('shield')+tr(' Разрешить один раз',' Allow once'),'primary')+btn('dismiss',tr('Отменить','Cancel')):
 approved?'<a id="open" class="primary" rel="noopener noreferrer" href="'+e(link)+'">'+e(label[kind]||tr('Открыть ','Open ')+labels[kind])+(web?'</a><a class="secondary" id="open-web" rel="noopener noreferrer" href="'+e(web)+'">'+tr('Открыть в браузере','Open in browser')+'</a>':tr('</a><p class="fine">Переход может открыть сайт вместо приложения. Если уйти с этого экрана, ссылка будет закрыта.</p>','</a><p class="fine">This link may open a website instead of an app. It expires when you leave this screen.</p>')):
 state==='unknown'?tr('<p class="warning">Разрешение выдано. Проверьте итог в другом приложении перед повтором.</p>','<p class="warning">Approved. Verify the result in the other app before trying again.</p>')+btn('close',tr('Я проверил, закрыть задачу','I checked, close task'),'primary'):
 '<div class="row">'+i('check')+states[state]+'</div>'+btn('delete',tr('Удалить запись','Delete entry'))))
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
 if(approved&&a&&kind==='web'&&window.PulseReader?.openReader&&readerAllowed(link)){
  const reader=document.createElement('button')
  reader.className='secondary';reader.id='read-voice'
  reader.textContent=tr('Читать с голосовым управлением','Open in Voice Reader')
  a.after(reader)
  reader.onclick=ev=>{
   if(!ev.isTrusted||!vault||a.dataset.used||!a.isConnected)return
   a.dataset.used='true';reader.disabled=true;a.removeAttribute('href')
   window.PulseReader.openReader(link)
  }
 }
 let used=false
 for(const a of main.querySelectorAll('#open,#open-web')){
  a.oncontextmenu=a.ondragstart=()=>false
  a.onclick=ev=>{
   if(!ev.isTrusted||!vault||!a.isConnected||a.dataset.used||used){ev.preventDefault();return}
   if(androidApp&&a.id==='open'){
    ev.preventDefault()
    if(!android.launchSearch(kind,value))return notify(tr('Не удалось запустить приложение. Проверьте установку или выберите сайт.','Unable to open the app. Check installation or choose the website.'))
   }
   used=true
   a.dataset.used='true'
   setTimeout(()=>{a.removeAttribute('href');if(vault&&a.isConnected)review(task)},0)
  }
 }
}
async function copy(text){
 try{await navigator.clipboard.writeText(text);notify(tr('Скопировано в системный буфер.','Copied to clipboard.'))}
 catch{const area=document.createElement('textarea');area.value=text;main.append(area);area.select();notify(tr('Скопируйте выделенный текст вручную.','Copy the selected text manually.'))}
}
function journal(){
 render(tr('<h1>Журнал</h1><p>','<h1>History</h1><p>')+(vault.guest?tr('В демо задачи исчезают при блокировке.','Demo tasks disappear when Pulse locks.'):tr('Задачи хранятся на этом устройстве. Статус внешнего действия проверяете вы.','Tasks stay on this device. Check the result in the other app yourself.'))+'</p>'+
 (vault.items.map((t,j)=>btn('task'+j,badge(t.kind)+'<span>'+labels[t.kind]+'<small>'+states[t.state]+' · '+date(t.created)+'</small></span>','entry')).join('')||tr('<div class="card">Пока нет задач</div>','<div class="card">No tasks yet</div>')),'clock')
 vault.items.forEach((t,j)=>on('task'+j,()=>review(t)))
}
let planOptIn=false
function backgroundState(){
 try{return JSON.parse(android?.backgroundState?.()||'null')}catch{return null}
}
function displayBackground(state=backgroundState()){
 const panel=$('#bgPanel')
 if(!panel||!state)return
 const reasons={
  starting:tr('Запускаю…','Starting…'),awaiting:tr('Слушаю команду…','Waiting for a command…'),
  unsupported:tr('Нужны Android 12+ и распознавание на устройстве.','Requires Android 12+ and on-device recognition.'),
  microphone:tr('Разрешите микрофон.','Allow microphone access.'),
  notifications:tr('Разрешите уведомления для кнопки остановки.','Allow notifications for the stop button.'),
  busy:tr('Микрофон занят.','Microphone busy.'),
  language:tr('Установите локальный языковой пакет диктовки.','Install the offline speech language pack.'),
  locked:tr('Остановлено при блокировке.','Stopped when locked.'),
  timeout:tr('Время ожидания истекло.','Standby expired.'),
  error:tr('Сервис распознавания недоступен.','Recognition unavailable.')
 }
 $('#bgState').textContent=reasons[state.reason]||(state.active?
   tr('Включено до ','Active until ')+new Date(state.until).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'}):tr('Выключено','Off'))
 $('#bgStart').hidden=!!state.active
 $('#bgStart').disabled=!state.available
 $('#bgStop').hidden=!state.active
}
function displayPlan(info=planStatus()){
 if(!$('#planPanel')||!info)return
 const busy=info.state==='authorizing'||info.state==='sending'
 $('#planState').textContent=info.error|| (busy?tr('Ожидание ответа…','Waiting for a response…'):
   info.signedIn?tr('Подключено','Connected')+(info.account?' · '+info.account:''):tr('Не подключено','Not connected'))
 const needsPlan=info.signedIn&&info.planEnabled===false
 if(needsPlan&&!info.error)$('#planState').textContent=tr('Вход выполнен. Для ответов разрешите использование тарифа.','Signed in. Allow plan usage to get answers.')
 $('#planIn').textContent=needsPlan?tr('Разрешить тариф ChatGPT','Allow ChatGPT plan usage'):tr('Продолжить с ChatGPT','Continue with ChatGPT')
 $('#planIn').hidden=info.signedIn&&!needsPlan||busy
 $('#planUse').hidden=!info.signedIn||needsPlan||busy||!profile||vault?.guest
 $('#planUsage').hidden=!info.signedIn||!window.PulseChatPlan?.usage
 $('#planOut').hidden=!info.signedIn||busy
 $('#planForget').hidden=!info.registered||busy
 $('#planCancel').hidden=!busy
}
window.addEventListener('pulse-background',ev=>{if(vault)displayBackground(ev.detail)})
function connectionChanged(){
 if(!initialized||!native||!window.PulseChatPlan)return
 const info=nativePlan()
 const next=info?.sessionId||null
 if(next!==session||profile!==currentProfile(info)){
   window.webkit?.messageHandlers?.pulseDropReceipt?.postMessage(null)
   const oldProfile=profile
   pausedTrust=false
   if(oldProfile)forgetTrust(oldProfile).catch(()=>{})
   if(session)android?.stopBackground?.()
   clearTimeout(timer);watch?.();watch=null;voice.reset();pollId++
   vault=null;busy=false;planOptIn=false;openTalk=false;pending='';items=[];mediaUntil=0;code=''
   render('')
   initialize(inbox)
 }else if(vault)displayPlan(info)
}
window.addEventListener('pulse-plan',connectionChanged)
function planPanel(){
 if(!native||!window.PulseChatPlan)return ''
 return '<section class="prefs account-card" id="planPanel"><h2>ChatGPT</h2><p id="planState" role="status"></p>'+
 '<p>'+tr('Войдите в OpenAI тем же способом, что в ChatGPT. Ответы используют ваш доступный тариф, включая Pro. Команды для телефона Pulse разбирает на устройстве.','Sign in with the method you use for ChatGPT. Answers use your eligible plan, including Pro. Pulse handles phone commands on this device.')+'</p>'+
 btn('planIn',tr('Продолжить с ChatGPT','Continue with ChatGPT'),'primary')+
 btn('planUse',i('mic')+tr(' Голосовой чат с ChatGPT',' Voice chat with ChatGPT'),'primary')+
 btn('planCancel',tr('Отменить','Cancel'))+
 '<p class="fine">'+tr('Pulse бесплатен для тестирования. ChatGPT может расходовать лимит или кредиты вашего аккаунта. Доступ зависит от аккаунта и рабочей области.','Pulse is free to test. ChatGPT can use your plan allowance or credits. Access depends on your account and workspace.')+'</p>'+
 btn('planUsage',tr('Использование тарифа','Manage usage'),'quiet')+
 btn('planOut',tr('Выйти из ChatGPT','Sign out of ChatGPT'))+
 btn('planForget',tr('Забыть подключения','Forget connections'),'quiet')+'</section>'
}
function bindPlan(){
 on('planIn',()=>window.PulseChatPlan.signIn(lang))
 on('planUse',()=>{
  if(!profile||!session||nativePlan()?.planEnabled===false||!sameAccount()||!vault||vault.guest)return
  planOptIn=true;route('companion')
 })
 on('planUsage',()=>window.PulseChatPlan.usage())
 on('planOut',()=>{planOptIn=false;window.PulseChatPlan.signOut()})
 on('planForget',()=>{
  planOptIn=false;window.PulseChatPlan.forget()
 })
 on('planCancel',()=>window.PulseChatPlan.cancel())
 displayPlan(nativePlan())
}
function settings(){
 render('<h1>'+tr('Настройки','Settings')+'</h1>'+setupLink()+
 '<form class="prefs" id="assistantPrefs"><label for="assistantName">'+tr('Имя помощника','Assistant name')+'</label>'+
 '<input id="assistantName" maxlength="24" autocomplete="off" placeholder="'+defaultName+'">'+
 '<label for="language">'+tr('Язык интерфейса и голоса','App and voice language')+'</label>'+
 '<select id="language"><option value="auto">'+tr('Как на устройстве','Use device language')+' · '+(pickLocale(deviceLanguages()).startsWith('en')?'English':'Русский')+'</option><option value="ru">Русский</option><option value="en">English</option></select>'+
 '<p class="fine">'+tr('Доступны русский и английский. Для остальных языков выбран английский. Имя хранится на этом устройстве.','Russian and English are available. English is the fallback. The name stays on this device.')+'</p>'+
 '<button class="primary" id="prefsSave">'+tr('Сохранить','Save settings')+'</button></form>'+
 '<h2>'+tr('Голосовое управление','Voice control')+'</h2>'+
 btn('standbySettings',i('mic')+tr(' Слушать по имени',' Listen for my wake name'))+
 '<p class="fine">'+tr('Пока Pulse открыт, скажите «','While Pulse is open, say “')+e(assistantName())+
 tr(', следующая песня». Для другой команды снова произнесите имя. Имя не проверяет личность.',', next track”. Use the name again for each command. A name is not proof of identity.')+'</p>'+
 phraseMarkup()+
 (android?.startBackground?'<section class="prefs" id="bgPanel"><h2>'+tr('Музыка в фоне','Background media')+'</h2><p id="bgState" role="status"></p>'+
 '<p class="fine">'+tr('После сворачивания, пока экран включён. Микрофон обрабатывает речь на устройстве. Команды по имени управляют системным плеером. Остановить можно из уведомления или заблокировав телефон.','While minimized with the screen on. Speech is processed on this device. Use the wake name to control the system player. Stop from the notification or lock the phone.')+'</p>'+
 btn('bgStart',tr('Включить на 15 минут','Start for 15 minutes'),'primary')+btn('bgStop',tr('Остановить','Stop'))+'</section>':
 '<p class="fine">'+tr('При сворачивании голос Pulse отключается. На iPhone используйте «Быстрые команды» и Siri.','Pulse stops listening when hidden. On iPhone, use Shortcuts and Siri.')+'</p>')+
 btn('voice',speakEnabled?tr('Выключить озвучивание','Disable spoken replies'):tr('Включить озвучивание','Enable spoken replies'))+
 '<p class="fine">'+tr('Диктовку и озвучивание может обрабатывать поставщик сервиса. Не произносите секреты.','Speech services may process your audio. Keep secrets out of voice commands.')+'</p>'+
 planPanel()+
 (vault.trustId?'<p class="fine">'+tr('Быстрый вход включён на этом устройстве. Ручная блокировка отключит его.','Quick unlock is enabled here. Lock manually to disable it.')+'</p>':'')+
 '<h2>'+tr('Доступ и журнал','Access and history')+'</h2><div class="card">'+
 (vault.guest?tr('Демо без личного журнала. Для сохранения включите защиту.','Demo mode. Enable protection to save history.'):
 vault.trustId?tr('Журнал зашифрован. Используйте блокировку экрана телефона.','Encrypted on this device. Keep your screen lock enabled.'):
 tr('Журнал зашифрован. Автоблокировка через 2 минуты бездействия или при уходе из приложения.','Encrypted on this device. Locks after two minutes of inactivity or when you leave the app.'))+'</div>'+
 (vault.guest?btn('setup',tr('Создать фразу и PIN','Set up passphrase and PIN'),'primary'):btn('lock',tr('Заблокировать','Lock Pulse'),'primary'))+
 '<details><summary>'+tr('Что хранится','What is stored')+'</summary><p>'+
 tr('Фраза и PIN защищают журнал. Восстановления нет. При удалении данных журнал стирается. Системный выбор файла может сохранить экран до минуты. Используйте блокировку телефона.',
 'Your passphrase and PIN protect local history. There is no recovery. Clearing app data removes history. A file picker may preserve this screen for one minute. Use device lock.')+'</p>'+
 (!queueEnabled?'':'<p>'+tr('Аккаунт ChatGPT защищает очередь отдельно. Задачи доступны 30 минут. При принятии или отклонении текст удаляется. Снимок доступен до 10 минут. Просроченные данные очищаются при следующем действии.',
 'Your ChatGPT account protects the queue separately. Tasks expire after 30 minutes. Receiving or dismissing a task deletes its text. Image access expires after 10 minutes. Expired data is cleared on later activity.')+'</p>')+
 '<p>'+tr('Не используйте для платежей и секретов. Проверяйте номера и адреса.','Keep payments and secrets out of Pulse. Check numbers and addresses.')+'</p></details><p class="fine">ArtSoul Pulse · 0.10</p>','shield')
 linkSetup()
 $('#language').value=preference
 $('#assistantName').value=assistantName()===defaultName?'':assistantName()
 $('#assistantPrefs').onsubmit=event=>{
  event.preventDefault()
  const choice=$('#language').value,name=$('#assistantName').value
  try{
   guard(name)
   savePreferences(choice,name)
   android?.stopBackground?.()
   if(choice!==preference){voice.reset();location.reload();return}
   settings()
   notify(tr('Сохранено. Скажите «','Saved. Say “')+assistantName()+tr('».','”.'))
  }catch(err){notify(err.message)}
 }
 on('lock',explicitLock);on('setup',()=>login())
 on('standbySettings',startStandby)
 bindPhrases(notify,()=>{standby.stop();voice.reset()})
 on('voice',()=>{speakEnabled=!speakEnabled;localStorage.setItem('pulse-say',speakEnabled?'1':'0');settings();say(tr('Озвучивание включено','Voice feedback on'))})
 on('bgStart',()=>{
  if(confirm(tr('Разрешить ожидание имени в фоне на 15 минут? Микрофон будет активен. Любой, кто произнесёт имя, сможет управлять музыкой.','Listen in the background for 15 minutes? The microphone will stay on. Anyone saying the name can control playback.'))){
   voice.stopVoice();android.startBackground(assistantName(),15)
  }
 })
 on('bgStop',()=>android.stopBackground())
 displayBackground();bindPlan()
}

let speakEnabled=localStorage.getItem('pulse-say')==='1'
function say(text){
 if(speakEnabled)return voiceReply=voice.speak(text)
}
async function api(name,data,signal){
 const v=vault,stamp=epoch
 const active=()=>v===vault&&stamp===epoch&&!document.hidden&&!signal?.aborted
 if(!queueEnabled||!v||v.guest||!active()||!/^[a-z-]+$/.test(name))throw Error(tr('Очередь недоступна.','No online inbox.'))
 const token=await v.deviceKey(name==='link',active)
 if(!active())throw Error()
 const headers=data?{'Content-Type':'application/json','X-Pulse':'1'}:{}
 if(token)headers['X-Pulse-Device']=token
 const res=await fetch('./api/'+name,{headers,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal,
   ...(data?{method:'POST',body:JSON.stringify(data)}:{})})
 if(!active())throw Error()
 const body=res.headers.get('content-type')?.includes('json')?await res.json():null
 if(!res.ok||!body||!active())throw Object.assign(Error(res.status===409?tr('Эта задача уже принята или устарела.','This task has already been received or has expired.'):tr('Проверьте вход через ChatGPT и соединение.','Check your ChatGPT sign-in and connection.')),{status:res.status,reason:body?.error})
 return body
}
async function poll(){
 if(!vault||vault.guest||!queueEnabled||document.hidden)return
 const seq=++pollId,stamp=epoch
 let current
 try{
  const result=await api('inbox')
  if(seq!==pollId||stamp!==epoch)return
  connected=true;items=result.items;mediaUntil=result.mediaUntil;current=result.current
  if(!mediaUntil)code=''
 }catch{if(seq!==pollId||stamp!==epoch)return;connected=false;items=[]}
 summary();drawNav()
 hub?.update(items,connected,current)
 if(connected&&reviewId&&$('#queue')){
  const id=reviewId,wanted=items.find(t=>t.id===id)
  const target=$('#queue')
  reviewId=''
  if(wanted)proposal(wanted)
  else try{
   const saved=await api('continue-alarm',{id})
   if(stamp!==epoch||!target.isConnected)return
   if(saved.ok)done(id,saved)
   else route('alarm',alarmValue(saved.at),false,{id})
  }catch{
   const receipt=await api('where',{id}).catch(()=>null)
   if(stamp!==epoch||!target.isConnected)return
   if(receipt?.target&&!receipt.here){
    const node=$('#other-device')
    node.hidden=false
    node.textContent=tr('Откройте Pulse на устройстве «','Open Pulse on “')+receipt.target.name+tr('». ','”. ')+deliveryStatus(receipt.status)
   }else notify(tr('Запрос уже получен, недоступен или истёк.','This request is already received, unavailable or expired.'))
  }
 }
}
function summary(){
 if($('#inbound')){
  $('#inbound').innerHTML=items.length?btn('unread',i('inbox')+tr(' Задачи из ChatGPT · ',' Tasks from ChatGPT · ')+items.length,'incoming'):''
  on('unread',inbox)
 }
 if(!$('#queue'))return
 $('#queue').innerHTML=(connected?tr('<p class="signal">Очередь доступна · ','<p class="signal">Queue available · ')+date(Date.now())+'</p>':tr('<p>Нет связи с очередью. Обновите после входа.</p>','<p>Cannot access the queue. Sign in and refresh.</p>'))+
 (mediaUntil>Date.now()?tr('<div class="card">Доступ к снимку до ','<div class="card">Image available until ')+e(date(mediaUntil))+(code?'<strong class="code">'+code+'</strong>':'')+btn('revoke',tr('Отозвать снимок','Revoke image'))+'</div>':'')+
 (items.map(t=>btn('q'+t.id,badge(t.kind)+'<span>'+e(labels[t.kind])+'<small>'+date(t.created)+tr(' · Открыть запрос</small></span>',' · Open request</small></span>'),'entry')).join('')||(connected?tr('<div class="card">Новых задач нет</div>','<div class="card">No new tasks</div>'):''))
 for(const t of items)on('q'+t.id,()=>proposal(t))
 on('revoke',revoke)
}
function phoneConversationGuide(){
 return '<details id="dot-link"><summary>'+tr('Разговор с Dot или ChatGPT Live','Talk with Dot or ChatGPT Live')+'</summary><p>'+
 tr('Для беседы с ИИ откройте ChatGPT. В профиле Dot выберите Customize → Plugins и проверьте ArtSoul Pulse. Нажмите значок телефона в чате Dot или попросите Live использовать Pulse.',
    'For an AI conversation, open ChatGPT. Check ArtSoul Pulse in your Dot profile under Customize → Plugins. Tap the phone icon in your Dot chat or ask Live to use Pulse.')+'</p><p>'+
 tr('Для фонового разговора в ChatGPT выберите Настройки → Голос → Фоновые разговоры. На телефоне оставьте Пульт Pulse открытым. Доступ и лимиты зависят от аккаунта. Подтверждайте действия на экране.',
    'Enable Background conversations in ChatGPT Settings → Voice. Keep Pulse Remote visible on your phone. Account access and limits apply. Approve actions on screen.')+'</p>'+
 btn('dot-setup',i('copy')+tr(' Скопировать инструкцию для Dot',' Copy instructions for Dot'))+
 '<a class="secondary" target="_blank" rel="noreferrer noopener" href="https://chatgpt.com/">'+tr('Открыть ChatGPT','Open ChatGPT')+'</a></details>'
}
function copyRouting(){
 return copy(tr('Для моих голосовых просьб управлять телефоном используй ArtSoul Pulse. Проверь привязанные устройства через pulse_devices. Если устройство не названо, используй основной телефон. Не заменяй его компьютером или сайтом. Для каждой новой команды вызови pulse_prepare с нужным target. Для YouTube Music без поиска используй kind music и пустой value. Для будильника на завтра используй tomorrow HH:mm. Уточняй неоднозначное. Проверяй pulse_status по id с waitSeconds 12 и говори реальный результат. launch_requested означает только запрос перехода. Повторно проверяй тот же id, не дублируй задачу.',
 'Use ArtSoul Pulse for my phone commands. Check pulse_devices. Use my default phone unless specified. Never substitute this computer or a website. For each new request call pulse_prepare with the correct target. Use kind music and empty value for YouTube Music home, tomorrow HH:mm for a next-day alarm. Ask if ambiguous. Check pulse_status by id with waitSeconds 12 and read back the reported result. launch_requested confirms only a launch request. Recheck the same id without duplicating the action.'))
}
function dotGuide(){
 return '<details class="dot-guide"><summary>'+tr('Разговаривать с Dot или ChatGPT Live','Talk with Dot or ChatGPT Live')+'</summary><p>'+
 tr('В приложении ChatGPT откройте профиль Dot, затем Customize → Plugins. Если ArtSoul Pulse есть в списке, включите его и начните звонок. В Live также можно попросить вызвать доступный плагин.','In the ChatGPT app, open your Dot profile, then Customize → Plugins. If ArtSoul Pulse is listed, enable it and start a call. Live can also use available plugins.')+
 '</p><blockquote>'+tr('«Через ArtSoul Pulse подготовь на телефоне будильник на завтра на пять утра. Дай ссылку».','“Use ArtSoul Pulse to prepare a 5 AM alarm for tomorrow on my phone. Give me the link.”')+'</blockquote><p>'+
 tr('Без плагина скопируйте инструкцию ниже в свой чат. Откройте ссылку из ответа и проверьте дату. Ссылка только показывает карточку. Разрешения подтверждаете вы.','Without the plugin, copy the instructions below into your chat. Open the returned link and check the date. Links only show previews. You approve permissions.')+
 '</p>'+btn('dot-copy',i('copy')+tr(' Скопировать для Dot',' Copy for Dot'))+
 '<p class="fine">'+tr('Фоновый разговор включается в ChatGPT в настройках голоса. Для звонка с Dot нужен доступ к нему в приложении ChatGPT. Вход в Pulse не переносит его голос, память и плагины.','Enable background conversations in ChatGPT voice settings. Calls with Dot require access in ChatGPT. Signing in to Pulse does not transfer Dot’s voice, memory or plugins.')+'</p></details>'
}
function copyForDot(){
 const base='https://maysonkiller.github.io/ArtSoul-Pulse/v10/'
 return copy(tr('Когда я прошу подготовить будильник через Pulse, уточни время и день, затем дай кликабельную ссылку вида ','When I ask for a Pulse alarm, clarify the time and day and give me a clickable link like ')+base+'#alarm?time=05%3A00&day=tomorrow'+tr('. Замени 05%3A00 местным временем в формате ЧЧ%3AММ и tomorrow на today, tomorrow или next. Не добавляй личные данные. Это предпросмотр. Не говори, что будильник установлен. Для голосового чата в Pulse дай ссылку ','. Replace 05%3A00 with local HH%3AMM and tomorrow with today, tomorrow or next. No personal data. This previews an alarm. Never claim it was set. For Pulse voice chat link to ')+base+'#chat')
}
function inbox(){
 if(!queueEnabled){
  const personal=planPanel()
  render('<h1>'+tr('Мой ChatGPT','My ChatGPT')+'</h1>'+
    (hosted?'<div class="card signed-web"><strong>'+tr('Вход через ChatGPT выполнен','Signed in with ChatGPT')+'</strong><p>'+tr('Этот профиль защищает ваш журнал на устройстве. Для ответов по тарифу Pro используйте Connected или ChatGPT.','This profile protects your journal on this device. Use Connected or ChatGPT for answers on your Pro plan.')+'</p>'+webExit()+'</div>':
      webLogin?'<a class="primary" target="_top" rel="noreferrer" href="'+e(webLogin)+'">'+tr('Продолжить с ChatGPT','Continue with ChatGPT')+'</a>':'')+
    (personal||(!native?'<div class="card account-card"><h2>ChatGPT Live</h2><p>'+
     tr('Откройте ChatGPT со своим аккаунтом и включите голосовой режим там. Веб-версия Pulse не получает переписку и разрешения вашего телефона.','Open ChatGPT with your own account and start voice mode there. This web app has no access to ChatGPT history or your phone permissions through that sign-in.')+
     '</p><a id="open-personal-chat" class="primary" rel="noopener noreferrer" target="_blank" href="https://chatgpt.com/">'+tr('Открыть ChatGPT','Open ChatGPT')+'</a></div>':
     '<p>'+tr('Для входа нужен Pulse Connected. В этой сборке доступны команды на устройстве.','Sign-in requires Pulse Connected. Device commands are available here.')+'</p>'))+
    '<p class="fine">'+tr('Беседа Pulse очищается при выходе. Подключение не создаёт чат в истории ChatGPT. Чтобы сохранить текст, скопируйте его в свой чат.','Leaving Pulse chat clears the conversation. To keep a reply in ChatGPT, copy it into your own chat.')+'</p>'+
    btn('device-talk',i('mic')+tr(' Разговор на телефоне',' Talk on this phone'),'secondary')+
    (!native?btn('prepare-ai',tr('Подготовить задачу для ChatGPT','Prepare a task for ChatGPT'),'secondary'):'')+
    dotGuide()+
    (!native?btn('native-chat',tr('Открыть чат в установленном Pulse','Open chat in installed Pulse')):'')+
    '<h2>'+tr('Передать команду','Send a command')+'</h2><p>'+
    (android?tr('Выделите команду в чате и нажмите «Поделиться» → Pulse. Можно и просто вставить текст на главном экране.','Select the command in chat and choose Share → Pulse. Or paste it on the home screen.'):
      tr('Скопируйте команду из чата, вставьте её в поле на главном экране и нажмите «Готово».','Copy a command from chat, paste it into the home screen and tap Go.'))+
    '</p>'+btn('paste-command',i('copy')+tr(' Ввести команду',' Enter a command'))+
    '<p class="fine">'+tr('Открываются приложения этого устройства с уже выбранными в них аккаунтами. Проверяйте получателя и профиль перед отправкой.','Apps use the accounts already active on this device. Check the recipient and profile before sending.')+'</p>','inbox')
  bindPlan();bindExit()
  on('dot-copy',copyForDot)
  on('native-chat',()=>openInstalled({talk:true}))
  on('device-talk',()=>route('companion'))
  on('prepare-ai',()=>route('workspace'))
  on('paste-command',()=>{home();$('#command')?.focus()})
  return
 }
 render(tr('<h1>Из ChatGPT</h1>','<h1>ChatGPT</h1>')+
 btn('inbox-talk',i('mic')+tr(' Голосовой разговор',' Voice conversation'),'primary')+
 '<div id="inbox-help" class="card" hidden><p role="status"></p>'+btn('inbox-setup',tr('Настроить микрофон','Set up microphone'))+btn('inbox-type',tr('Ввести команду','Type a command'))+'</div>'+
 devicesButton()+phoneConversationGuide()+'<div id="other-device"  class="card" role="status" hidden></div>'+
 (vault.guest?tr('<p>Войдите под тем же аккаунтом ChatGPT и задайте локальную фразу и PIN для этого браузера.</p>','<p>Use the same ChatGPT account and set up a local passphrase and PIN for this browser.</p>')+btn('protect',tr('Включить защиту','Enable protection'),'primary'):
 '<div id="queue"></div>'+btn('refresh',tr('Обновить','Refresh'))+
 '<details><summary>'+tr('Подтверждения с iPhone','iPhone receipts')+'</summary><p class="fine">'+tr('Для будильника нужен Pulse 0.10 и iOS 26+. Сверьте код на телефоне при первой установке. Отвязка удалит ключ проверки и незавершённые запросы. Будильники сохранятся.','Requires Pulse 0.10 and iOS 26+. Match the code on the first alarm. Unlinking drops verification and outstanding tickets. It leaves scheduled alarms alone.')+'</p>'+btn('unpair',tr('Отвязать iPhone','Unlink iPhone'),'quiet')+'</details>')+
 tr('<h2>Как передать команду</h2><p>В чате подключите ArtSoul Pulse, если он доступен. Попросите использовать инструмент pulse_prepare.</p><div class="card">Через ArtSoul Pulse сохрани заметку «Проверка связи». После моего подтверждения проверь результат и скажи его вслух.</div>','<h2>Send a command</h2><p>Connect ArtSoul Pulse in your chat if available. Ask it to use pulse_prepare.</p><div class="card">Use ArtSoul Pulse to save a note “Connection test”. After I confirm, check and read the result.</div>')+
 btn('example',i('copy')+tr(' Скопировать просьбу',' Copy request'))+
 tr('<p>Откройте Pulse и примите задачу. Если плагин недоступен, вставьте ответ в поле на главной. Веб-версия работает при открытом экране.</p>','<p>Open Pulse to review your task. If the plugin is unavailable, paste the reply on the home screen.</p>'),'inbox')
 on('dot-setup',copyRouting)
 on('inbox-setup',()=>route('listen'));on('inbox-type',()=>{home();$('#command')?.focus()})
 on('devices',linkedDevices);on('inbox-talk',()=>route('companion'))
 on('unpair',async()=>{
  if(!confirm(tr('Отвязать iPhone и прекратить приём ожидаемых ответов?','Unlink this iPhone and discard outstanding responses?')))return
  const stamp=epoch
  await api('unpair',{})
  if(stamp===epoch)notify(tr('Связь сброшена. При следующей установке сверьте код.','Unlinked. Match the code on the next alarm.'))
 })
 on('protect',()=>login(inbox));on('refresh',poll);on('example',()=>copy(tr('Через ArtSoul Pulse сохрани заметку «Проверка связи». Дай ссылку. После подтверждения проверь через pulse_status по id и сообщи результат.','Use ArtSoul Pulse to save a note “Connection test”. Send the link. After confirmation use pulse_status with that id and read the result.')))
 summary();poll()
}
function done(id,alarm){
 resultScreen({render,btn,back,on,copy,say},id,alarm)
}
function proposal(t){
 const clean=validate(t.kind,t.value)
 if(t.kind==='alarm'){
  try{clean.value=anchorAlarm(clean.value,t.created)}catch(err){notify(err.message);return}
  if(t.deviceId)return route('alarm',clean.value,false,{id:t.id,pending:true})
 }
 if(t.deviceId&&players.includes(t.kind)){
  render(back()+title(t.kind)+'<div class="card task">'+e(clean.value||labels[t.kind])+'</div>'+
    btn('receive',tr('Открыть ','Open ')+e(labels[t.kind]),'primary')+btn('reject',tr('Отклонить','Decline')),'inbox')
  const launch=$('#receive'),reject=$('#reject')
  on('receive',async()=>{
   if(launch.disabled)return
   launch.disabled=reject.disabled=true
   try{
    await api('launch',{id:t.id})
    if(launch.isConnected)showPlayer(clean)
   }finally{launch.disabled=reject.disabled=false;poll()}
  })
  on('reject',async()=>{await api('resolve',{id:t.id,status:'dismissed'});if(reject.isConnected)inbox()})
  return
 }
 render(back()+title(t.kind)+tr('<p>Из ChatGPT · ','<p>From ChatGPT · ')+date(t.created)+'</p><div class="card task">'+e(clean.value||labels[t.kind])+'</div><p id="delivery-state" role="status">'+
  (t.kind==='note'?tr('Сохранить в журнале этого браузера и передать в ChatGPT статус после проверки записи?','Save in this browser and report the status to ChatGPT after reading it back?'):
   tr('Принять в Pulse для проверки? Внешнее действие потребует отдельного подтверждения.','Accept for review? External actions require a separate confirmation.'))+'</p>'+
   btn('receive',t.kind==='note'?tr('Сохранить и сообщить','Save and report'):tr('Принять','Accept'),'primary')+btn('reject',tr('Отклонить','Decline')),'inbox')
 const stamp=epoch,current=vault,view=$('#delivery-state'),accept=$('#receive'),reject=$('#reject')
 const active=()=>stamp===epoch&&current===vault&&!document.hidden&&view.isConnected
 let received=false
 const resolve=async status=>{
  if(!active()||!current||current.guest||busy||accept.disabled)return
  accept.disabled=reject.disabled=true
  try{
   if(!received){
    await api('resolve',{id:t.id,status})
    if(!active())return
    items=items.filter(x=>x.id!==t.id)
    if(status==='dismissed')return inbox()
    received=true
   }
   if(t.kind==='alarm')route('alarm',clean.value,false,{id:t.id})
   else if(t.kind==='note'){
    busy=true
    try{
     await saveVerifiedNote(current,{id:t.id,value:clean.value},active)
     if(!active())return
     await api('note-saved',{id:t.id})
     if(active())done(t.id)
    }finally{if(stamp===epoch)busy=false}
   }
   else if(media.includes(t.kind)||t.kind==='contact')route(t.kind,clean.value)
   else await prepare(clean)
   poll()
  }catch(err){
   if(active()){
    const saved=received&&current.items.some(x=>x.id===t.id)
    view.textContent=saved?tr('Статус не отправлен. Повторно проверим эту же запись без дубликата.','Status not sent. Retry checks the same entry without creating another one.'):err.message
    accept.textContent=tr('Повторить проверку','Retry verification')
   }
  }finally{
   if(view.isConnected){accept.disabled=false;reject.disabled=received}
  }
 }
 on('receive',()=>resolve('received'));on('reject',()=>resolve('dismissed'))
}
async function revoke(){
 const stamp=epoch
 await api('remove-image',{})
 if(stamp===epoch){code='';mediaUntil=0;inbox();notify(tr('Снимок удалён из очереди.','Image removed from the queue.'))}
}
async function sendImage(image){
 if(vault.guest){
  if(confirm(tr('Чтобы передать изображение, сначала настройте локальный вход. После этого выберите снимок заново. Перейти к настройке?','To share an image, first set up local protection, then select the image again. Set up now?')))login(()=>route('photo'))
  return
 }
 if(!confirm(tr('Передать уменьшенную копию этого кадра в личную очередь Pulse на 10 минут? Предыдущий снимок будет заменён. Чат получит его только по одноразовому коду.','Share a smaller copy of this frame in your private queue for 10 minutes? It replaces the previous image. Chat needs a one-time code to view it.')))return
 const stamp=epoch
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,1080/Math.max(image.naturalWidth,image.naturalHeight))
 canvas.width=Math.max(1,Math.round(scale*image.naturalWidth));canvas.height=Math.max(1,Math.round(scale*image.naturalHeight))
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
 let jpeg
 for(const q of [.84,.65,.42,.23]){jpeg=canvas.toDataURL('image/jpeg',q).split(',')[1];if(jpeg.length<=400000)break}
 canvas.width=0
 if(!jpeg||jpeg.length>400000){notify(tr('Кадр слишком большой. Попробуйте другое фото.','The frame is too large. Try another image.'));return}
 const res=await api('share-image',{jpeg})
 if(stamp!==epoch)return
 ++pollId
 code=res.code;mediaUntil=res.expires
 const request=tr('Используй ArtSoul Pulse, инструмент pulse_view_image. Код снимка ','Use ArtSoul Pulse, tool pulse_view_image. Image code ')+code+tr('. Опиши, что видишь.','. Describe what you see.')
 render(back()+tr('<h1>Снимок готов</h1><p>Вставьте просьбу в свой чат с подключённым ArtSoul Pulse. Код действителен до ','<h1>Image ready</h1><p>Paste this request into a chat with ArtSoul Pulse connected. The code works until ')+date(mediaUntil)+tr(' и только для этого аккаунта.</p><div class="card task">',' and only for this account.</p><div class="card task">')+e(request)+'</div>'+btn('copy',i('copy')+tr(' Скопировать просьбу',' Copy request'),'primary')+btn('revoke',tr('Отозвать снимок','Revoke image'))+tr('<p class="fine">Это одноразовый код снимка. Не вводите PIN телефона и секретную фразу в чате. После просмотра копия может оставаться в переписке.</p>','<p class="fine">This is a one-time image code. Never enter your phone PIN or passphrase in chat. The shared copy may remain in chat.</p>'),'inbox')
 on('copy',()=>copy(request));on('revoke',revoke)
}
function launch(){
 const current=new URL(location.href)
 const key=current.searchParams.get('open')||current.hash.slice(1)
 if(!native && key){
  try{history.replaceState(null,'',current.pathname)}catch{}
 }
 if(queueEnabled){
  const proof=receiptFragment(current.hash)
  if(proof!==null){
   reviewId=''
   const start=()=>{
    const stamp=epoch
    receiveProof(proof,{api,render,btn,back,on,active:()=>stamp===epoch&&vault&&!vault.guest&&!document.hidden,done})
   }
   return vault.guest?login(start):start()
  }
 }
 if(!native&&current.hash.startsWith('#alarm?')){
  const data=fromFragment(current.hash)
  return route('alarm',data?handoffAlarm(data):null)
 }
 if(queueEnabled&&key==='inbox'&&/^#task=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(current.hash))reviewId=current.hash.slice(6)
 if(key==='protect')return vault.guest?login():settings()
 if(queueEnabled&&key==='devices')return linkedDevices()
 if(key==='chat')return route('companion')
 if(key==='account')return inbox()
 if(['listen','device','install','workspace'].includes(key))return route(key)
 if(key==='inbox')return reviewId&&vault.guest?login(inbox):inbox()
 if(key==='voice')return examples()
 if(key==='settings')return settings()
 if(key==='alarm')return route('alarm',alarmFromLink(current.searchParams))
 if(actions.includes(key)||key==='companion')return route(key)
 home()
}
window.addEventListener('hashchange',()=>{if(vault&&location.hash)launch();else if(exists&&!vault&&location.hash&&queueEnabled)login(launch)})
async function initialize(then){
 const stamp=++epoch
 const info=nativePlan()
 session=info?.sessionId||null
 profile=hosted||currentProfile(info)
 try{
  const protectedLocal=await openDB(profile)
  if(stamp!==epoch)return
  initialized=true
  exists=protectedLocal
  if(protectedLocal||profile){
    login(then)
    if(protectedLocal)await tryResume(then)
  }else{
    vault=guest()
    if(!handleHandoff()&&!handleTalk()&&!sharedText())then()
  }
  if(stamp===epoch&&session!==(nativePlan()?.sessionId||null))connectionChanged()
 }catch{
  if(stamp===epoch)main.textContent=tr('Хранилище недоступно. Разрешите хранение данных сайта.','Local storage unavailable. Allow site data.')
 }
}
initialize(launch)
setInterval(poll,15000)
