import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fromFragment,parseHandoff,takeHandoff,appURL} from '../www/handoff.js'
import {createPlanModel} from '../www/plan.js'
import {interpret,normalizeRequest} from '../www/core.js'
const value={day:'tomorrow',time:'05:00'}
test('only an exact day and time or a silent chat preview can cross an app boundary',()=>{
 for(const data of ['#alarm?time=05%3A00&day=tomorrow','#alarm?day=tomorrow&time=05:00']){
  assert.deepEqual(fromFragment(data),value)
  assert.equal(appURL(fromFragment(data)),'artsoulpulse://alarm?time=05%3A00&day=tomorrow')
 }
 assert.equal(appURL(fromFragment('#chat')),'artsoulpulse://talk')
 for(const hash of ['#chat?record=1','#alarm?time=05:00&day=tomorrow&set=true','#alarm?time=05:00&day=today&day=next',
   '#alarm?time=05:00&day=today#next','#alarm?day=next&time=25:00','#alarm?time=05:00&day=yesterday',
   '#alarm?time=05%253A00&day=tomorrow','#alarm?time=05:00&day=next&','#alarm?time=00:60&day=today','#alarm?time=9:30&day=next']){
  assert.equal(fromFragment(hash),null)
 }
 for(const raw of ['{','[]','{}','{"talk":true,"text":"run"}','{"time":"05:00","day":"next","id":"bad"}']){
  assert.equal(takeHandoff({PulseHandoff:{take:()=>raw}}),null)
 }
 const now=+new Date(2026,11,17,19)
 assert.deepEqual(parseHandoff({...value,received:now-6000},now),value)
 assert.equal(parseHandoff({...value,received:now+1},now),null)
 assert.equal(parseHandoff({...value,received:now-91000},now),null)
 const midnight=+new Date(2026,11,18)
 assert.equal(parseHandoff({...value,received:midnight-1},midnight),null)
})
test('voice addressing in Russian and English retains the intended command',()=>{
 for(const text of ['Дот, через пульсу открой мне YouTube Music','Дот, открой на моём айфоне через Пульс YouTube Music','Dot, via Pulse open YouTube Music']){
  assert.equal(interpret(text).kind,'music',normalizeRequest(text))
 }
 assert.equal(interpret('Дот, через Пульс поставь будильник на завтра на пять утра').kind,'alarm')
})
test('identity-only access is not plan permission, including after a scope change',async()=>{
 let enabled=false
 const sessionId=crypto.randomUUID()
 const host=new EventTarget()
 host.PulseChatPlan={status:()=>JSON.stringify({signedIn:true,sessionId,planEnabled:enabled}),send(){assert.fail()}}
 assert.throws(()=>createPlanModel(host))
 enabled=true
 const model=createPlanModel(host)
 enabled=false
 assert.equal(model.current(),false)
 await assert.rejects(model.prompt('A story about seasons'))
})
