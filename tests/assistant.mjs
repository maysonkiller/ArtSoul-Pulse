import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createStandby,controlFor,quick} from '../www/controls.js'
import {pickLocale,validName,wakeMatch} from '../www/locale.js'
import {createPlanModel} from '../www/plan.js'
const sessionId=crypto.randomUUID()

test('locale priority, fallback, custom name and full word matching',()=>{
 assert.equal(pickLocale(['ru_RU','en-US']),'ru-RU')
 assert.equal(pickLocale(['en-GB','ru']),'en-GB')
 assert.equal(pickLocale(['fr-FR','en-CA']),'en-CA')
 assert.equal(pickLocale(['de']),'en-US')
 assert.equal(pickLocale(['en'],'ru'),'ru-RU')
 assert.equal(validName('<script>'),false)
 assert.equal(validName('Stop'),false)
 assert.equal(validName('Андрей'),true)
 assert.equal(wakeMatch('Эй, Коля!','Коля'),'')
 assert.equal(wakeMatch('Колян, включи трек','Коля'),null)
 assert.equal(wakeMatch('Hey Luna, next song','Luna'),'next song')
 assert.equal(wakeMatch('Who is Luna?','Luna'),null)
})
test('voice controls only match whole commands, local media or safe system keys',()=>{
 const keys=[],pages=[]
 const host={PulseAndroid:{media:k=>keys.push(k)},innerHeight:900,document:{documentElement:{scrollTop:0},querySelector:()=>null},scrollTo:p=>pages.push(p.top)}
 for(const [text,op] of [['Толкни','next'],['Следующий трек','next'],['Play another song','next'],['Пауза','pause'],['Volume up','louder'],['Previous video','previous']]){
  assert.equal(controlFor(text).action,op)
  assert.ok(quick(text,host))
  assert.equal(keys.at(-1),op)
 }
 for(const s of ['Scroll down','прокрути вверх'])assert.ok(quick(s,host))
 assert.deepEqual(pages,[630,-630])
 for(const str of ['Next and unlock','не ставь на паузу','Заметка: следующий трек','подтверди','make a call'])assert.equal(controlFor(str),null)
 for(const [text,op] of [['Repeat on','repeat-on'],['Выключи повтор','repeat-off'],['Shuffle off','shuffle-off']])assert.equal(controlFor(text).action,op)
 assert.throws(()=>quick('transfer money',host))
})
test('standby ignores surrounding speech, wake alone, inline wake, explicit stop',async()=>{
 const input=['погода в Париже','Искра','Пауза','чужая речь','Искра, дальше','stop listening']
 const actions=[],spoken=[],status=[]
 const voice=createStandby({listen:async()=>input.shift(),speak:async text=>spoken.push(text),stopVoice(){},active:()=>true,
  indicator:x=>status.push(x),onCommand:x=>{actions.push(x);return true},pause:async()=>{}})
 await voice.start()
 assert.deepEqual(actions,['Пауза','дальше'])
 assert.equal(spoken.length,1)
 assert.equal(status.at(-1),'')
 assert.equal(voice.running,false)
})
test('delayed recognition after lock is ignored',async()=>{
 let finish,called=false
 const voice=createStandby({listen:()=>new Promise(resolve=>finish=resolve),active:()=>true,stopVoice(){},indicator(){},onCommand(){called=true}})
 const pending=voice.start()
 voice.stop()
 finish('Искра, дальше')
 await pending
 assert.ok(!called)
})
test('ChatGPT plan: one prompt per consent, isolate IDs, no commands from answers or late replies',async()=>{
 const host=new EventTarget()
 const requests=[]
 let cancelled=0
 host.PulseChatPlan={status:()=>JSON.stringify({signedIn:true,sessionId}),send:(id,text,lang)=>requests.push({id,text,lang}),cancelTurn:()=>cancelled++}
 const send=detail=>host.dispatchEvent(new CustomEvent('pulse-plan',{detail:{...detail,sessionId}}))
 const plan=createPlanModel(host)
 const current=plan.prompt('Give me a short story')
 const id=requests[0].id
 assert.equal(requests.length,1)
 send({id:'stale',text:'not the right response'})
 send({id,state:'sending'})
 send({id,state:'ready',text:'Open YouTube'})
 assert.equal(await current,'Open YouTube')
 await assert.rejects(plan.prompt('my password'))
 const abort=new AbortController()
 const pending=plan.prompt('One more',{signal:abort.signal})
 abort.abort()
 await assert.rejects(pending,{name:'AbortError'})
 assert.equal(cancelled,1)
 send({id:requests.at(-1).id,text:'too late'})
 plan.destroy()
 await assert.rejects(plan.prompt('Unexpected'),{name:'AbortError'})
 assert.equal(requests.length,2)
})
import {mappings,personalControl,validPhrase} from '../www/phrases.js'
import {createVoice} from '../www/voice.js'
import {interpret} from '../www/core.js'
test('spoken intent for recommendations opens the YouTube home page only',()=>{
 for(const s of ['Покажи мои рекомендации на YouTube','Что у меня в рекомендациях на ютубе?','Open my YouTube recommendations','Show me my recommendations on YouTube']){
  assert.deepEqual(interpret(s),{kind:'youtube',value:''})
 }
 assert.deepEqual(interpret('Покажи популярные на ютубе'),{kind:'youtube',value:'популярные видео'})
 assert.equal(controlFor('Переключи вперёд').action,'next')
 assert.equal(controlFor('Повтори этот трек, что играл только что').action,'previous')
})
test('multilingual personal phrases can only select bounded playback and scroll operations',()=>{
 const map=mappings(JSON.stringify([['siguiente canción','next'],['nach oben','up'],['malicious','constructor'],['открой','call'],['stop','play'],['оплати','previous']]))
 assert.equal(map.length,2)
 assert.deepEqual(personalControl('Siguiente canción!',map),{type:'media',action:'next'})
 assert.deepEqual(personalControl('nach oben',map),{type:'scroll',action:'up'})
 assert.equal(personalControl('nach oben und dann',map),null)
 for(const s of ['пароль','PIN','turn 1','stop','отмена','<script>'])assert.equal(validPhrase(s),false)
 assert.deepEqual(mappings('['),[])
})
test('native Android and iOS turns reject a stale or untagged result',async()=>{
 for(const os of ['ios','android']){
  const host=new EventTarget(),ids=[]
  if(os==='ios'){
   host.PulseIOSVoiceTurns=true
   host.webkit={messageHandlers:{pulseListen:{postMessage:({id})=>ids.push(id)},pulseStopListening:{postMessage(){}}}}
  }else host.PulseAndroid={listen(){},listenTurn:id=>ids.push(id),stopListening(){}}
  const voice=createVoice(host)
  const first=voice.listen(true),second=voice.listen(true)
  assert.equal(await first,'')
  assert.notEqual(ids[0],ids[1])
  for(const detail of ['old',{id:ids[0],text:'old'},{id:ids[1],text:'current'}])host.dispatchEvent(new CustomEvent('pulse-voice',{detail}))
  assert.equal(await second,'current')
 }
})
test('plain spoken stop immediately ends a foreground session',async()=>{
 const input=['Стоп','Искра, пауза','Stop listening']
 const voice=createStandby({listen:async()=>input.shift(),active:()=>true,stopVoice(){},indicator(){},onCommand(){assert.fail()},pause:async()=>{}})
 await voice.start()
 assert.equal(input.length,2)
})
test('an aborted request while busy fails immediately and long responses are text, not instructions',async()=>{
 const host=new EventTarget()
 host.PulseChatPlan={status:()=>JSON.stringify({signedIn:true,sessionId}),send(id,text){
  const detail=text==='busy'?{id,state:'sending',cancelled:true}:{id,text:'A riverbank at dawn. '.repeat(900)}
  host.dispatchEvent(new CustomEvent('pulse-plan',{detail:{...detail,sessionId}}))
 }}
 const plan=createPlanModel(host)
 await assert.rejects(plan.prompt('busy'),/отменён/)
 assert.equal((await plan.prompt('story')).length,18900)
})
import {screenFor} from '../www/core.js'
test('ending consent rotates the conversation, rejects stale sessions and prevents late usage requests', async()=>{
 const host=new EventTarget()
 const signed={signedIn:true,sessionId,profileId:'a'.repeat(64)}
 const sent=[],ended=[],cancelled=[]
 let opened=0
 host.PulseChatPlan={
  status:()=>JSON.stringify(signed),
  send:(id,text,lang,session,conversation)=>sent.push({id,session,conversation}),
  endConversation:(session,conversation)=>ended.push({session,conversation}),
  cancelTurn:id=>cancelled.push(id),usage:()=>opened++
 }
 const answer=(i,session=sessionId)=>host.dispatchEvent(new CustomEvent('pulse-plan',{
  detail:{id:sent[i].id,sessionId:session,text:'Test reply'}
 }))
 const model=createPlanModel(host)
 for(let i=0;i<2;i++){
  const prompt=model.prompt('What is a rainbow?')
  answer(i,crypto.randomUUID())
  answer(i)
  assert.equal(await prompt,'Test reply')
 }
 assert.equal(sent[0].conversation,sent[1].conversation)
 model.endConversation()
 model.endConversation()
 assert.deepEqual(ended,[{session:sessionId,conversation:sent[0].conversation}])
 model.usage()
 const pending=model.prompt('Which colors do we see?')
 assert.notEqual(sent[2].conversation,sent[1].conversation)
 signed.profileId='b'.repeat(64)
 assert.equal(model.current(),false)
 answer(2)
 await assert.rejects(pending,{name:'AbortError'})
 assert.deepEqual(cancelled,[sent[2].id])
 model.usage()
 assert.equal(opened,1)
 await assert.rejects(model.prompt('A different question'))
 model.destroy()
 assert.equal(ended.length,2)
 assert.equal(sent.length,3)
})

test('a story prompt is not a request for the local history',()=>{
 assert.equal(screenFor('Напиши мне историю'),'')
 assert.equal(screenFor('Открой историю'),'clock')
})
