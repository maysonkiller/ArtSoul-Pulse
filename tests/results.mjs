import assert from 'node:assert/strict'
import test from 'node:test'
import {linkAction,alarmValue,receiptFragment,ticketURL} from '../www/results.js'
import {takeHandoff} from '../www/handoff.js'
import worker from '../dist/server/index.js'
import {makeDB} from './db.mjs'
const host='private-demo.test-01.'+['chatgpt','site'].join('.')
const ticket=crypto.randomUUID()
const at=Math.ceil(Date.now()/60000)*60000+420*60000
test('only an exact native return ticket opens a dated preview on iOS',()=>{
 const ios={PulseIOSAlarmKit:true,PulseHandoff:{take:()=>JSON.stringify({host,ticket,at})}}
 assert.deepEqual(takeHandoff(ios),{host,ticket,at})
 assert.equal(takeHandoff({...ios,PulseIOSAlarmKit:false}),null)
 const link=ticketURL({host,ticket,at})
 assert.equal(link,'artsoulpulse://verify?host='+host+'&ticket='+ticket+'&at='+at)
 assert.ok(alarmValue(at).endsWith(new Date(at).toTimeString().slice(0,5)))
 for(const extra of [{at:at+1},{at:1},{host:host+'.example'},{host:'user@'+host},{host:'-'+host},{ticket:ticket+'&extra'},{host:host+'/'}]){
  assert.equal(ticketURL({host,ticket,at,...extra}),'')
 }
 assert.equal(receiptFragment('#chat'),null)
 assert.equal(receiptFragment('#pulse-receipt='+ticket),'')
})
test('repeat tap reuses the ticket within the same gesture, a moved or closed draft never opens a stale response',async t=>{
 globalThis.location={hostname:host}
 t.after(()=>delete globalThis.location)
 let count=0
 const opened=[]
 const linked=linkAction({api:async(_,q)=>{count++;return {ticket,at:q.at,expires:Date.now()+5000}},id:crypto.randomUUID(),active:()=>true,open:url=>opened.push(url)})
 await linked(at,()=>{})
 assert.equal(opened.length,1)
 const second=linked(at,()=>{})
 assert.equal(opened.length,2)
 await second
 assert.equal(count,1)
 await linked(at+60000,()=>{},()=>false)
 assert.equal(opened.length,2)
})
test('status is scoped to the task, notes cannot verify alarms and unrelated results are never substituted',async t=>{
 const db=makeDB()
 t.after(()=>db.close())
 async function submit(path,body,owner='first'){
  const r=await worker.fetch(new Request('https://pulse.example'+path,{method:'POST',
    headers:{'oai-authenticated-user-id':owner,'Content-Type':'application/json','x-pulse':'1'},body:JSON.stringify(body)}),{DB:db,TRUSTED_INGRESS:true})
  return [r.status,await r.json()]
 }
 async function status(args,owner){
  const [,r]=await submit('/mcp',{id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'pulse_status',arguments:args}},owner)
  return r.result.isError?null:JSON.parse(r.result.content[0].text)
 }
 const now=Date.now()
 const ids=[]
 for(let i=0;i<14;i++){
  const id=crypto.randomUUID()
  ids.push(id)
  await db.prepare("INSERT INTO pulse_tasks(id,owner,kind,payload,created,expires,status) VALUES (?,?,?,'',?,?,'received')").bind(id,'first',i===0?'note':'alarm',now-14+i,now+600000).run()
 }
 assert.equal((await status({})).items.length,10)
 const id=ids[0]
 for(const args of [{waitSeconds:2},{id,waitSeconds:-1},{id,waitSeconds:13},{id,waitSeconds:1.9},{id,other:1},{id:'invalid'}])assert.equal(await status(args),null)
 assert.equal((await submit('/api/note-saved',{id},'other'))[0],409)
 assert.equal((await submit('/api/note-saved',{id:ids[1]}))[0],409)
 assert.equal((await submit('/api/note-saved',{id}))[0],200)
 assert.equal((await status({id})).items[0].status,'saved_local')
 assert.deepEqual((await status({id},'other')).items,[])
 assert.equal((await status({id:ids[1]})).items[0].status,'received')
})
