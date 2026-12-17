// An authenticated browser carries the response back. No account tokens or
// conversation data cross the app boundary. The worker verifies the signature.
import {t} from './locale.js'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const site=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2}chatgpt\.site$/
export function validOffer({host,ticket,at},now=Date.now()){
 return typeof host==='string'&&site.test(host)&&typeof ticket==='string'&&uuid.test(ticket)&&
  Number.isSafeInteger(at)&&at%60000===0&&at>now&&at<=now+366*86400000
}
export function ticketURL({host,ticket,at}){
 return validOffer({host,ticket,at})?'artsoulpulse://verify?host='+host+'&ticket='+ticket+'&at='+at:''
}
export function alarmValue(at){
 if(!Number.isSafeInteger(at)||at%60000!==0||at<=Date.now()||at>Date.now()+366*86400000)return null
 const d=new Date(at)
 const two=n=>String(n).padStart(2,'0')
 return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())+' '+two(d.getHours())+':'+two(d.getMinutes())
}
export function receiptFragment(hash){
 if(!hash.startsWith('#pulse-receipt='))return null
 const value=hash.slice(15)
 return /^[a-f0-9.-]{310,340}$/.test(value)&&uuid.test(value.split('.')[0])?value:''
}

export function linkAction({api,id,active,open}){
 let waiting=false,cached
 return async (at,show,stillCurrent=()=>true)=>{
  if(waiting||!active())return
  waiting=true
  try{
   // Safari may require a new tap after a network request. A second tap
   // on the same live draft opens synchronously, with the same ticket.
   if(cached?.at===at&&cached.expires>Date.now()&&stillCurrent()){
    open(cached.url)
    return
   }
   cached=null
   show(t('Готовлю передачу на iPhone…','Preparing the iPhone request…'))
   const offer=await api('ticket',{id,at})
   if(!active()||!stillCurrent())return
   if(offer.at!==at||!Number.isSafeInteger(offer.expires)||offer.expires<=Date.now())throw Error()
   const url=ticketURL({...offer,host:location.hostname})
   if(!url)throw Error()
   cached={url,at,expires:offer.expires}
   show(t('Если приложение не открылось, нажмите кнопку ещё раз. Подтвердите в Pulse на iPhone. При первом подключении запомните код из окна приложения. После проверки вернитесь к разговору.','Tap again if the app did not open. Confirm in Pulse on iPhone. On first connection remember the code in the app. Return to the conversation after verification.'))
   open(url)
  }catch{
   if(active())show(t('Связь с iPhone не подтверждена. Проверьте доступ и срок задачи.','No verified connection. Check sign-in and task expiry.'))
  }finally{waiting=false}
 }
}

export function resultScreen({render,btn,back,on,copy,say},id,alarm){
 if(!uuid.test(id))return
 let headline=t('Заметка сохранена','Note saved')
 let detail=t('Pulse перечитал запись в зашифрованном журнале и передал статус.','Pulse read back the encrypted entry and reported its status.')
 if(alarm){
  if(!Number.isSafeInteger(alarm.at)||!Number.isInteger(alarm.offset)||Math.abs(alarm.offset)>840||!Number.isSafeInteger(alarm.checked))return
  const local=new Date(alarm.at+alarm.offset*60000).toISOString()
  headline=t('iPhone подтвердил будильник','iPhone verified the alarm')
  detail=local.slice(0,10)+' · '+local.slice(11,16)+t(' по времени телефона. Проверка расписания выполнена в ',' phone time. Schedule checked at ')+new Date(alarm.checked).toLocaleTimeString()+'.'
  if(alarm.at<=Date.now())detail+=t(' Время уже прошло. Звонок не проверен.',' This time has passed. Ringing was not verified.')
 }
 const request=t('Через ArtSoul Pulse проверь результат задачи ','Use ArtSoul Pulse to check task ')+id+t(' с помощью pulse_status. Озвучь результат.',' with pulse_status. Read out the result.')
 render(back()+'<section class="wake-card" id="result-ready" role="status"><div class="wake-head">✓ ArtSoul Pulse · '+id.slice(0,8)+'</div><h1>'+headline+'</h1><p>'+detail+'</p></section>'+
 '<p>'+t('Статус доступен в ChatGPT. Вернитесь в разговор и скажите «Проверь результат в Pulse».','The status is available in ChatGPT. Go back to your conversation and say “Check the Pulse result”.')+'</p>'+
 btn('copy-status',t('Скопировать запрос для Dot','Copy request for Dot'),'primary')+
 '<p class="fine">'+t('Если задач несколько, вставьте скопированный запрос. Он содержит только номер этой задачи.','For multiple tasks, paste the copied request. It includes only this task ID.')+'</p>','inbox')
 on('copy-status',()=>copy(request))
 say(headline+'. '+detail)
}

export function receiveProof(proof,{api,render,btn,back,on,active,done}){
 let waiting=false
 const paint=(pair,reason='')=>{
  render(back()+'<h1>'+t('Ответ iPhone','iPhone response')+'</h1>'+
   (pair?'<p>'+t('При первом подключении введите 8 символов из окна «Установить и сообщить» на своём iPhone. Используйте только код, который видели в приложении Pulse.','For the first connection enter the 8 characters from “Set and report” on your iPhone. Only use the code shown in your Pulse app.')+'</p><label>'+t('Код сверки устройства','Device verification code')+'<input autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="off" id="pair-code" maxlength="8" placeholder="0000abcd"></label>'+
   '<p class="fine">'+t('Сайт сохранит отпечаток ключа этого устройства до отвязки. Оставьте PIN и пароль при себе.','This site will remember the device key fingerprint until you unlink it. Never enter your PIN or password here.')+'</p>':'')+
   '<p id="receipt-state" role="status">'+reason+'</p>'+btn('pair-confirm',pair?t('Подключить iPhone','Link this iPhone'):t('Проверить ещё раз','Retry verification'),'primary'),'inbox')
  const view=document.querySelector('#receipt-state')
  on('pair-confirm',()=>submit(view,pair))
  return view
 }
 async function submit(view,pair){
  if(waiting||!active()||!view.isConnected)return
  const code=document.querySelector('#pair-code')?.value.trim().toLowerCase()
  if(pair&&!/^[\da-f]{8}$/.test(code||'')){
   view.textContent=t('Введите все восемь символов.','Enter all eight characters.')
   return
  }
  waiting=true
  view.textContent=t('Проверяю подпись и время…','Checking the signature and time…')
  try{
   if(!proof)throw Error()
   const response=await api('receipt',pair?{proof,code}:{proof})
   if(!active()||!view.isConnected)return
   if(response.pair===true&&!pair)return paint(true)
   if(response.ok!==true||!uuid.test(response.id))throw Error()
   done(response.id,response)
  }catch(err){
   if(active()&&view.isConnected)view.textContent=err.status===403
    ?t('Код или устройство не совпали. Сверьте код на своём iPhone.','Code or device mismatch. Verify on your own iPhone.')
    :t('Ответ не проверен. Проверьте сеть и срок задачи. Перед повтором откройте «Будильники Pulse».','Response not verified. Check your connection, task expiry and Pulse alarms before retrying.')
  }finally{waiting=false}
 }
 submit(paint(false),false)
}
