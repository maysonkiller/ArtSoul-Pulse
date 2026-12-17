import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {IDBFactory} from 'fake-indexeddb'
import {JSDOM, VirtualConsole} from 'jsdom'

test('a handoff waits for the personal gate and only a matching native receipt confirms it',async t=>{
 const errors=[],posted=[],requests=[],audio=[]
 const log=new VirtualConsole()
 log.on('jsdomError',error=>errors.push(error.type))
 const {window:w}=new JSDOM(readFileSync(new URL('../www/index.html',import.meta.url),'utf8'),{
   url:'https://pulse.example/',pretendToBeVisual:true,virtualConsole:log
 })
 t.after(()=>w.close())
 for(const key of ['window','document','history','location','navigator','localStorage','sessionStorage']){
  Object.defineProperty(globalThis,key,{value:w[key],configurable:true})
 }
 globalThis.indexedDB=new IDBFactory()
 globalThis.fetch=w.fetch=()=>{throw Error('Network was not requested')}
 globalThis.confirm=w.confirm=()=>true
 w.scrollTo=()=>{}
 for(const key of ['setTimeout','setInterval']){
  const schedule=globalThis[key]
  t.mock.method(globalThis,key,(...args)=>schedule(...args).unref())
 }
 const now=new Date(2026,11,17,21,30)
 t.mock.timers.enable({apis:['Date'],now:+now})
 const expected=+new Date(2026,11,18,5)
 const emit=(event, detail)=>w.dispatchEvent(new w.CustomEvent(event,{detail}))
 let draft={day:'tomorrow',time:'05:00'}
 let consumed=0
 w.PulseHandoff={take(){
   const value=draft
   draft=null
   if(value)consumed++
   return value?JSON.stringify(value):''
 }}
 w.webkit={messageHandlers:{
  pickPhone:{postMessage(){assert.fail()}},
  pulseSetAlarm:{postMessage:msg=>posted.push(msg)},
  pulseAlarmStatus:{postMessage:msg=>requests.push(msg)},
  pulseListen:{postMessage:msg=>audio.push(msg)}
 }}
 w.PulseIOSAlarmKit=true
 const info={state:'ready',registered:true,signedIn:true,planEnabled:false,sessionId:crypto.randomUUID(),profileId:'a'.repeat(64)}
 w.PulseChatPlan={status:()=>JSON.stringify(info),send(){assert.fail()}}
 const $=sel=>w.document.querySelector(sel)
 async function until(sel){
  for(let i=0;i<190;i++){if($(sel))return $(sel);await wait(22)}
  assert.fail('Timed out waiting for '+sel)
 }
 await import('../www/app.js')
 await until('#gate')
 emit('pulse-handoff')
 assert.equal(consumed,0)
 $('#phrase').value='Synthetic local test passphrase'
 $('#pin').value=$('#again').value='513984'
 $('#gate').requestSubmit()
 await until('#alarm-time')
 assert.equal(consumed,1)
 assert.equal($('#alarm-time').value,'05:00')
 assert.equal($('#sleep-time').textContent,'07:30:00')
 assert.equal($('#wake-receipt').hidden,true)
 emit('pulse-handoff')
 assert.equal(posted.length,0)
 $('#alarm-set').click()
 assert.equal(posted.length,1)
 assert.equal(posted[0].at,expected)
 emit('pulse-alarm',{...posted[0],id:crypto.randomUUID(),status:'scheduled'})
 assert.equal($('#wake-receipt').hidden,true)
 emit('pulse-alarm',{...posted[0],status:'scheduled'})
 assert.equal($('#wake-receipt').hidden,false)
 $('#alarm-back').click()
 await until('#scheduled')
 assert.ok(requests.length)
 emit('pulse-alarm-status',{...requests.at(-1),status:'ok',alarms:[expected]})
 assert.equal($('#scheduled').hidden,false)
 assert.match($('#scheduled').textContent,/05:00/)
 $('#tab-inbox').click()
 assert.equal($('#planUse').hidden,true)
 assert.equal($('#planIn').hidden,false)
 draft={talk:true}
 emit('pulse-handoff')
 await until('#iskraText')
 assert.equal(consumed,2)
 assert.equal(audio.length,0)
 assert.equal(posted.length,1)
 // A signed receipt can be requested for an already existing alarm. Never
 // schedule automatically or let the preview mix a different date and ticket.
 const ticket=crypto.randomUUID()
 draft={host:'private-demo.test-01.'+['chatgpt','site'].join('.'),ticket,at:expected}
 emit('pulse-handoff')
 await until('#alarm-time')
 assert.equal($('#alarm-time').disabled,true)
 assert.equal(posted.length,1)
 emit('pulse-alarm-status',{...requests.at(-1),status:'ok',alarms:[expected]})
 assert.equal($('#alarm-set').disabled,false)
 $('#alarm-set').click()
 assert.equal(posted.length,2)
 assert.equal(posted[1].at,expected)
 assert.equal(posted[1].ticket,ticket)
 emit('pulse-alarm',{...posted[1],status:'cancelled'})
 assert.equal($('#alarm-time').disabled,true)
 assert.deepEqual(errors,[])
 emit('gala-lock')
})
