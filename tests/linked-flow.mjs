// Two independent browser installations of app.js, one signed-in Site user.
// Only the browser APIs, Sites ingress and the final OS navigation are simulated.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {MessageChannel,Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {IDBFactory} from 'fake-indexeddb'
import {JSDOM,VirtualConsole} from 'jsdom'
import site from '../dist/server/index.js'
import {makeDB} from './db.mjs'

const origin='https://pulse.example'

// Each tab has its own globalThis, module cache, storage and timers. Separate
// reply ports let its normal polling requests overlap with a UI interaction.
async function ask(peer,request){
 const {port1,port2}=new MessageChannel()
 peer.postMessage({port:port2,request},[port2])
 try{
  const [{value,error}]=await once(port1,'message')
  if(error)throw Error(error)
  return value
 }finally{port1.close()}
}
function serve(peer,handle){
 peer.on('message',async({port,request})=>{
  try{port.postMessage({value:await handle(request)})}
  catch(error){port.postMessage({error:error.stack})}
  finally{port.close()}
 })
}

async function browser({html,type,name}){
 const log=new VirtualConsole(),errors=[],opens=[]
 log.on('jsdomError',error=>errors.push(error.message))
 const w=new JSDOM(html,{url:origin+'/?open=devices',pretendToBeVisual:true,virtualConsole:log}).window
 for(const key of ['window','document','history','navigator','localStorage','sessionStorage'])
  Object.defineProperty(globalThis,key,{value:w[key],configurable:true})
 Object.defineProperty(w.navigator,'userAgent',{value:type==='iphone'?'Mozilla/5.0 (iPhone) Mobile Safari':'Mozilla/5.0 (Windows NT 10.0)'})
 w.scrollTo=()=>{}
 document.hasFocus=()=>true
 globalThis.indexedDB=new IDBFactory()
 globalThis.confirm=w.confirm=()=>true
 globalThis.location=new Proxy({},{
  get(_,key){return key==='assign'?url=>opens.push(url):w.location[key]}
 })
 // Shorten the remote's poll interval without invoking app internals.
 const schedule=setInterval
 globalThis.setInterval=(fn,ms,...args)=>schedule(fn,ms===3000?200:ms,...args)
 let polls=0,recognizer
 const spoken=[]
 // Feed browser speech events, leaving the app's complete recognition, routing,
 // synthesis and next-turn logic intact. No microphone or external service.
 w.SpeechRecognition=class {
  start(){recognizer=this;this.onstart()}
  abort(){recognizer=null}
 }
 w.SpeechSynthesisUtterance=class {constructor(text){this.text=text}}
 w.speechSynthesis={
  cancel(){},
  speak(utterance){utterance.onstart();spoken.push(utterance.text);utterance.onend()}
 }
 globalThis.fetch=w.fetch=async (input,options={})=>{
  const url=new URL(input,origin)
  const {method,body}=options
  const headers=Object.fromEntries(new Headers(options.headers))
  const response=await ask(parentPort,{url:url.href,method,body,headers})
  if(url.pathname==='/api/inbox')polls++
  return new Response(response.body,response)
 }
 const $=sel=>document.querySelector(sel)
 async function until(label,check=()=>$(label)){
  for(let i=0;i<500;i++){
   assert.deepEqual(errors,[])
   const found=check()
   if(found)return found
   await wait(20)
  }
  assert.fail(type+' timed out waiting for '+label+' · '+$('main').textContent.slice(0,200)+' · '+$('#toast').textContent)
 }
 async function tap(sel){
  const button=await until(sel,()=>{
   const element=$(sel)
   return element&&!element.disabled&&!element.closest('[hidden]')&&element
  })
  button.click()
 }
 function change(sel,value,event='change'){
  const field=$(sel)
  field.value=value
  assert.equal(field.value,value)
  field.dispatchEvent(new w.Event(event,{bubbles:true}))
 }
 async function start(auto){
  assert.equal($('#receiver-auto').checked,false)
  if(auto)await tap('#receiver-auto')
  await tap('#receiver-start')
  await until('.receiver.listening')
 }
 async function say(transcript){
  const before=spoken.length
  const input=await until('speech recognition',()=>recognizer)
  input.onresult({results:[{0:{transcript},isFinal:true}]})
  await until('spoken reply',()=>spoken.length>before)
  assert.match(spoken.at(-1),/Pocket/)
 }
 serve(parentPort,async({action,target})=>{
  if(action==='link'){
   await import('../www/app.js')
   await until('first login',()=>$('#protect')||$('#gate'))
   if($('#protect'))await tap('#protect')
   const gate=await until('#gate')
   $('#phrase').value='Synthetic local test '+type
   $('#again').value=$('#pin').value='357924'
   gate.requestSubmit()
   await until('#link-device')
   change('#link-type',type)
   change('#link-name',name,'input')
   await tap('#link-device')
   await until('#receiver-start')
   await start(type==='pc')
  }else if(action==='send'){
   await until('#test-device')
   change('#test-device',target)
   await tap('#send-music')
   await until('#test-refresh:not([hidden])')
  }else if(action==='check'){
   const before=$('#test-status').textContent
   await tap('#test-refresh')
   await until('sender status update',()=>$('#test-status').textContent!==before)
   assert.match($('#test-status').textContent,/Pocket/)
  }else if(action==='review'){
   await until('#receiver-open')
   assert.deepEqual(opens,[])
  }else if(action==='tap'){
   await tap('#receiver-open')
   await until('#receiver-link')
  }else if(action==='auto'){
   await tap('#receiver-stop')
   await start(true)
  }else if(action==='automatic'){
   await until('launch '+target,()=>opens.length===target&&$('#receiver-link'))
  }else if(action==='type'){
   await tap('#tab-home')
   change('#command','Открой YouTube Music','input')
   $('#commandbox').requestSubmit()
   await until('typed delivery',()=>$('#toast').textContent.includes('Pocket'))
  }else if(action==='dictate'){
   await tap('#speak')
   await say('Открой YouTube Music на моём телефоне')
  }else if(action==='talk'){
   await tap('#companion')
   await tap('#iskraLive')
   const input=await until('continuous dialogue',()=>recognizer)
   const partial='Открой YouTube Music на ПК'
   input.onresult({results:[{0:{transcript:partial},isFinal:false}]})
   assert.equal($('#iskraPartial').textContent,partial)
   await say('Открой YouTube Music на моём айфоне')
   assert.match(spoken.at(-1),/не подтверждено|unconfirmed/)
  }else if(action==='followup'){
   await say('Проверь результат')
   assert.match(spoken.at(-1),/не подтверждено|unconfirmed/)
   assert.ok($('#iskraLog').textContent.includes(spoken.at(-1)))
   await tap('#iskraStop')
  }else if(action==='alarm'){
   await tap('#receiver-review')
   assert.equal((await until('#alarm-time')).value,'05:00')
   assert.equal($('#alarm-calendar').value,target)
   assert.match($('#sleep-time').textContent,/^\d{2}:\d{2}:\d{2}$/)
   assert.equal($('#receive'),null)
   assert.equal($('#wake-receipt').hidden,true)
  }else if(action==='idle'){
   const before=polls
   await until('another poll on the sending PC',()=>polls>before)
   assert.ok($('.receiver.listening'))
   assert.equal($('#receiver-open'),null)
   assert.equal($('#receiver-link'),null)
  }else assert.fail('unknown action')
  assert.deepEqual(errors,[])
  return {opens,link:$('#receiver-link')?.href,web:$('#receiver-browser')?.href}
 })
}

if(!isMainThread)await browser(workerData)
else test('linked Pulse tabs deliver media to the iPhone and preview an alarm without claiming it', {timeout:45_000},async t=>{
 const env={DB:makeDB(),TRUSTED_INGRESS:true}
 const tabs=[],requests=[]
 t.after(async()=>{
  await Promise.all(tabs.map(tab=>tab.terminate()))
  env.DB.close()
 })
 async function request(url,options={}){
  const destination=new URL(url,origin)
  assert.equal(destination.origin,origin)
  const headers=new Headers(options.headers)
  headers.set('origin',origin)
  headers.set('oai-authenticated-user-id','synthetic-linked-owner')
  return site.fetch(new Request(destination,{...options,headers}),env)
 }
 async function tool(name,args){
  const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
  const response=await request('/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body})
  const {result}=await response.json()
  assert.ok(result&&!result.isError,name)
  return result.content[0].text
 }
 const html=await (await request('/')).text()
 async function link(type,name){
  const tab=new Worker(new URL(import.meta.url),{workerData:{type,name,html}})
  tabs.push(tab)
  serve(tab,async({url,...options})=>{
   const response=await request(url,options)
   const path=new URL(url).pathname
   const body=await response.text()
   requests.push({type,path,status:response.status,data:JSON.parse(body),input:options.body&&JSON.parse(options.body)})
   return {body,status:response.status,headers:Object.fromEntries(response.headers)}
  })
  const run=(action,target)=>ask(tab,{action,target})
  await run('link')
  return run
 }
 const phone=await link('iphone','Pocket')
 const pc=await link('pc','Laptop')
 const {devices}=JSON.parse(await tool('pulse_devices',{}))
 assert.equal(devices.length,2)
 const target=devices.find(d=>d.isDefault).id
 assert.equal(devices.find(d=>d.type==='iphone').id,target)
 const status=async id=>JSON.parse(await tool('pulse_status',{id})).items[0]
 const launches=()=>requests.filter(r=>r.path==='/api/launch').map(r=>[r.type,r.status,r.input.id])

 // Force a PC poll while the phone still awaits the default tap to open.
 await pc('send',target)
 await phone('review')
 const sent=requests.find(r=>r.path==='/api/send-music')
 assert.equal(sent.type,'pc')
 assert.deepEqual(sent.input,{target})
 const first=sent.data.id
 assert.deepEqual((await pc('idle')).opens,[])
 assert.deepEqual(launches(),[])
 assert.equal((await status(first)).status,'pending')
 const manual=await phone('tap')
 assert.equal(manual.link,'vnd.youtube.music://music.youtube.com/')
 assert.equal(manual.web,'https://music.youtube.com/')
 assert.deepEqual(manual.opens,[manual.link])
 assert.equal((await status(first)).status,'launch_requested')
 assert.deepEqual((await pc('check')).opens,[])
 const refresh=requests.find(r=>r.path==='/api/where')
 assert.equal(refresh.type,'pc')
 assert.deepEqual(refresh.input,{id:first})
 assert.equal(refresh.data.status,'launch_requested')

 // The second command arrives after the phone opts in. No local tap follows.
 await phone('auto')
 await pc('idle')
 const reply=await tool('pulse_prepare',{kind:'music',value:''})
 const second=reply.match(/#task=([a-f0-9-]{36})/)[1]
 assert.notEqual(first,second)
 const automatic=await phone('automatic',2)
 assert.deepEqual(automatic.opens,[manual.link,manual.link])
 assert.deepEqual((await pc('idle')).opens,[])
 assert.deepEqual(launches(),[['iphone',200,first],['iphone',200,second]])
 const result=await status(second)
 assert.equal(result.target.id,target)
 assert.equal(result.status,'launch_requested')
 // Exercise the PC's typed field, microphone and a hands-free two-turn chat.
 // The interim transcript names the PC but cannot become an action.
 for(const [index,action] of ['type','dictate','talk'].entries()){
  assert.deepEqual((await pc(action)).opens,[])
  const next=await phone('automatic',index+3)
  assert.equal(next.opens.at(-1),manual.link)
 }
 assert.deepEqual((await pc('followup')).opens,[])
 const commands=requests.filter(r=>r.path==='/api/send-media')
 assert.deepEqual(commands.map(r=>r.input.target),['default','phone','iphone'])
 for(const r of commands){
  assert.equal(r.data.device.id,target)
  assert.equal((await status(r.data.id)).status,'launch_requested')
 }
 assert.deepEqual(launches().slice(2),commands.map(r=>['iphone',200,r.data.id]))
 assert.equal(requests.filter(r=>r.path==='/api/where').at(-1).input.id,commands.at(-1).data.id)

 // Preview opens directly at the intended local time. No receipt, no claim.
 const alarm=await tool('pulse_prepare',{kind:'alarm',value:'tomorrow 05:00',target})
 const id=alarm.match(/#task=([a-f0-9-]{36})/)[1]
 const date=new Date((await status(id)).created)
 date.setDate(date.getDate()+1)
 const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
 assert.equal((await phone('alarm',day)).opens.length,5)
 const preview=JSON.parse(await tool('pulse_status',{id}))
 assert.equal(preview.items[0].status,'pending')
 assert.equal(preview.items[0].evidence,undefined)
 assert.doesNotMatch(preview.answer,/установлен|scheduled|alarm set/i)
 assert.ok(!requests.some(r=>['/api/resolve','/api/ticket','/api/receipt'].includes(r.path)))
 assert.ok(requests.filter(r=>r.type==='pc'&&r.path==='/api/inbox').every(r=>!r.data.items.length))
})
