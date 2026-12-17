import {icon as i} from './ui.js'
import {t} from './locale.js'
import {rememberDictation, rememberChoice} from './voice.js'

export const staticMode = document.querySelector('meta[name="pulse-static"]') !== null
const choices = ['granted','denied','unavailable','prompt','unknown']
const clean = v => choices.includes(v) ? v : 'unknown'
const button = (id, label, cls='secondary') => '<button type="button" class="'+cls+'" id="'+id+'">'+label+'</button>'
const status = val => ({
 granted:t('Разрешено','Allowed'), denied:t('Нет доступа','Denied'),
 unavailable:t('Недоступно','Unavailable'), prompt:t('При первом запуске','On first use'),
 unknown:t('Неизвестно','Unknown')
})[clean(val)]
export function platform(host=window){
 const nav=host.navigator
 if (host.PulseAndroid) return 'android'
 if (host.webkit?.messageHandlers?.pickPhone) return 'ios'
 if (/iPad|iPhone|iPod/.test(nav.userAgent)|| (nav.platform==='MacIntel'&&nav.maxTouchPoints>1)) return 'apple-web'
 if (/Android/.test(nav.userAgent)) return 'android-web'
 return 'web'
}
export function standalone(host=window) {
 return host.navigator.standalone===true || !!host.matchMedia?.('(display-mode: standalone)').matches
}
const native = () => ['ios','android'].includes(platform())

// Status checks never request permission, open a picker or start recording.
export function readAccess(host, changed){
 const kind = platform(host)
 let active=true, timeout
 const report = d=>{
   if(!active||!d||d.platform!==kind)return
   clearTimeout(timeout)
   changed({platform:kind,mic:clean(d.mic),speech:clean(d.speech),alarm:clean(d.alarm),
     call:typeof d.call==='boolean'?d.call:null,contacts:d.contacts===true,settings:d.settings===true})
 }
 const ios = ev => report(ev.detail)
 const unknown = ()=>report({platform:kind})
 try{
   if(kind==='android')report(JSON.parse(host.PulseAndroid.capabilities()))
   else if(kind==='ios'){
     host.addEventListener('pulse-capabilities',ios)
     timeout=setTimeout(unknown,2200)
     host.webkit.messageHandlers.pulseCapabilities.postMessage({})
   }else{
     const web={platform:kind,contacts:!!host.navigator.contacts?.select,
       speech:host.PulseLocalSpeech?.ready?.()||host.SpeechRecognition||host.webkitSpeechRecognition?'granted':'unavailable'}
     report(web)
     Promise.resolve(host.navigator.permissions?.query({name:'microphone'}))
       .then(p=>{if(p) report({...web,mic:p.state})}).catch(()=>{})
   }
 }catch{unknown()}
 return ()=>{active=false;clearTimeout(timeout);host.removeEventListener('pulse-capabilities',ios)}
}
function label(){
 switch(platform()){
   case 'android':return window.PulseChatPlan?'Android · Connected':'Android · Offline'
   case 'ios':return 'iOS · Pulse'
   case 'apple-web':return standalone()?t('iOS · веб-приложение','iOS · web app'):t('iOS · браузер','iOS · browser')
   case 'android-web':return standalone()?t('Android · веб-приложение','Android · web app'):t('Android · браузер','Android · browser')
   default:return standalone()?t('Веб-приложение','Web app'):t('Браузер','Browser')
 }
}
export function setupLink(){
 return '<div class="device-links">'+button('device',i('device')+t('Возможности телефона','Device check'),'quiet')+
   (native()||standalone()?'':button('install',i('add')+t('Установка','Install'),'quiet'))+'</div>'
}
export function mountDevice(root,{go,voice,listen,notify}){
 const isPhone=native()
 const row=(id,icon,name,hint)=>'<button type="button" class="device-row" id="try-'+id+'">'+i(icon)+
   '<span>'+name+'<small>'+hint+'</small></span><b id="state-'+id+'"></b></button>'
 root.innerHTML='<section class="device-panel"><div class="device-meta"><span>'+label()+'</span>'+
   button('recheck',i('refresh')+t('Проверить','Refresh'),'quiet')+'</div><h1>'+t('Возможности телефона','Device check')+'</h1>'+
   '<p>'+t('Нажмите на функцию, чтобы её проверить. Доступ запрашивается только при использовании.','Tap a feature to test it. Permission is requested only when needed.')+'</p>'+
   '<div class="device-group">'+row('mic','mic',t('Микрофон','Microphone'),t('Скажите «Проверка»','Say “Testing”'))+
   row('speech','companion',t('Распознавание речи','Speech recognition'),t('Поговорить с помощником','Talk to the assistant'))+
   row('sound','audio',t('Голосовой ответ','Spoken reply'),t('Прослушать пример','Play a sample'))+'</div>'+
   '<p role="status" id="device-result" hidden></p>'+
   '<label class="save-voice"><input type="checkbox" role="switch" id="remember-voice"><span>'+t('Запомнить выбор для диктовки','Remember dictation consent')+
   '<small>'+t('Pulse перестанет спрашивать перед диктовкой. Сервис распознавания может обрабатывать голос вне телефона. Ожидание имени включается отдельно.','Skip the Pulse dictation prompt. Your speech provider may process audio off this device. Wake listening still needs separate consent.')+'</small></span></label>'+
   (!isPhone?button('voice-check-link',i('mic')+t('Проверить запись и настроить голос','Test recording and set up voice')):'')+
   '<h2>'+t('Действия','Actions')+'</h2><div class="device-group">'+
   row('call','call',t('Звонок','Phone call'),t('Проверить ввод номера','Review a number'))+
   row('contacts','contact',t('Контакты','Contacts'),t('Выбрать один номер','Choose one number'))+
   row('alarm','alarm',t('Будильник','Alarm'),t('Дата и время на сон','Wake date and countdown'))+
   row('photo','photo',t('Фото и видео','Photos and videos'),t('Вы выбираете файлы','You choose the files'))+
   row('chat','inbox','ChatGPT',window.PulseChatPlan?t('Подключить аккаунт','Connect an account'):t('Как передать задачу','How to send a task'))+
   '</div>'+button('device-settings',i('sliders')+t('Разрешения в настройках','Manage app permissions'))+
   (!isPhone?button('device-install',i('device')+t('Установка Pulse','Installing Pulse')):'')+
   '<p class="fine">'+t('Проверка не совершает вызовов и не читает журнал звонков. Pulse видит только функции, доступные через систему или браузер.','This check does not place calls or read call history. Pulse can only check the features exposed by your system or browser.')+'</p></section>'
 const $=id=>root.querySelector('#'+id)
 const bind=(id,fn)=>{$(id).onclick=fn}
 const remember=$('remember-voice')
 remember.checked=rememberChoice()
 remember.onchange=()=>{
   try{rememberDictation(remember.checked);voice.reset()}
   catch{remember.checked=rememberChoice();notify(t('Настройка не сохранена.','Could not save your choice.'))}
 }
 let dispose,active=true,turn=0,snapshot,testing=false
 const feedback=text=>{if(active){$('device-result').hidden=false;$('device-result').textContent=text}}
 const put=(key,text,ok=false)=>{
   const node=$('state-'+key)
   node.textContent=text;node.classList.toggle('ready',ok)
 }
 const show=data=>{
   snapshot=data
   const android=data.platform==='android', ios=data.platform==='ios'
   put('mic',status(data.mic),data.mic==='granted')
   put('speech',ios?status(data.speech):data.speech==='granted'?t('Доступно','Supported'):
     !isPhone?t('Клавиатура','Keyboard'):status(data.speech),data.speech==='granted')
   put('alarm',ios?status(data.alarm):android?(data.alarm==='granted'?t('Часы','Clock'):status(data.alarm)):
     data.platform==='apple-web'?t('Команды','Shortcuts'):t('Расчёт','Preview'),data.alarm==='granted')
   put('call',data.call===true?t('Набор','Dialer'):data.call===false?t('Недоступно','Unavailable'):
      isPhone?status('unknown'):t('Ссылка','Link'),data.call===true)
   put('contacts',data.contacts?t('Выбор','Picker'):'.vcf',data.contacts)
   $('device-settings').hidden=!data.settings
 }
 const refresh=()=>{
   dispose?.()
   dispose=readAccess(window,show)
 }
 $('device-settings').hidden=true
 put('sound',window.PulseAndroid?.speak||(window.speechSynthesis&&window.SpeechSynthesisUtterance)?t('Тест','Test'):status('unavailable'))
 put('photo',t('Выбор','Picker'))
 put('chat',window.PulseChatPlan?t('Вход','Sign in'):staticMode||isPhone?t('Текст','Text'):t('Очередь','Inbox'))
 bind('recheck',refresh)
 if(!isPhone)bind('voice-check-link',()=>go('listen'))
 bind('try-mic',async()=>{
   if(testing){voice.stopVoice();return}
   const id=++turn
   testing=true
   feedback(t('Слушаю. Скажите «Проверка».','Listening. Say “Testing”.'))
   try{
     const heard=await listen()
     if(turn===id)feedback(heard?t('Речь распознана. Тестовая фраза не выполнялась.','Speech recognized. The test did not run any command.'):t('Нет записи.','No speech detected.'))
   }catch(err){if(turn===id)feedback(err.message)}
   finally{testing=false;if(active)refresh()}
 })
 bind('try-sound',async()=>{
   const id=++turn
   const done=await voice.speak(t('Я вас слышу. Это проверка звука Pulse.','This is a Pulse sound check.'))
   if(turn===id)feedback(done?t('Пример воспроизведён.','Sample played.'):t('Проверьте громкость и голос системы.','Check volume and system voice settings.'))
 })
 bind('device-settings',()=>{
   try{
     if(snapshot?.settings!==true)return
     if(snapshot.platform==='android')window.PulseAndroid.openSettings()
     if(snapshot.platform==='ios')window.webkit.messageHandlers.pulseSettings.postMessage({})
   }catch{notify(t('Откройте настройки Pulse на телефоне.','Open Pulse settings on your phone.'))}
 })
 const paths={speech:'companion',call:'call',contacts:'contact',photo:'media',alarm:'alarm',chat:window.PulseChatPlan?'plan':'inbox'}
 for(const [key,path] of Object.entries(paths))bind('try-'+key,()=>go(path))
 if(!isPhone)bind('device-install',()=>go('install'))
 refresh()
 return ()=>{active=false;turn++;dispose?.()}
}

let installEvent
window.addEventListener('beforeinstallprompt',event=>{
 if(native())return
 event.preventDefault()
 installEvent=event
 document.getElementById('web-install')?.removeAttribute('hidden')
})
window.addEventListener('appinstalled',()=>{
 installEvent=null
 document.getElementById('web-install')?.setAttribute('hidden','')
})
export function mountInstall(root,go){
 const current=platform()
 const onPhone=native()||standalone()
 const appleSteps='<ol class="guide-steps"><li>'+t('Откройте эту страницу в Safari. В чате нажмите на ссылку и выберите «Открыть в Safari».','Open this page in Safari. From a chat, use Open in Safari.')+'</li><li>'+
    t('Нажмите «Поделиться»','Tap Share')+' '+i('share')+t('. Если кнопка скрыта, откройте меню «…».','. Look under More (…) if it is hidden.')+'</li><li>'+
    t('Выберите «На экран Домой». Если есть переключатель «Открыть как веб-приложение», включите его.','Select Add to Home Screen. Turn on Open as Web App if shown.')+'</li><li>'+
    t('Нажмите «Добавить». Откройте Pulse с новой иконки.','Tap Add, then launch Pulse from the new icon.')+'</li></ol>'
 const androidSteps='<ol class="guide-steps"><li>'+t('Откройте страницу в Chrome.','Open this page in Chrome.')+'</li><li>'+
    t('Нажмите «⋮» и выберите «Добавить на главный экран» или «Установить приложение».','Tap ⋮ and choose Add to Home screen or Install app.')+'</li><li>'+
    t('Подтвердите добавление. Откройте иконку Pulse.','Confirm, then open the Pulse icon.')+'</li></ol>'
 const guide=(name,open,content)=>'<details class="install-guide"'+(open?' open':'')+'><summary>'+name+'</summary>'+content+'</details>'
 const iosNote=t('Так устанавливается веб-версия. Будильник через AlarmKit и системный выбор контакта требуют подписанного приложения. Скачанный IPA через «Файлы» не устанавливается.','This adds the web app. AlarmKit and the iOS contact picker need a signed app. Files cannot install an unsigned IPA.')
 root.innerHTML='<section class="device-panel"><div class="install-title"><img src="./icon-192.png" width="72" height="72" alt=""><div><h1>ArtSoul Pulse</h1><p>'+label()+' · 0.10</p></div></div>'+
  (onPhone?'<h2>'+t('Pulse уже открыт как приложение','Pulse is running as an app')+'</h2>':
    '<h2>'+t('Добавить на главный экран','Add to Home Screen')+'</h2>')+
  (staticMode?'<p>'+t('Локальные команды и расчёт времени на сон доступны в этой версии. Для голосового ввода может потребоваться сеть.','This edition offers local commands and a sleep countdown. Voice input may require a connection.')+'</p><p class="offline-badge">'+i('check')+t('Основные экраны сохранены для работы без сети','Core screens are ready offline')+'</p>':'')+
  (!onPhone?'<button type="button" class="primary" id="web-install"'+(installEvent?'':' hidden')+'>'+t('Установить веб-приложение','Install web app')+'</button>':'')+
  (native()?'':guide('iPhone / iPad',!onPhone&&current!=='android-web',appleSteps+'<p>'+iosNote+'</p>')+
      guide('Android',!onPhone&&current==='android-web',androidSteps+'<p>'+t('Для расширенной версии нужен подписанный APK из выпуска Pulse. Проверяйте источник. Защиту Play Маркета оставьте включённой.','For native features, use a signed APK from the Pulse release. Check its source and leave Play Protect on.')+'</p>'))+
  button('install-ready',i('device')+t('Проверить возможности','Check this device'),'primary')+
  button('install-talk',i('companion')+t('Поговорить','Start talking'))+
  (!native()?'<p class="fine">'+(staticMode?t('Работает отдельно от аккаунта ChatGPT. Вставить команду можно на главном экране.','This local edition is separate from ChatGPT. Paste a command on the home screen.'):
  t('Для задач из чата войдите в тот же аккаунт и откройте «Из ChatGPT».','For tasks from chat, use the same account and open ChatGPT in Pulse.'))+'</p>':'')+'</section>'
 const prompt=root.querySelector('#web-install')
 if(prompt)prompt.onclick=async()=>{
   if(!installEvent)return
   const pending=installEvent;installEvent=null;prompt.hidden=true
   try{await pending.prompt()}catch{/* The platform-specific steps stay visible. */}
 }
 root.querySelector('#install-ready').onclick=()=>go('device')
 root.querySelector('#install-talk').onclick=()=>go('companion')
}
