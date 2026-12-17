import {mountDevices} from './linked-devices.js'
import {mountReceiver} from './receiver.js'
import {t} from './locale.js'
import {escape} from './ui.js'

export const deliveryStatus=state=>({
 pending:t('Команда ждёт получателя.','Waiting for the receiver.'),
 launch_requested:t('Получатель запросил открытие. Воспроизведение не подтверждено.','The receiver requested a launch. Playback is unconfirmed.'),
 dismissed:t('Команда отменена.','Request dismissed.'),
 received:t('Получено. Результат пока не подтверждён.','Received. No confirmed result yet.')
}[state]||t('Проверьте результат в ChatGPT.','Check the result in ChatGPT.'))

function sender(root,{devices,current},api){
 const others=devices.filter(d=>d.id!==current)
 root.replaceChildren()
 if(!others.length)return
 root.innerHTML='<div class="linked-devices card"><h2>'+t('Проверить связь','Test connection')+'</h2>'+
  '<label for="test-device">'+t('Где открыть YouTube Music?','Where should YouTube Music open?')+'</label>'+
  '<select id="test-device">'+others.map(d=>'<option value="'+escape(d.id)+'">'+escape(d.name)+' · '+escape(d.type)+' · '+escape(d.id.slice(0,8))+'</option>').join('')+'</select>'+
  '<button class="primary" type="button" id="send-music">'+t('Отправить на устройство','Send to device')+'</button>'+
  '<p id="test-status" role="status"></p><button id="test-refresh" type="button" class="secondary" hidden>'+t('Проверить результат','Check status')+'</button></div>'
 const select=root.querySelector('select'),send=root.querySelector('#send-music')
 const status=root.querySelector('#test-status'),refresh=root.querySelector('#test-refresh')
 select.value=(others.find(d=>d.isDefault)||others.find(d=>['iphone','android'].includes(d.type))||others[0]).id
 let last
 select.onchange=()=>{last=null;status.textContent='';refresh.hidden=true}
 async function submit(check){
  if(send.disabled||!send.isConnected)return
  send.disabled=select.disabled=refresh.disabled=true
  try{
   if(!check)last=null
   if(!last){
    const target=select.value
    const response=await api('send-music',{target})
    if(!send.isConnected||response.device.id!==target)return
    last=response
    status.textContent=last.device.name+' · '+deliveryStatus('pending')
   }else{
    const receipt=await api('where',{id:last.id})
    if(send.isConnected)status.textContent=last.device.name+' · '+deliveryStatus(receipt.status)
   }
  }catch(err){
   status.textContent=err.status===409?t('Проверьте привязку и ожидающие команды. Повтор не отправлен.','Check the device and pending requests. No duplicate was sent.'):err.message
  }finally{
   refresh.hidden=!last
   send.disabled=select.disabled=refresh.disabled=false
  }
 }
 send.onclick=()=>submit(false)
 refresh.onclick=()=>submit(true)
}

export function mountHub(root,{api,notify,copy,review,poll,active}){
 let receiver,id,waiting=false,closed=false
 const host=root.querySelector('#receiver-hub')
 const live=()=>!closed&&root.isConnected&&active()
 function reset(){
  receiver?.stop()
  receiver=null
  id=null
 }
 const unmount=mountDevices(root.querySelector('#linked-hub'),{api,notify,copy,changed(data){
  if(!live())return
  const device=data.devices.find(d=>d.id===data.current)
  if(id!==device?.id){
   reset()
   if(device){
    id=device.id
    receiver=mountReceiver(host,{device,api,active:live,notify,review,
     requestPoll:poll,open:url=>location.assign(url)})
   }
  }
  sender(root.querySelector('#test-hub'),data,api)
  poll()
 }})
 const interval=setInterval(async()=>{
  if(!waiting&&receiver?.running()&&live()){
   waiting=true
   try{await poll()}finally{waiting=false}
  }
 },3000)
 return {
  running:()=>!!receiver?.running(),
  update(items,connected,current){
   if(!live()||!receiver)return
   if(connected&&current!==id){
    reset()
    host.textContent=t('Привязка изменилась. Обновите список устройств.','Device link changed. Refresh devices.')
   }else receiver.update(items,connected)
  },
  stop(){closed=true;clearInterval(interval);reset();unmount()}
 }
}
