import {t} from './locale.js'
import {escape,icon} from './ui.js'
import {guard,labels,validate} from './core.js'
import {appLinks} from './app-link.js'

// These targets never carry a recipient, search terms or a message. Other
// commands keep the explicit destination review, even if they came from chat.
const destinations=['telegram','sms','youtube','music','apple']
export function mountLauncher(root,task,{native,copy,notify,edit,showProfile,speak}){
 const {kind,query=''}=task
 if(!destinations.includes(kind)||task.value)throw Error('Unknown action')
 const name=labels[kind]
 const telegram=kind==='telegram'
 const iosBridge=native&&window.webkit?.messageHandlers?.pulseLaunch
 const platform=iosBridge?'ios':native&&window.PulseAndroid?'android':root.ownerDocument.defaultView.navigator
 const {primary:target,web}=appLinks({kind,value:''},platform)
 const linkText=web?t('Открыть приложение ','Open the app · ')+name:t('Открыть ','Open ')+name
 // In the native iOS view a new window marks the explicit website button.
 // The delegate still requires a user tap and an exact, permitted homepage.
 const webTarget=iosBridge?' target="_blank"':''
 root.innerHTML='<div class="line"><span class="badge '+kind+'">'+icon(kind)+'</span><h1>'+name+'</h1></div>'+
   '<p role="status" id="launch-info"></p>'+
   (native?'<button class="primary" id="launch-go">'+linkText+'</button>':
    '<a class="primary" rel="noreferrer noopener" id="launch-go" href="'+escape(target)+'">'+linkText+'</a>')+
   (web?'<a class="secondary" id="launch-web" rel="noreferrer noopener"'+webTarget+' href="'+escape(web)+'">'+t('Открыть сайт','Open website')+'</a>':'')+
   (telegram?'<label for="tg-lookup">'+t('Публичное имя или поиск по тексту','Public username or search text')+'</label>'+
    '<input id="tg-lookup" autocomplete="off" maxlength="100" placeholder="@example">'+
    '<div class="tg-filters"><button id="tg-last">'+t('Последнее сообщение','Latest message')+'</button><button id="tg-unread">'+t('Непрочитанные','Unread')+'</button></div>'+
    '<p id="tg-tip" role="status"></p><button class="secondary" id="tg-act"></button>':
    '<button id="launch-edit" class="secondary">'+(kind==='sms'?t('Указать номер','Enter a number'):t('Найти по названию','Search by title'))+'</button>')
 const $=key=>root.querySelector('#'+key)
 const info=$('launch-info')
 const fallback=web?t('Если приложение не открылось, нажмите кнопку ниже. Сайт можно выбрать отдельно.','If the app did not open, tap the button below. You can also choose the website.'):
  t('Нажмите кнопку открытия, если приложение не запустилось.','Tap Open if the app did not launch.')
 info.textContent=kind==='sms'?t('Без адресата. Сообщения не отправляются.','No recipient. No message is sent.'):fallback
 let closed=false
 const blocked=ev=>{
   if(!closed&&ev.detail?.kind===kind&&ev.detail?.status==='blocked')info.textContent=fallback
 }
 window.addEventListener('pulse-launch',blocked)
 function launch(){
   if(closed||document.hidden)return
   if(native){
     try{
       if(window.PulseAndroid?.launchKnown?.(kind))return
       const ios=window.webkit?.messageHandlers?.pulseLaunch
       if(ios){ios.postMessage({kind});return}
     }catch{}
     info.textContent=t('Приложение не открылось. Проверьте установку или выберите другое действие.','Could not open the app. Check installation or choose another action.')
     return
   }
   // A completed dictation can outlast browser user activation. For these
   // fixed destinations try the app once, retaining a direct tap if blocked.
   if(web||target.startsWith('https:')||navigator.userActivation?.isActive){
     try{window.location.assign(target);return}catch{}
   }
   info.textContent=fallback
   speak?.(fallback)
 }
 if(native)$('launch-go').onclick=launch
 if(telegram){
   const input=$('tg-lookup'),tip=$('tg-tip'),act=$('tg-act')
   const update=()=>{
     const value=input.value.trim()
     const last=/^(?:последнее сообщение|last message)$/i.test(value)
     const unread=/^(?:непрочитанные|unread)$/i.test(value)
     act.hidden=last||unread||!value
     if(last||unread){
       tip.textContent=(last?t('В Telegram откройте нужный чат и перейдите к последнему сообщению.','Open the chat in Telegram and scroll to its latest message.'):
         t('В Telegram выберите папку непрочитанных, если она настроена.','Open your Unread folder in Telegram if configured.'))+
         t(' Pulse не читает переписку.',' Pulse cannot read your messages.')
       return
     }
     const profile=value.startsWith('@')
     tip.textContent=profile?t('Откроется публичный профиль.','Open a public profile.'):
       t('Скопируйте запрос и вставьте в поиск Telegram. Pulse не видит ваши чаты.','Copy the query, then paste it in Telegram search. Pulse cannot read your chats.')
     act.textContent=profile?t('Проверить профиль','Review profile'):t('Скопировать запрос','Copy search text')
   }
   input.value=query
   input.oninput=update
   $('tg-last').onclick=()=>{input.value=t('последнее сообщение','last message');update()}
   $('tg-unread').onclick=()=>{input.value=t('непрочитанные','unread');update()}
   act.onclick=async()=>{
     try{
       const value=input.value.trim()
       guard(value)
       if(!value)return
       if(value.startsWith('@'))return showProfile('@'+validate('telegram',value).value)
       await copy(value)
     }catch(error){notify(error.message)}
   }
   update()
 }else $('launch-edit').onclick=edit
 const cleanup=()=>{closed=true;window.removeEventListener('pulse-launch',blocked)}
 cleanup.launch=launch
 return cleanup
}
