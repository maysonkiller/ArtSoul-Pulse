import {appLinks} from './app-link.js'
import {href, labels, validate} from './core.js'
import {t} from './locale.js'
import {escape, icon} from './ui.js'

const duration=600_000, fresh=60_000
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const origins={music:'https://music.youtube.com',youtube:'https://www.youtube.com',apple:'https://music.apple.com'}

// Treat the inbox as data. Links are always derived from the typed command,
// never from a destination, protocol or callback supplied by the sender.
function command(raw,deviceId){
 if(!raw||typeof raw.id!=='string'||!uuid.test(raw.id)||raw.deviceId!==deviceId||
    !Number.isSafeInteger(raw.created)||!Number.isSafeInteger(raw.expires)||
    raw.created<=0||raw.created>=raw.expires||raw.expires-raw.created>1_800_000||
    (raw.status!==undefined&&raw.status!=='pending'))return
 try{
  const {kind,value}=validate(raw.kind,raw.value)
  const task={id:raw.id,kind,value,created:raw.created,expires:raw.expires,deviceId}
  if(!Object.hasOwn(origins,kind))return {task}
  const link=new URL(href(task))
  if(link.origin!==origins[kind]||link.username||link.password||link.hash)return
  return {task,url:link.href}
 }catch{return}
}

export function mountReceiver(root,{device,api,active,notify,review,requestPoll,open}){
 const doc=root.ownerDocument,win=doc.defaultView
 const deviceId=device.id
 const panel=doc.createElement('section')
 panel.className='receiver'
 panel.setAttribute('aria-labelledby','receiver-title')
 panel.innerHTML=`
  <div class="receiver-top">
   <h2 id="receiver-title">${icon('device')}${t('Пульт','Remote')}</h2>
   <span id="receiver-time">10:00</span>
  </div>
  <div class="receiver-target">${t('Приём на устройстве','Receiving on')} <strong dir="auto">${escape(device.name)}</strong></div>
  <div id="receiver-setup">
   <p>${t('Оставьте эту вкладку открытой. Отправьте команду через ArtSoul Pulse из ChatGPT на компьютере.','Keep this tab open. Send a command through ArtSoul Pulse from ChatGPT on your computer.')}</p>
   <label class="receiver-option">
    <input id="receiver-auto" type="checkbox" autocomplete="off">
    <span>${t('Автоматически открывать новые запросы к YouTube Music, YouTube и Apple Music','Automatically open new requests for YouTube Music, YouTube and Apple Music')}</span>
   </label>
   <p class="fine">${t('Включайте только для своих команд. Приложение или сайт откроется на этом экране. Браузер может потребовать нажатия.','Use only for your own commands. The app or site opens on this screen. Your browser may require a tap.')}</p>
  </div>
  <button type="button" class="primary" id="receiver-start">${t('Включить на 10 минут','Enable for 10 minutes')}</button>
  <button type="button" class="secondary" id="receiver-stop" hidden>${icon('stop')}${t('Остановить пульт','Stop remote')}</button>
  <div id="receiver-status" role="status"></div>
  <div id="receiver-result" role="status"></div>
  <div id="receiver-tasks"></div>
  <p class="fine" id="receiver-help" hidden>${t('Пока пульт включён, автоблокировка Pulse отложена. Не сворачивайте Pulse и не блокируйте экран. Переключение вкладки остановит пульт.','Pulse auto-lock is paused during this session. Keep Pulse open and the screen unlocked. Switching tabs stops the remote.')}</p>`
 root.replaceChildren(panel)
 const get=id=>panel.querySelector('#receiver-'+id)
 const start=get('start'),stop=get('stop'),auto=get('auto'),status=get('status')
 const cards=get('tasks'),result=get('result'),clock=get('time')
 let session=null,timer,disposed=false,starting=false,serial=0
 const visible=()=>!disposed&&panel.isConnected&&active()&&!doc.hidden&&doc.hasFocus()
 const elapsed=()=>Math.max(0,win.performance.now()-session.local)
 const now=()=>session.server+elapsed()
 function end(message=''){
  serial++
  clearInterval(timer)
  session=null
  starting=false
  auto.checked=false
  start.hidden=auto.disabled=get('setup').hidden=false
  stop.hidden=get('help').hidden=true
  panel.classList.remove('listening')
  cards.replaceChildren()
  result.replaceChildren()
  status.textContent=message
  clock.textContent='10:00'
 }
 const pause=()=>{
  if(session||starting)end(t('Пульт остановлен. Для продолжения включите его снова.','Remote stopped. Start it again to continue.'))
 }
 function running(){
  if(!session)return false
  if(!visible()){pause();return false}
  if(elapsed()>=duration){
   end(t('10 минут истекли. Приём остановлен.','10 minutes elapsed. Remote stopped.'))
   return false
  }
  return true
 }
 function tick(){
  if(!running())return
  const seconds=Math.max(0,Math.ceil((duration-elapsed())/1000))
  clock.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
  if(session.linkUntil&&now()>=session.linkUntil){
   session.linkUntil=0
   result.replaceChildren()
  }
  paint()
 }
 function paint(){
  const s=session
  const pending=s.pending
  const message=pending?t('Проверяю получателя…','Checking the receiver…'):
    !s.connected?t('Нет связи. Жду подключения…','Offline. Waiting to reconnect…'):
    s.auto?t('На связи · Автопереход включён','Connected · Auto-open on'):
      t('На связи · Команды ждут нажатия','Connected · Tap to open requests')
  if(status.textContent!==message)status.textContent=message
  const rows=s.rows.filter(({task})=>!s.attempts.has(task.id)&&task.expires>now())
  // Keep the focused button intact across identical polls.
  const key=JSON.stringify([s.connected,pending,!!result.firstChild,rows])
  if(key===s.view)return
  s.view=key
  cards.replaceChildren()
  if(!rows.length&&!result.firstChild&&s.connected&&!pending){
   cards.textContent=t('Ожидаю команду для этого устройства.','Waiting for a command for this device.')
  }
  let firstMedia=true,firstReview=true
  for(const entry of rows){
   const {task,url}=entry
   const button=doc.createElement('button')
   button.type='button'
   button.className=url?'primary':'secondary'
   if(url&&firstMedia){button.id='receiver-open';firstMedia=false}
   if(!url&&firstReview){button.id='receiver-review';firstReview=false}
   const action=url?t('Открыть ','Open '):t('Проверить · ','Review · ')
   const earlier=task.created<=s.server?t('До запуска · ','Earlier · '):''
   button.textContent=earlier+action+labels[task.kind]+(url&&task.value?' · '+task.value:'')
   button.disabled=!!pending||!s.connected
   button.onclick=()=>{
    if(!button.isConnected||session!==s||!running()||s.pending||!s.connected||task.expires<=now())return
    if(url)claim(entry,false)
    else review(task)
   }
   cards.append(button)
  }
 }
 function automatic(s,entry){
  const age=now()-entry.task.created
  return s.auto&&entry.url&&entry.task.created>s.server&&age>=0&&age<fresh
 }
 async function claim(entry,automaticRequest){
  if(!running())return
  const s=session,{task,url}=entry
  if(!url||!s.connected||s.pending||s.attempts.has(task.id)||task.expires<=now())return
  s.pending=task.id
  s.attempts.add(task.id)
  result.replaceChildren()
  paint()
  try{
   const reply=await api('launch',{id:task.id})
   if(session!==s||!running())return
   if(reply?.ok!==true||task.expires<=now())throw Error()
   // Approval is now consumed on the server. Keep one direct user-gesture
   // link if iOS blocks the jump after the asynchronous acknowledgement.
   s.linkUntil=task.expires
   const links=appLinks(task,win.navigator)
   const link=doc.createElement('a')
   link.href=links.primary
   link.className='secondary'
   link.id='receiver-link'
   link.rel='noreferrer noopener'
   link.textContent=t('Перейти в ','Continue to ')+labels[task.kind]
   link.onclick=event=>{
    if(session!==s||!running()||task.expires<=now())event.preventDefault()
   }
   result.textContent=t('Запрос принят. Если переход не произошёл, нажмите ниже.','Request received. If the app or site didn’t open, tap below.')
   result.append(link)
   if(links.web){
    const browser=doc.createElement('a')
    browser.href=links.web
    browser.id='receiver-browser'
    browser.className='quiet'
    browser.rel=link.rel
    browser.onclick=link.onclick
    browser.textContent=t('Открыть в браузере','Open in browser')
    result.append(browser)
   }
   if(s.connected&&(!automaticRequest||automatic(s,entry))){
    try{open(links.primary)}catch{/* The manual link remains available. */}
   }
  }catch{
   if(session!==s||!running())return
   // Never automatically retry a failed or uncertain claim. Offer manual
   // review only after a fresh poll still reports the same pending item.
   s.manual.add(task.id)
   s.rows=s.rows.filter(row=>row.task.id!==task.id)
   s.attempts.delete(task.id)
   notify(t('Переход не подтверждён. Обновите очередь перед повтором.','Request not confirmed. Refresh the inbox before retrying.'))
  }finally{
   if(session===s&&running()){
    s.pending=''
    paint()
    requestPoll()
   }
  }
 }
 function update(items,connected){
  if(!running())return
  const s=session
  s.connected=connected===true
  if(!s.connected){paint();return}
  const seen=new Set()
  s.rows=[]
  for(const raw of Array.isArray(items)?items:[]){
   const entry=command(raw,deviceId)
   if(!entry||seen.has(entry.task.id)||entry.task.expires<=now()||entry.task.created>now())continue
   seen.add(entry.task.id)
   s.rows.push(entry)
  }
  const next=s.rows.find(entry=>automatic(s,entry)&&!s.attempts.has(entry.task.id)&&!s.manual.has(entry.task.id))
  if(next&&!s.pending)claim(next,true)
  else paint()
 }
 start.onclick=async()=>{
  if(starting||session||!visible()||!uuid.test(deviceId))return
  const seq=++serial
  const allow=auto.checked
  starting=true
  start.hidden=auto.disabled=get('setup').hidden=true
  stop.hidden=false
  status.textContent=t('Проверяю привязку…','Checking device link…')
  try{
   // Start the monotonic timer before the round trip. A slow response
   // should shorten the window, never make an old task appear newer.
   const local=win.performance.now()
   const state=await api('receiver',{})
   if(seq!==serial)return
   if(!visible()||state?.current!==deviceId||!Number.isSafeInteger(state.now)||state.now<=0||
      win.performance.now()-local>=duration)throw Error()
   starting=false
   session={local,server:state.now,auto:allow,connected:true,
    pending:'',rows:[],attempts:new Set(),manual:new Set()}
   get('help').hidden=false
   panel.classList.add('listening')
   tick()
   timer=setInterval(tick,1000)
   panel.scrollIntoView?.({block:'center'})
   requestPoll()
  }catch{
   if(seq===serial)end(t('Не удалось проверить устройство. Проверьте сеть и привязку.','Unable to verify this device. Check the connection and device link.'))
  }
 }
 const visibility=()=>{if(doc.hidden)pause()}
 stop.onclick=pause
 win.addEventListener('blur',pause)
 win.addEventListener('pagehide',pause)
 doc.addEventListener('visibilitychange',visibility)
 doc.addEventListener('freeze',pause)
 return {update,running,stop(){
  disposed=true
  end()
  win.removeEventListener('blur',pause)
  win.removeEventListener('pagehide',pause)
  doc.removeEventListener('visibilitychange',visibility)
  doc.removeEventListener('freeze',pause)
  panel.remove()
 }}
}
