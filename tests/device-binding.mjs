// Exercise the actual D1 migrations and worker helpers with synthetic Site
// identities. HTTP routing, origin checks and task APIs are tested separately.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {makeDB} from './db.mjs'

const source=name=>readFileSync(new URL('../worker/'+name+'.js',import.meta.url),'utf8')
const moduleText=['const labels={}',source('devices'),source('receipt'),source('index'),
  'export {deviceAPI,currentDevice,listDevices,pickDevice}'].join('\n')
const {deviceAPI,currentDevice,listDevices,pickDevice}=await import(
  'data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'))

const key=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')
const start=Date.UTC(2026,11,17,14)
const owner='one',other='two'
function request(secret){
  const headers={'content-type':'application/json','x-pulse':'1'}
  if(secret!==undefined)headers['X-Pulse-Device']=secret
  return new Request('https://pulse.example/',{method:'POST',headers})
}

function setup(t){
  const db=makeDB()
  t.after(()=>db.close())
  async function api(endpoint,data,secret,{user=owner,status=200,now=start}={}){
    const res=await deviceAPI('/api/'+endpoint,data,db,user,now,request(secret))
    assert.equal(res.status,status,endpoint)
    assert.match(res.headers.get('cache-control'),/no-store/)
    const body=await res.json()
    if(status===200){
      for(const row of body.devices){
        assert.deepEqual(Object.keys(row).sort(),['id','isDefault','lastSeen','name','type'])
        assert.equal(typeof row.isDefault,'boolean')
      }
      assert.ok(body.devices.filter(d=>d.isDefault).length<=1)
      if(body.current!==null)assert.ok(body.devices.some(d=>d.id===body.current))
    }
    return body
  }
  async function link(secret,type,name=type,options){
    return (await api('link',{type,name},secret,options)).current
  }
  const pick=(target,user=owner)=>pickDevice(db,user,target)
  const read=(secret,user=owner,now=start)=>currentDevice(db,user,request(secret),now)
  return {api,link,pick,read,db}
}

test('linking a PC alone does not make it the implicit phone, and a missing target never falls back',async t=>{
  const {link,pick,api}=setup(t)
  const pc=await link(key(),'pc','Laptop')
  const browser=await link(key(),'browser','Browser')
  assert.deepEqual(await pick(),{device:null,error:'unconfigured'})
  assert.deepEqual(await pick('phone'),{device:null,error:'missing'})
  const iphone=await link(key(),'iphone',' Телефон 14 ')
  const android=await link(key(),'android','Телефон 14')
  const tablet=await link(key(),'tablet','Планшет')
  for(const [target,expected] of [
    [undefined,iphone],['default',iphone],['phone',iphone],['iphone',iphone],['android',android],
    ['pc',pc],['browser',browser],['tablet',tablet],[android,android]
  ])assert.equal((await pick(target)).device.id,expected)
  const response=await api('default-device',{id:pc})
  assert.equal(response.current,null)
  assert.equal((await pick()).device.id,pc)
  assert.deepEqual(await pick('phone'),{device:null,error:'ambiguous'})
  await api('default-device',{id:android})
  assert.equal((await pick('phone')).device.id,android)
  await api('unlink',{id:android})
  assert.deepEqual(await pick('default'),{device:null,error:'unconfigured'})
  assert.deepEqual(await pick(android),{device:null,error:'missing'})
  assert.equal((await pick('phone')).device.id,iphone)
  assert.equal((await pick('phone')).device.name,'Телефон 14')
  await api('unlink',{id:iphone})
  assert.deepEqual(await pick('phone'),{device:null,error:'missing'})
  await api('default-device',{id:browser})
  await link(key(),'android')
  assert.equal((await pick()).device.id,browser)
})

test('the installation credential is owner-scoped, hashed and excluded from every device result',async t=>{
  const {api,db,link,pick,read}=setup(t)
  const secret=key()
  const id=await link(secret,'iphone')
  assert.equal(await read(secret),id)
  assert.equal(await read(undefined),null)
  assert.equal(await read(key()),null)
  assert.equal(await read(id),null)
  assert.equal(await read(secret,other),null)
  assert.deepEqual(await listDevices(db,other),[])
  const second=await link(secret,'android','Android',{user:other})
  assert.notEqual(second,id)
  const hashes=(await db.prepare('SELECT token_hash FROM pulse_devices').all()).results.map(r=>r.token_hash)
  for(const hash of hashes){
    assert.match(hash,/^[0-9a-f]{64}$/)
    assert.notEqual(hash,secret)
    assert.equal(await read(hash),null)
  }
  assert.notEqual(hashes[0],hashes[1])
  const content=JSON.stringify([await api('devices',{},secret),await pick('default')])
  for(const token of [...hashes,secret])assert.ok(!content.includes(token))
  for(const endpoint of ['unlink','default-device'])
    await api(endpoint,{id},secret,{user:other,status:409})
  assert.equal((await pick()).device.id,id)
  assert.equal((await pick('default',other)).device.id,second)
  assert.deepEqual(await pick(id,other),{device:null,error:'missing'})
})

test('last contact is monotonic, and a newer PC heartbeat cannot redirect an offline phone task',async t=>{
  const {api,link,pick,read}=setup(t)
  const phone=key(),pc=key()
  const id=await link(phone,'android')
  await link(pc,'pc')
  const later=start+180000
  assert.equal(await read(phone,owner,later),id)
  await read(phone,owner,start)
  await read(pc,owner,later+3600000)
  assert.equal((await pick()).device.id,id)
  assert.equal((await pick()).device.lastSeen,later)
  assert.equal((await api('devices',{},pc,{now:later+3600000})).devices[0].lastSeen,later)
})

test('concurrent tabs reusing a credential, device cap and explicit defaults are idempotent',async t=>{
  const {link,api,db,pick}=setup(t)
  const secret=key()
  const ids=await Promise.all(Array.from({length:5},()=>link(secret,'iphone')))
  assert.equal(new Set(ids).size,1)
  await link(secret,'pc','pc',{status:409})
  await link(secret,'iphone','Different name',{status:409})
  const alternatives=await Promise.all(Array.from({length:15},()=>link(key(),'android')))
  assert.equal((await listDevices(db,owner)).length,16)
  await link(key(),'browser','Too many',{status:409})
  assert.equal(await link(secret,'iphone'),ids[0])
  assert.equal((await pick('phone')).device.id,ids[0])
  assert.deepEqual(await pick('android'),{device:null,error:'ambiguous'})
  await Promise.all(alternatives.map(id=>api('default-device',{id})))
  const selected=(await listDevices(db,owner)).filter(d=>d.isDefault)
  assert.equal(selected.length,1)
  assert.ok(alternatives.includes(selected[0].id))
  await api('default-device',{id:crypto.randomUUID()},undefined,{status:409})
  assert.equal((await pick()).device.id,selected[0].id)
})

test('revocation clears live work and unsigned tickets atomically without retargeting any task',async t=>{
  const {api,db,link,read}=setup(t)
  const secret=key(),id=await link(secret,'iphone'),pc=await link(key(),'pc')
  async function add(device,status,user=owner){
    const task=crypto.randomUUID()
    await db.prepare(`INSERT INTO pulse_tasks(id,owner,kind,payload,created,expires,status,device_id)
      VALUES (?,?,'alarm','fixture',?,?,?,?)`).bind(task,user,start,start+300000,status,device).run()
    return task
  }
  const pending=await add(id,'pending'),received=await add(id,'received'),scheduled=await add(id,'scheduled')
  const elsewhere=[await add(null,'pending'),await add(pc,'pending'),await add(id,'pending',other)]
  const lookup=task=>db.prepare('SELECT status,device_id,payload FROM pulse_tasks WHERE id=?').bind(task).first()
  for(const task of [received,scheduled]){
    const verified=task===scheduled
    await db.prepare(`INSERT INTO pulse_alarm_receipts(task_id,owner,ticket,at,issued,expires,purge,checked,offset_min,proof_hash)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(task,owner,crypto.randomUUID(),start+360000,start,start+180000,
        start+180000,verified?start+1:null,verified?60:null,verified?'signed':null).run()
  }
  const receiptCount=()=>db.prepare('SELECT count(*) AS n FROM pulse_alarm_receipts').first('n')
  await db.prepare("CREATE TRIGGER blocked BEFORE DELETE ON pulse_devices BEGIN SELECT RAISE(ABORT,'rollback'); END").run()
  await assert.rejects(api('unlink',{id},secret),/rollback/)
  assert.equal((await lookup(pending)).status,'pending')
  assert.equal(await receiptCount(),2)
  assert.equal(await read(secret),id)
  await db.prepare('DROP TRIGGER blocked').run()
  assert.equal((await api('unlink',{id},secret)).current,null)
  assert.equal(await read(secret),null)
  for(const task of [pending,received])assert.deepEqual(await lookup(task),{status:'dismissed',device_id:id,payload:''})
  assert.equal((await lookup(scheduled)).status,'scheduled')
  for(const task of elsewhere)assert.equal((await lookup(task)).status,'pending')
  assert.equal(await receiptCount(),1)
  assert.equal(await db.prepare('SELECT task_id FROM pulse_alarm_receipts').first('task_id'),scheduled)
  const rebound=await link(secret,'iphone')
  assert.notEqual(rebound,id)
  assert.equal((await lookup(pending)).device_id,id)
})

test('malformed names, identifiers, extra fields and noncanonical keys do not create or alter devices',async t=>{
  const {api,db}=setup(t)
  const valid={name:'Телефон',type:'android'}
  await api('link',valid,key(),{status:401,user:''})
  for(const bad of [undefined,'X'.repeat(64),key().slice(1),key()+'0','a'.repeat(63)+'z'])
    await api('link',valid,bad,{status:403})
  for(const data of [null,[],{}, {...valid,owner}, {...valid,isDefault:true}, {...valid,type:'watch'},
    ...['',123,null,' ','..','a\nb','a\u202Eb','a'.repeat(33),'<img>','a@example.org','https://example.org'].map(name=>({...valid,name}))])
    await api('link',data,key(),{status:400})
  await api('devices',{owner},key(),{status:400})
  await api('default-device',{id:'x'},key(),{status:400})
  await api('unlink',{id:crypto.randomUUID(),owner},key(),{status:400})
  assert.deepEqual(await listDevices(db,owner),[])
})
