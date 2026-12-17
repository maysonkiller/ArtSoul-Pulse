import {t,locale} from './locale.js'
import {icon,escape as e} from './ui.js'

const labels={
 iphone:'iPhone',android:'Android',tablet:t('Планшет','Tablet'),
 pc:t('Компьютер','Computer'),browser:t('Браузер','Browser')
}
const phone=d=>d.type==='iphone'||d.type==='android'
const desktop=type=>type==='pc'||type==='browser'
const validName=name=>/^[\p{L}\p{N} ._-]{1,32}$/u.test(name)&&/[\p{L}\p{N}]/u.test(name)
const invalid=t('Выберите имя из 1–32 букв и цифр. Можно добавить пробел, точку, дефис или подчёркивание.','Use 1–32 letters or digits. Spaces, periods, hyphens and underscores are also allowed.')

// Only a suggestion for this form. Neither the user agent nor the platform is sent.
function suggestType({userAgent='',platform='',maxTouchPoints=0}){
 if(/iPhone|iPod/i.test(userAgent))return 'iphone'
 if(/iPad|Tablet/i.test(userAgent)||platform==='MacIntel'&&maxTouchPoints>1)return 'tablet'
 if(/Android/i.test(userAgent))return /Mobile/i.test(userAgent)?'android':'tablet'
 if(/Windows|Macintosh|Linux x|CrOS|Win32|MacIntel/i.test(userAgent+' '+platform))return 'pc'
 return 'browser'
}
function seen(device){
 const stamp=device.lastSeen
 const when=new Date(stamp)
 if(!Number.isFinite(stamp)||!Number.isFinite(+when)||stamp<=0)return t('Пока нет сигнала','No check-in yet')
 const recent=Date.now()-stamp<60000&&Date.now()-stamp>=-30000
 return (recent?t('Недавно на связи','Seen recently'):t('Последняя связь','Last seen'))+' · '+
  when.toLocaleString(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
}
function caption(device){
 return labels[device.type]+' · '+device.id.slice(0,8)
}
function command(device){
 const type=labels[device.type],name=device.name
 return t('Через ArtSoul Pulse открой YouTube Music на '+type+' «'+name+'».',
  'Use ArtSoul Pulse to open YouTube Music on my '+type+' “'+name+'”.')
}
const firstType=devices=>devices.find(d=>d.isDefault)||devices[0]

export function mountDevices(root,{api,notify,copy,changed}){
 const doc=root.ownerDocument,win=doc.defaultView
 const suggested=suggestType(win.navigator)
 const panel=doc.createElement('section')
 panel.className='linked-devices'
 root.replaceChildren(panel)
 panel.innerHTML='<header><h1>'+t('Связанные устройства','Linked devices')+'</h1>'+
  '<button type="button" class="quiet" id="linked-refresh" aria-label="'+t('Обновить список','Refresh devices')+'">'+icon('refresh')+'</button></header>'+
  '<p role="status" class="fine"></p><div class="linked-body"></div>'
 const message=panel.querySelector('[role=status]'),body=panel.querySelector('.linked-body')
 const find=id=>panel.querySelector('#'+id)
 let closed=false,busy=false
 const active=()=>!closed&&panel.isConnected&&panel.parentNode===root
 function info(text,warning=false){
  message.className=warning?'warning':'fine'
  message.textContent=text
  message.hidden=!text
 }
 function show(data){
  const {devices,current}=data
  const here=devices.find(d=>d.id===current)
  const target=devices.find(d=>d.isDefault)
  const phones=devices.filter(phone)
  const type=here?.type||suggested
  const canShare=desktop(type)&&win.location.protocol==='https:'
  const defaultLabel=target?t('Получатель по умолчанию','Default destination'):t('Получатель не выбран','No default device')
  let html='<div class="linked-destination"><span>'+defaultLabel+'</span>'
  if(target)html+='<strong><bdi>'+e(target.name)+'</bdi></strong><small>'+e(caption(target))+' · '+e(seen(target))+'</small>'
  else html+='<p>'+t('Подключите телефон или выберите основное устройство в списке.','Link a phone or choose a default device below.')+'</p>'
  if(here)html+='<p>'+t('В этом браузере','This browser')+' · <bdi>'+e(here.name)+'</bdi></p>'
  html+='</div>'

  if(canShare)html+='<div class="linked-share"><p>'+t('Откройте эту ссылку на телефоне под тем же аккаунтом ChatGPT и привяжите его.','Open this link on the phone with the same ChatGPT account and link the phone.')+'</p>'+
   '<button type="button" class="secondary" id="linked-share">'+icon('copy')+t('Скопировать ссылку для телефона','Copy setup link for phone')+'</button></div>'
  if(!here){
   html+='<form class="prefs" id="linked-form"><h2>'+t('Привязать этот браузер','Link this browser')+'</h2>'+
    '<label for="link-type">'+t('На каком устройстве открыт Pulse?','Where is Pulse open?')+'</label>'+
    '<select id="link-type">'+Object.entries(labels).map(([key,title])=>'<option value="'+key+'">'+title+'</option>').join('')+'</select>'+
    '<label for="link-name">'+t('Название в ChatGPT','Name in ChatGPT')+'</label>'+
    '<input id="link-name" type="text" autocomplete="off" maxlength="64" required aria-describedby="link-tip">'+
    '<small id="link-tip">'+t('Выберите название без личных данных. Каждый браузер привязывается отдельно.','Choose a name without personal details. Each browser links separately.')+'</small>'+
    '<button type="submit" class="primary" id="link-device">'+icon('add')+t('Привязать устройство','Link device')+'</button></form>'
  }else{
   html+='<div class="linked-listen"><p>'+t('Для приёма команд включите «Пульт» на нужном устройстве. Оставьте вкладку открытой, а экран включённым. Сеанс длится 10 минут.','Turn on Remote on the receiving device. Keep the tab visible and the screen awake. The session lasts 10 minutes.')+'</p>'+
    '<button type="button" class="secondary" id="linked-remote">'+t('К пульту','Go to Remote')+icon('arrow')+'</button></div>'
  }
  if(phones.length){
   html+='<section class="linked-example"><h2>'+t('Скажите в ChatGPT на ПК','Say this in ChatGPT on your computer')+'</h2>'
   if(phones.length>1)html+='<label for="linked-phone">'+t('Телефон для примера','Phone for the example')+'</label><select id="linked-phone">'+
    phones.map((p,j)=>'<option value="'+j+'">'+e(p.name)+' · '+e(caption(p))+'</option>').join('')+'</select>'
   html+='<p dir="auto" id="linked-text"></p>'+
    '<button type="button" class="quiet" id="linked-command">'+icon('copy')+t('Скопировать точную команду','Copy exact command')+'</button></section>'
  }
  if(devices.length){
   html+='<h2>'+t('Устройства аккаунта','Account devices')+'</h2><ul class="linked-list">'
   devices.forEach((d,j)=>{
    html+='<li><div class="linked-name">'+icon(desktop(d.type)?'web':'device')+'<bdi>'+e(d.name)+'</bdi></div>'+
     '<small>'+e(caption(d))+(d.id===current?t(' · Этот браузер',' · This browser'):'')+'</small>'+
     '<small>'+e(seen(d))+'</small><div class="linked-actions">'+
     (d.isDefault?'<span>'+icon('check')+t('Основное','Default')+'</span>':
      '<button type="button" data-set-default="'+j+'" class="quiet">'+t('Сделать основным','Set as default')+'</button>')+
     '<button type="button" data-unlink="'+j+'" class="quiet">'+t('Отвязать','Unlink')+'</button></div></li>'
   })
   html+='</ul>'
  }
  body.innerHTML=html
  if(canShare)find('linked-share').onclick=()=>copy(win.location.origin+'/?open=devices')
  if(!here){
   const select=find('link-type'),input=find('link-name')
   const updateName=()=>{
    let name=labels[select.value],i=2
    while(devices.some(d=>d.name===name))name=labels[select.value]+' '+i++
    if(!input.value.trim()||input.value===input.defaultValue)input.value=name
    input.defaultValue=name
   }
   select.value=type
   updateName()
   select.onchange=updateName
   input.oninput=()=>input.setCustomValidity('')
   find('linked-form').onsubmit=event=>{
    event.preventDefault()
    const name=input.value.trim().normalize('NFC')
    if(!validName(name)){
     input.setCustomValidity(invalid)
     input.reportValidity()
     return
    }
    load('link',{type:select.value,name})
   }
  }else{
   const remote=doc.getElementById('receiver-start')||doc.getElementById('receiver-hub')
   find('linked-remote').hidden=!remote
   find('linked-remote').onclick=()=>{
    const go=doc.getElementById('receiver-start')||doc.getElementById('receiver-hub')
    go?.scrollIntoView?.({block:'center'})
    go?.focus({preventScroll:true})
   }
  }
  if(phones.length){
   const select=find('linked-phone')
   const update=()=>{
    const device=phones[select?.selectedIndex??0]
    const phrase=command(device)
    find('linked-text').textContent=phrase
    find('linked-command').onclick=()=>copy(phrase+t(
     ' Сверь ID в pulse_devices. Только для этого ID вызови pulse_prepare с kind=music, value="", target=',
     ' Verify the ID in pulse_devices. Only for this ID call pulse_prepare with kind=music, value="", target=')+device.id)
   }
   if(select){select.selectedIndex=phones.indexOf(firstType(phones));select.onchange=update}
   update()
  }
  for(const button of body.querySelectorAll('[data-set-default]')){
   const d=devices[Number(button.dataset.setDefault)]
   button.setAttribute('aria-label',button.textContent+' · '+d.name+' · '+caption(d))
   button.onclick=()=>load('default-device',{id:d.id})
  }
  for(const button of body.querySelectorAll('[data-unlink]')){
   const d=devices[Number(button.dataset.unlink)]
   button.setAttribute('aria-label',button.textContent+' · '+d.name+' · '+caption(d))
   button.onclick=()=>{
    if(!active()||busy)return
    if(win.confirm(t('Отвязать «'+d.name+'» ('+caption(d)+')? Ожидающие задачи для этого устройства будут отменены.',
     'Unlink “'+d.name+'” ('+caption(d)+')? Pending tasks for this device will be cancelled.')))load('unlink',{id:d.id})
   }
  }
 }
 async function load(name,fields){
  if(!active()||busy)return
  busy=true
  panel.setAttribute('aria-busy','true')
  for(const control of panel.querySelectorAll('button,select,input'))control.disabled=true
  info(name==='devices'?t('Проверяю устройства…','Checking devices…'):t('Сохраняю…','Saving…'))
  try{
   const data=await api(name,fields)
   if(!active())return
   if(!Array.isArray(data?.devices)||data.devices.some(d=>!d||!Object.hasOwn(labels,d.type)||
     typeof d.id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(d.id)||typeof d.name!=='string'||!validName(d.name)))throw Error()
   changed(data)
   if(!active())return
   show(data)
   info('')
   if(name!=='devices')notify(name==='link'?t('Устройство привязано.','Device linked.'):name==='unlink'?t('Устройство отвязано.','Device unlinked.'):t('Основное устройство изменено.','Default device changed.'))
  }catch(err){
   if(!active())return
   info(err.status===400?invalid:err.status===409?t('Список изменился или достигнут лимит в 16 устройств. Обновите список.','The list changed or the 16-device limit was reached. Refresh devices.'):
    t('Не удалось проверить устройства. Проверьте подключение и вход в ChatGPT, затем обновите список.','Could not check devices. Check your connection and ChatGPT sign-in, then refresh.'),true)
  }finally{
   busy=false
   if(active()){
    panel.removeAttribute('aria-busy')
    for(const control of panel.querySelectorAll('button,select,input'))control.disabled=false
   }
  }
 }
 find('linked-refresh').onclick=()=>load('devices',{})
 load('devices',{})
 return ()=>{closed=true;panel.remove()}
}
