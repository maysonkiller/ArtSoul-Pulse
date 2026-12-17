// Exercise the complete MCP / device API boundary in memory. All identities,
// keys, signed data and clocks are local fixtures. Never open external URLs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import worker from '../dist/server/index.js'
import { makeDB } from './db.mjs'

const origin='https://pulse.example'
const owner='room-one', neighbour='room-two'
const music={kind:'music',value:''}
const secret=()=>randomBytes(32).toString('hex')

function setup(t){
 const DB=makeDB()
 t.after(()=>DB.close())
 let now=Date.UTC(2026,11,17,20,30)
 t.mock.method(Date,'now',()=>now)
 const secrets=new Set()
 async function request(path,data,{user=owner,key}={}){
  const headers=new Headers({origin,'Content-Type':'application/json','X-Pulse':'1'})
  if(user)headers.set('oai-authenticated-user-id',user)
  if(key)headers.set('X-Pulse-Device',key)
  const response=await worker.fetch(new Request(origin+path,{
   method:data===undefined?'GET':'POST',headers,body:JSON.stringify(data)
  }),{DB,TRUSTED_INGRESS:true})
  assert.match(response.headers.get('cache-control'), /no-store/)
  const text=await response.text()
  for(const key of secrets)assert.ok(!text.includes(key),'installation secret returned to a caller')
  return {status:response.status,body:JSON.parse(text)}
 }
 // ChatGPT has account context but no browser installation secret.
 async function call(name,args,user=owner){
  const {status,body}=await request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',
   params:{name,arguments:args}},{user})
  assert.equal(status,200)
  assert.ok(body.result?.content?.length)
  return body.result
 }
 async function data(name,args,user){
  const result=await call(name,args,user)
  assert.ok(!result.isError)
  return JSON.parse(result.content[0].text)
 }
 const api=(device,path,body)=>request('/api/'+path,body,device)
 async function ok(device,path,body){
  const r=await api(device,path,body)
  assert.equal(r.status,200,path)
  return r.body
 }
 async function denied(device,path,body){
  const r=await api(device,path,body)
  assert.ok([400,401,403,404,409].includes(r.status),path+' returned '+r.status)
  assert.ok(!r.body.ok&&!r.body.ticket&&!r.body.pair)
 }
 async function link(type,name,user=owner){
  const identity={key:secret(),user}
  secrets.add(identity.key)
  const result=await ok(identity,'link',{type,name})
  const entry=result.devices.find(d=>d.id===result.current)
  assert.equal(entry?.type,type)
  assert.equal(entry?.name,name)
  return {...identity,id:entry.id}
 }
 const status=async(id,user=owner)=>(await data('pulse_status',{id},user)).items[0]?.status
 const inbox=async device=>(await ok(device,'inbox')).items
 const count=()=>DB.prepare('SELECT count(*) AS n FROM pulse_tasks').first('n')
 async function prepare(args,user=owner){
  const before=await count()
  const result=await call('pulse_prepare',args,user)
  assert.ok(!result.isError)
  assert.equal(await count(),before+1)
  const row=await DB.prepare('SELECT id,device_id FROM pulse_tasks ORDER BY rowid DESC LIMIT 1').first()
  assert.ok(row.device_id,'addressed tasks must have an installation')
  assert.ok(result.content[0].text.includes(row.id))
  assert.ok(!result.content[0].text.includes('music.youtube.com'))
  return row.id
 }
 return {DB,call,data,api,ok,denied,link,status,inbox,count,prepare,advance:ms=>{now+=ms}}
}

test('ChatGPT on a computer routes YouTube Music to the selected phone, even after it goes idle',async t=>{
 const {call,link,data,api,ok,denied,prepare,count,inbox,status,advance}=setup(t)
 const pc=await link('pc','Laptop')
 await call('pulse_prepare',{...music,target:'iphone'})
 await call('pulse_prepare',music)
 await call('pulse_prepare',{kind:'note',value:'demo'})
 assert.equal(await count(),0)
 const phone=await link('iphone','Pocket')
 const {devices}=await data('pulse_devices',{})
 assert.equal(devices.length,2)
 assert.deepEqual(devices,(await ok(pc,'devices',{})).devices)
 assert.deepEqual(devices.filter(d=>d.isDefault).map(d=>d.id),[phone.id])
 assert.ok(devices.every(d=>Number.isSafeInteger(d.lastSeen)))
 advance(5*60_000)
 await inbox(pc)
 const first=await prepare(music)
 assert.deepEqual(await inbox(pc),[])
 assert.deepEqual(await inbox({}),[])
 assert.deepEqual((await inbox(phone)).map(task=>[task.id,task.kind,task.value]),[[first,'music','']])
 await ok(pc,'default-device',{id:pc.id})
 await call('pulse_prepare',{...music,target:'iphone'}) // duplicate on the same device
 assert.equal(await count(),1)
 const second=await prepare({...music,target:pc.id})
 assert.deepEqual((await inbox(pc)).map(x=>x.id),[second])
 assert.deepEqual((await inbox(phone)).map(x=>x.id),[first])
 await denied(pc,'launch',{id:first})
 await denied(pc,'resolve',{id:first,status:'dismissed'})
 await denied(phone,'resolve',{id:first,status:'launch_requested'})
 assert.equal(await status(first),'pending')
 const launch=async()=> (await api(phone,'launch',{id:first})).status
 const result=await Promise.all([launch(),launch()])
 assert.deepEqual(result.sort(),[200,409])
 assert.equal(await status(first),'launch_requested')
 assert.equal(await status(second),'pending')
 const explicit=await prepare({...music,target:'phone',value:'piano'})
 assert.deepEqual((await inbox(phone)).map(x=>x.id),[explicit])
 const changed=await prepare({kind:'youtube',value:'demo'})
 assert.ok((await inbox(pc)).some(x=>x.id===changed))
 await ok(pc,'resolve',{id:changed,status:'dismissed'})
 assert.equal(await status(changed),'dismissed')
})

test('a manual PC delivery reaches only the specified receiver and shares task state with ChatGPT',async t=>{
 const {link,call,ok,denied,count,inbox,data,advance}=setup(t)
 const pc=await link('pc','Laptop')
 const primary=await link('iphone','Main')
 const phone=await link('android','Second')
 const other=await link('browser','Other browser',neighbour)
 const target=phone.id
 advance(90_000)
 for(const client of [{},{key:target},{key:secret()},{key:phone.key,user:neighbour},{key:phone.key,user:null}])
  await denied(client,'receiver',{})
 await denied(pc,'receiver',{target})
 assert.deepEqual(await ok(phone,'receiver',{}),{current:target,now:Date.now()})
 const devices=(await data('pulse_devices',{})).devices
 assert.equal(devices.find(d=>d.id===target).lastSeen,Date.now())
 assert.equal(devices.find(d=>d.isDefault).id,primary.id)
 for(const body of [{},{target:'phone'},{target:other.id},{target,kind:'call'},{target,url:'https://example.org/'}])
  await denied(pc,'send-music',body)
 await denied(other,'send-music',{target})
 await denied({user:null},'send-music',{target})
 assert.equal(await count(),0)
 const {id,device}=await ok(pc,'send-music',{target})
 assert.equal(device.id,target)
 await denied(pc,'send-music',{target})
 await call('pulse_prepare',{...music,target})
 assert.equal(await count(),1)
 for(const client of [primary,pc,other,{}])assert.deepEqual(await inbox(client),[])
 const delivery=await ok(phone,'inbox')
 assert.equal(delivery.current,target)
 assert.deepEqual(delivery.items.map(x=>[x.id,x.deviceId,x.kind,x.value]),[[id,target,'music','']])
 await ok(phone,'launch',{id})
 const result=await data('pulse_status',{id})
 assert.equal(result.items[0].target.id,target)
 assert.equal(result.items[0].status,'launch_requested')
 await ok(pc,'unlink',{id:target})
 await denied(phone,'receiver',{})
 await denied(pc,'send-music',{target})
 assert.equal(await count(),1)
})

test('missing, ambiguous and unknown target requests never reach a computer or shared inbox',async t=>{
 const {call,link,ok,prepare,count,inbox}=setup(t)
 for(const kind of ['music','youtube','apple'])await call('pulse_prepare',{kind,value:''})
 await call('pulse_prepare',{kind:'note',value:'demo',target:'phone'})
 assert.equal(await count(),0)
 const phones=[await link('iphone','Blue'),await link('iphone','Green')]
 const pc=await link('pc','Laptop')
 await ok(pc,'default-device',{id:pc.id})
 for(const target of ['phone','iphone','android','tablet','browser',crypto.randomUUID(),'all',null,'',[]]){
  await call('pulse_prepare',{...music,target})
  assert.equal(await count(),0,'no fallback for '+String(target))
 }
 const id=await prepare({...music,target:phones[1].id})
 assert.deepEqual(await inbox(phones[0]),[])
 assert.deepEqual(await inbox(pc),[])
 assert.deepEqual((await inbox(phones[1])).map(x=>x.id),[id])
})

test('public device IDs, forged credentials and a different signed-in owner cannot consume or retarget a note',async t=>{
 const {link,call,data,ok,denied,prepare,count,inbox,status}=setup(t)
 const phone=await link('android','Mobile')
 const other=await link('browser','Other browser',neighbour)
 const pc=await link('pc','Work')
 assert.deepEqual((await data('pulse_devices',{},neighbour)).devices.map(d=>d.id),[other.id])
 assert.ok((await call('pulse_devices',{},null)).isError)
 for(const path of ['unlink','default-device'])await denied(other,path,{id:phone.id})
 const note={kind:'note',value:'synthetic content'}
 await call('pulse_prepare',{...note,target:phone.id},neighbour)
 await call('pulse_prepare',{...note,target:other.id})
 await call('pulse_prepare',{...note,target:phone.id,owner:neighbour})
 assert.equal(await count(),0)
 const id=await prepare({...note,target:'android'})
 await denied({key:phone.key,user:null},'inbox')
 await denied({key:phone.key,user:null},'resolve',{id,status:'received'})
 const wrong=[pc,other,{},{key:phone.id},{key:secret()},{key:phone.key,user:neighbour}]
 for(const client of wrong){
  assert.deepEqual(await inbox(client),[])
  await denied(client,'resolve',{id,status:'received'})
 }
 assert.equal(await status(id,neighbour),undefined)
 assert.equal(await status(id),'pending')
 assert.ok(!JSON.stringify(await data('pulse_status',{id})).includes(note.value))
 await denied(phone,'launch',{id})
 await ok(phone,'resolve',{id,status:'received'})
 for(const client of wrong)await denied(client,'note-saved',{id})
 assert.equal(await status(id),'received')
 await ok(phone,'note-saved',{id})
 assert.equal(await status(id),'saved_local')
})

test('only allowlisted media can request a launch and expired tasks cannot launch',async t=>{
 const {link,prepare,ok,denied,inbox,status,advance}=setup(t)
 const device=await link('tablet','Tablet')
 for(const [kind,value] of [['call','+12025550123'],['contact','Test'],['web','https://example.org/'],['alarm','08:00']]){
  const id=await prepare({kind,value,target:'tablet'})
  await denied(device,'launch',{id})
  assert.equal(await status(id),'pending')
 }
 for(const kind of ['youtube','apple']){
  const id=await prepare({kind,value:'lunar',target:device.id})
  await denied(device,'launch',{id,url:'https://example.org/'})
  await ok(device,'launch',{id})
  assert.equal(await status(id),'launch_requested')
 }
 const id=await prepare({...music,target:device.id})
 advance(30*60_000)
 assert.deepEqual(await inbox(device),[])
 await denied(device,'launch',{id})
})

test('addressed alarm ticket and signed receipt require the original installation',async t=>{
 const {link,prepare,ok,denied,data,status}=setup(t)
 const phone=await link('iphone','Phone')
 const pc=await link('pc','Desktop')
 const id=await prepare({kind:'alarm',value:'tomorrow 05:00',target:'iphone'})
 const at=Date.now()+510*60_000
 await ok(phone,'resolve',{id,status:'received'})
 await denied(pc,'ticket',{id,at})
 const {ticket}=await ok(phone,'ticket',{id,at})
 await denied(pc,'continue-alarm',{id})
 assert.equal((await ok(phone,'continue-alarm',{id})).at,at)
 const {site}=await data('pulse_status',{id})
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])
 const pub=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey))
 const code=Buffer.from(await crypto.subtle.digest('SHA-256',pub)).toString('hex').slice(0,8)
 const fields=[ticket,at,0,Date.now(),pub.toString('hex')]
 const bytes=Buffer.from(['v1',new URL(site).hostname,...fields].join('|'))
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,bytes)
 const proof=[...fields,Buffer.from(sig).toString('hex')].join('.')
 await denied(pc,'receipt',{proof,code})
 assert.equal(await status(id),'received')
 await ok(phone,'receipt',{proof,code})
 assert.equal(await status(id),'scheduled')
 await denied(pc,'continue-alarm',{id})
})

test('revocation cancels delivery and existing tickets, re-linking never revives old tasks',async t=>{
 const {DB,link,call,prepare,ok,denied,count,inbox,status}=setup(t)
 const phone=await link('iphone','Phone')
 const pc=await link('pc','Laptop')
 const media=await prepare({...music,value:'jazz'})
 const alarm=await prepare({kind:'alarm',value:'06:00'})
 await ok(phone,'resolve',{id:alarm,status:'received'})
 const at=Date.now()+60*60_000
 await ok(phone,'ticket',{id:alarm,at})
 await ok(pc,'unlink',{id:phone.id})
 for(const id of [media,alarm]){
  assert.equal(await status(id),'dismissed')
  assert.equal(await DB.prepare('SELECT payload FROM pulse_tasks WHERE id=?').bind(id).first('payload'),'')
 }
 assert.equal(await DB.prepare('SELECT count(*) AS n FROM pulse_alarm_receipts WHERE task_id=?').bind(alarm).first('n'),0)
 await denied(phone,'ticket',{id:alarm,at})
 await denied(phone,'launch',{id:media})
 await call('pulse_prepare',{...music,target:phone.id})
 await call('pulse_prepare',{...music,target:'iphone'})
 assert.equal(await count(),2)
 const next=await ok(phone,'link',{type:'iphone',name:'Phone'})
 assert.notEqual(next.current,phone.id)
 assert.deepEqual(await inbox(phone),[])
 assert.deepEqual(await inbox(pc),[])
})

test('voice requests are addressed, reject arbitrary actions and never disclose payloads to a sender status check',async t=>{
 const env={TRUSTED_INGRESS:true,DB:makeDB()}
 t.after(()=>env.DB.close())
 const call=async(path,body,key,user=owner)=>{
  const reply=await worker.fetch(new Request(origin+'/api/'+path,{method:'POST',
   headers:{'Content-Type':'application/json','X-Pulse':'1','X-Pulse-Device':key,'oai-authenticated-user-id':user},
   body:JSON.stringify(body)}),env)
  return [reply.status,await reply.json()]
 }
 const phone=secret(),pc=secret(),value='tomorrow 05:00'
 const [,data]=await call('link',{type:'iphone',name:'Pocket'},phone)
 const command={kind:'alarm',value,target:'iphone'}
 const [status,request]=await call('send-media',command,pc)
 assert.equal(status,200)
 assert.equal(request.device.id,data.current)
 const [code,info]=await call('where',{id:request.id},pc)
 assert.equal(code,200)
 assert.equal(info.here,false)
 assert.equal(info.target.id,data.current)
 assert.equal(info.status,'pending')
 assert.ok(!JSON.stringify(info).includes(value))
 assert.equal((await call('where',{id:request.id},phone))[1].here,true)
 assert.equal((await call('where',{id:request.id},phone,neighbour))[0],404)
 assert.equal((await call('send-media',command,pc))[0],409)
 assert.equal((await call('send-media',command,phone))[1].here,true)
 assert.equal((await call('send-media',{...command,target:'android'},pc))[0],409)
 for(const other of [{kind:'web',value:'https://example.org/'},{kind:'call',value:'+12025550123'},
   {kind:'alarm',value:''},{kind:'alarm',value:'invalid'},{kind:'music',value:'my password'},
   {kind:'alarm',value,target:'browser'},{target:'other'},{approved:true}]){
  assert.equal((await call('send-media',{...command,...other},pc))[0],400)
 }
})
