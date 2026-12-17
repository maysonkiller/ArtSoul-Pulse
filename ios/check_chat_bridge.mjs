// Run from the repository with Node 22+. Uses the actual injected source and
// public web adapter. No network, device access, login or account data.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {createPlanModel, planStatus} from '../www/plan.js'
import {networkTag} from '../www/network.js'

function page(){
  const swift=readFileSync(new URL('./Pulse/ChatBridge.swift',import.meta.url),'utf8')
  const source=swift.match(/static let script = """\n([\s\S]*?)\n    """/)?.[1]
  assert.ok(source)
  const window=new EventTarget(),posts=[]
  window.webkit={messageHandlers:{pulsePlan:{postMessage:body=>posts.push(structuredClone(body))}}}
  runInNewContext(source,{window})
  const bridge=window.PulseChatPlan
  const send=detail=>window.dispatchEvent(new CustomEvent('pulse-plan',{detail}))
  return {window,bridge,send,posts}
}

test('explicit account actions and the fixed network check have no automatic startup work',()=>{
  const {bridge,posts}=page()
  assert.equal(planStatus(bridge).signedIn,false)
  assert.deepEqual(posts,[])
  const id=crypto.randomUUID()
  bridge.signIn('ru')
  bridge.cancel()
  bridge.usage()
  bridge.checkNetwork(id)
  bridge.signOut()
  bridge.forget()
  assert.deepEqual(posts,[{action:'signIn',lang:'ru'},{action:'cancel'},{action:'usage'},
                         {action:'checkNetwork',id},{action:'signOut'},{action:'forget'}])
})

test('login snapshot is ready before observers and omits the prompt, IP and answer',async()=>{
  const {window,bridge,posts,send}=page()
  const sessionId=crypto.randomUUID(), profileId='3'.repeat(64)
  const ready={signedIn:true,registered:true,sessionId,profileId,account:'ChatGPT 1',state:'ready'}
  let observed
  window.addEventListener('pulse-plan',()=>{observed=planStatus(bridge)})
  send(ready)
  assert.equal(observed.profileId,profileId)
  const chat=createPlanModel(window)
  const result=chat.prompt('Explain rainbows')
  const {id,conversationId}=posts[0]
  assert.deepEqual(posts[0],{action:'send',text:'Explain rainbows',id,conversationId,sessionId,lang:'ru'})
  send({...ready,id,state:'sending',conversationId,conversationApproved:true})
  assert.equal(observed.conversationApproved,true)
  const answer='Show a map'
  send({...ready,id,conversationId,text:answer,ip:'192.0.2.1'})
  assert.equal(await result,answer)
  assert.deepEqual(Object.keys(observed).sort(),[...Object.keys(ready),'conversationId'].sort())
  chat.destroy()
  assert.deepEqual(posts.at(-1),{action:'endConversation',sessionId,conversationId})
})

test('logout cancels the outstanding turn and a new login cannot reuse its session',async()=>{
  const {window,bridge,posts,send}=page()
  const sessionId=crypto.randomUUID()
  send({signedIn:true,sessionId,state:'ready'})
  const chat=createPlanModel(window)
  const result=chat.prompt('Which colors?')
  const {id}=posts.at(-1)
  send({signedIn:false,state:'offline'})
  await assert.rejects(result,{name:'AbortError'})
  assert.deepEqual(posts.at(-1),{action:'cancelTurn',sessionId,id})
  assert.equal(planStatus(bridge).sessionId,null)
  send({signedIn:true,state:'ready',sessionId:crypto.randomUUID()})
  await assert.rejects(chat.prompt('stale'))
  assert.equal(posts.filter(p=>p.action==='send').length,1)
})

test('network checks send only the request ID and leave no address in status',async()=>{
  const {window,bridge,posts}=page()
  const options={host:window,fetcher:()=>assert.fail('native code must own the fixed request')}
  const send=detail=>window.dispatchEvent(new CustomEvent('pulse-network',{detail}))
  const salt=crypto.getRandomValues(new Uint8Array(24))
  const tag=networkTag(salt,options)
  const {id}=posts.at(-1)
  assert.deepEqual(posts,[{action:'checkNetwork',id}])
  send({id:crypto.randomUUID(),ip:''})
  send({id,ip:'8.8.8.8'})
  assert.match(await tag,/^[0-9a-f]{64}$/)
  assert.equal(bridge.status().includes('8.8.8.8'),false)
  const denied=networkTag(salt,options)
  send({id:posts.at(-1).id,ip:''})
  await assert.rejects(denied)
})

test('identity-only sessions are distinct from a grant to spend a plan',()=>{
  const {bridge,send,posts}=page()
  const state={signedIn:true,sessionId:crypto.randomUUID(),profileId:'a'.repeat(64),state:'ready'}
  send({...state,planEnabled:false})
  assert.equal(planStatus(bridge).signedIn,true)
  assert.equal(planStatus(bridge).planEnabled,false)
  assert.deepEqual(posts,[])
  send({...state,sessionId:crypto.randomUUID(),planEnabled:true})
  assert.equal(planStatus(bridge).planEnabled,true)
  assert.deepEqual(posts,[])
})

test('handoff waits for consumption, expires, clears on lock and never requests execution',()=>{
  const swift=readFileSync(new URL('./Pulse/LaunchDraft.swift',import.meta.url),'utf8')
  const source=swift.match(/static let script = """\n([\s\S]*?)\n    """/)?.[1]
  assert.ok(source)
  let now=Date.now(),signals=0
  class Clock extends Date {static now(){return now}}
  const window=new EventTarget()
  window.addEventListener('pulse-handoff',()=>signals++)
  runInNewContext(source,{window,Event,Date:Clock,setTimeout(){}})
  const offer=detail=>window.dispatchEvent(new CustomEvent('pulse-preview',{detail:{received:now,...detail}}))
  const {take}=window.PulseHandoff
  assert.equal(take(),'')
  offer({time:'05:00',day:'tomorrow',auto:true})
  assert.deepEqual(JSON.parse(take()),{time:'05:00',day:'tomorrow'})
  assert.equal(take(),'')
  offer({talk:true})
  window.dispatchEvent(new Event('gala-lock'))
  assert.equal(take(),'')
  offer({talk:true})
  now+=90000
  assert.equal(take(),'')
  offer({time:'05:00',day:'today'})
  offer({talk:true,start:true})
  assert.deepEqual(JSON.parse(take()),{talk:true})
  assert.equal(take(),'')
  assert.equal(signals,5)
})

test('verified alarm previews deliver only the review tuple, once and without a callback URL',()=>{
  const swift=readFileSync(new URL('./Pulse/LaunchDraft.swift',import.meta.url),'utf8')
  const source=swift.match(/static let script = """\n([\s\S]*?)\n    """/)?.[1]
  assert.ok(source)
  const window=new EventTarget()
  runInNewContext(source,{window,Event,Date,setTimeout(){}})
  const now=Date.now(),offer={host:'pulse.test-123.chatgpt.site',ticket:crypto.randomUUID(),at:Math.ceil(now/60000)*60000}
  window.dispatchEvent(new CustomEvent('pulse-preview',{detail:{received:now,...offer,auto:true,callback:'https://example.org/'}}))
  assert.deepEqual(JSON.parse(window.PulseHandoff.take()),offer)
  assert.equal(window.PulseHandoff.take(),'')
})
