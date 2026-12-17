// From an MCP call to the actual browser app and back to the same MCP task.
// Only the Sites ingress, storage environment and native iPhone are simulated.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {IDBFactory} from 'fake-indexeddb'
import {JSDOM, VirtualConsole} from 'jsdom'
import worker from '../dist/server/index.js'
import {makeDB} from './db.mjs'

const origin='https://pulse.example'
const text='Synthetic offline packing list'
const hex=bytes=>Buffer.from(bytes).toString('hex')

// CryptoKit's .x963Representation and .rawRepresentation are both raw in WebCrypto.
async function phoneReply(ticket,at){
 const {subtle}=crypto
 const pair=await subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
 const key=await subtle.exportKey('raw',pair.publicKey)
 const code=hex(await subtle.digest('SHA-256',key)).slice(0,8)
 const fields=[ticket,at,-new Date(at).getTimezoneOffset(),Date.now(),hex(key)]
 const input=['v1',new URL(origin).hostname,...fields].join('|')
 const signature=await subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(input))
 return {proof:[...fields,hex(signature)].join('.'),code}
}

test('only a persisted local note and a signed, paired alarm reach their corresponding MCP results',async t=>{
 const env={DB:makeDB(),TRUSTED_INGRESS:true}
 const errors=[],posts=[],tickets=[],receipts=[],original=new Map()
 let w,seq=0,noteReports=0
 function bind(key,value){
  original.set(key,Object.getOwnPropertyDescriptor(globalThis,key))
  Object.defineProperty(globalThis,key,{value,configurable:true})
 }
 t.after(()=>{
  w?.close()
  env.DB.close()
  for(const [key,descriptor] of original){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor)
   else delete globalThis[key]
  }
 })
 for(const key of ['setTimeout','setInterval']){
  const schedule=globalThis[key]
  t.mock.method(globalThis,key,(...args)=>{
   const timer=schedule(...args)
   // Background UI timers must not keep Node open after the test. The MCP
   // one-second wait below is part of the foreground call.
   return key==='setTimeout'&&args[1]===1000?timer:timer.unref()
  })
 }
 t.mock.timers.enable({apis:['Date'],now:+new Date(2026,11,17,21,30)})
 async function request(input,options={}){
  const url=new URL(input,origin)
  assert.equal(url.origin,origin)
  assert.equal(url.hash,'')
  const headers=new Headers(options.headers)
  headers.set('origin',origin)
  headers.set('oai-authenticated-user-id','synthetic-loop-owner')
  return worker.fetch(new Request(url,{...options,headers}),env)
 }
 async function tool(name,args){
  const body=JSON.stringify({jsonrpc:'2.0',id:++seq,method:'tools/call',params:{name,arguments:args}})
  const res=await request('/mcp',{method:'POST',headers:{'content-type':'application/json'},body})
  assert.equal(res.status,200)
  const {result}=await res.json()
  assert.ok(result&&!result.isError,name)
  return result.content[0].text
 }
 async function prepare(kind,value){
  const reply=await tool('pulse_prepare',{kind,value})
  const link=reply.match(/https:\/\/[^\s]+\/\?open=inbox#task=([a-f0-9-]{36})/)
  assert.ok(link,'The task should have a review link')
  assert.equal(new URL(link[0]).origin,origin)
  return {url:link[0],id:link[1]}
 }
 async function status({id},expected,waitSeconds=0){
  const result=await tool('pulse_status',waitSeconds?{id,waitSeconds}:{id})
  assert.ok(!result.includes(text))
  const {items,answer}=JSON.parse(result)
  assert.ok(answer?.length)
  assert.deepEqual(items.map(item=>[item.id,item.status]),[[id,expected]])
  return result
 }
 const note=await prepare('note',text)
 const log=new VirtualConsole()
 log.on('jsdomError',err=>{
  // JSDOM cannot open the native application.
  if(err.type==='not implemented'&&err.message.includes('navigation')&&tickets.length)return
  errors.push(err.message)
 })
 const html=await (await request('/')).text()
 w=new JSDOM(html,{url:note.url,pretendToBeVisual:true,virtualConsole:log}).window
 for(const key of ['window','document','history','location','navigator','localStorage','sessionStorage'])bind(key,w[key])
 Object.defineProperty(w.navigator,'userAgent',{value:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'})
 bind('indexedDB',new IDBFactory())
 bind('confirm',w.confirm=()=>true)
 bind('fetch',w.fetch=async (input,options={})=>{
  const url=new URL(input,origin)
  if(options.body)posts.push(options.body)
  if(url.pathname==='/api/note-saved'){
   assert.deepEqual(JSON.parse(options.body),{id:note.id})
   if(++noteReports===1)throw Error('Simulated offline')
  }
  const response=await request(input,options)
  if(url.pathname==='/api/receipt')receipts.push(response.status)
  if(url.pathname==='/api/ticket'&&response.ok){
   tickets.push({request:JSON.parse(options.body),response:await response.clone().json()})
  }
  return response
 })
 w.scrollTo=()=>{}
 const $=sel=>w.document.querySelector(sel)
 async function until(description,check=()=>$(description)){
  for(let n=0;n<250;n++){
   const result=check()
   if(result)return result
   await wait(20)
  }
  assert.fail('Timed out waiting for '+description+' on '+$('main').textContent.slice(0,170)+' '+$('#toast').textContent)
 }
 async function tap(sel){
  const node=await until(sel,()=>{
   const el=$(sel)
   return el&&!el.disabled&&!el.closest('[hidden]')&&el
  })
  node.click()
 }
 async function unlock(){
  const form=await until('#gate')
  $('#phrase').value='Synthetic local loop test'
  $('#pin').value='357924'
  if($('#again'))$('#again').value=$('#pin').value
  form.requestSubmit()
 }
 function visit(url){
  w.history.replaceState(null,'',url)
  w.dispatchEvent(new w.HashChangeEvent('hashchange'))
 }

 await import('../www/app.js')
 await until('first login',()=>$('#protect')||$('#gate'))
 if($('#protect'))await tap('#protect')
 await unlock()
 await until('#receive')
 assert.ok($('main').textContent.includes(text))
 await status(note,'pending')
 await tap('#receive')
 await until('retry after an offline report',()=>noteReports===1&&$('#receive:enabled'))
 assert.equal($('#result-ready'),null)
 await status(note,'received')
 await tap('#receive')
 await until('#result-ready')
 assert.equal(noteReports,2)
 await status(note,'saved_local')
 assert.ok(posts.every(body=>!body.includes(text)))
 // Discard the open vault and inspect a newly decrypted copy through History.
 w.dispatchEvent(new w.Event('gala-lock'))
 await unlock()
 await tap('#tab-clock')
 await tap('#task0')
 assert.equal($('.task').textContent,text)
 assert.equal($('#task1'),null)

 const alarm=await prepare('alarm','tomorrow 05:00')
 visit(alarm.url)
 await tap('#receive')
 assert.equal((await until('#alarm-time')).value,'05:00')
 assert.equal($('#sleep-time').textContent,'07:30:00')
 await status(alarm,'received')
 await tap('#alarm-linked')
 const ticket=await until('alarm ticket',()=>tickets[0])
 const at=+new Date(2026,11,18,5)
 assert.deepEqual(ticket.request,{id:alarm.id,at})
 assert.equal(ticket.response.at,at)
 await status(alarm,'received')
 // A reopened review link recovers the outstanding ticket without issuing a
 // second command. The device callback must also survive the local app lock.
 await tap('#tab-home')
 visit(alarm.url)
 assert.equal((await until('#alarm-time')).value,'05:00')
 await tap('#alarm-linked')
 const retry=await until('retry ticket',()=>tickets[1])
 assert.equal(retry.response.ticket,ticket.response.ticket)
 const {proof,code}=await phoneReply(ticket.response.ticket,at)
 w.dispatchEvent(new w.Event('gala-lock'))
 visit('/#pulse-receipt='+proof)
 assert.equal(receipts.length,0)
 await unlock()
 const field=await until('#pair-code')
 assert.equal(w.location.hash,'')
 assert.equal(field.value,'')
 await status(alarm,'received')
 // A mistyped first-pair code cannot complete the task. While a call to
 // pulse_status is still waiting, completing the pairing can satisfy it.
 field.value=(code[0]==='f'?'0':'f')+code.slice(1)
 field.dispatchEvent(new w.Event('input',{bubbles:true}))
 await tap('#pair-confirm')
 await until('pairing code mismatch',()=>receipts.at(-1)===403)
 assert.equal($('#result-ready'),null)
 await status(alarm,'received')
 field.value=code
 field.dispatchEvent(new w.Event('input',{bubbles:true}))
 const conversation=status(alarm,'scheduled',1)
 await wait(0)
 await tap('#pair-confirm')
 const [result]=await Promise.all([conversation,until('#result-ready')])
 const {items:[saved],answer}=JSON.parse(result)
 assert.equal(saved.evidence,'paired_device_signature')
 assert.equal(saved.at,at)
 assert.equal(saved.local,'2026-12-18 05:00')
 assert.equal(saved.minutesUntil,450)
 assert.ok(answer.includes(saved.local))
 assert.ok(!result.includes(ticket.response.ticket)&&!result.includes(proof))
 assert.deepEqual(receipts,[200,403,200])
 // Returning to the original link after confirmation restores the observed
 // result, never a new editable alarm or a second call to the phone.
 await tap('#tab-home')
 visit(alarm.url)
 await until('#result-ready')
 assert.ok($('#result-ready').textContent.includes('05:00'))
 assert.equal($('#alarm-linked'),null)
 assert.equal(tickets.length,2)
 await status(note,'saved_local')
 assert.deepEqual(errors,[])
})
