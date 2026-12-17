// Each test owns a synthetic IndexedDB. A fresh module models a browser restart.
import {beforeEach,test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,webcrypto} from 'node:crypto'
import {IDBFactory} from 'fake-indexeddb'

if(!globalThis.crypto)globalThis.crypto=webcrypto
const phrase='synthetic local vault fixture', pin='317482'
const first='a'.repeat(64), second='B'.repeat(43)
let page=0
const restart=()=>import('../www/vault.js?trust-test='+ ++page)
const network=label=>salt=>createHash('sha256').update(salt).update(label).digest('hex')
const home=network('home'), other=network('other')
const unavailable=async()=>{throw Error('offline fixture')}
const manual=(vault,profile='',tagger)=>vault.access(phrase,pin,false,{profile,tagger})

beforeEach(()=>{
  globalThis.indexedDB=new IDBFactory()
})

async function setup(vault,profile='',tagger=home){
  assert.equal(await vault.openDB(profile),false)
  const opened=await vault.access(phrase,pin,true,{profile,tagger})
  assert.ok(opened.trustId)
  return opened
}

async function persisted(key){
  const read=req=>new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
  const db=await read(indexedDB.open('pulse-local-v1',1))
  try{return await read(db.transaction('vault').objectStore('vault').get(key))}
  finally{db.close()}
}

test('restart on the same network restores encrypted data and can save the next revision',async()=>{
  const firstPage=await restart()
  const original=await setup(firstPage)
  await original.save([{text:'fixture one'}])
  assert.equal(await original.check(),true)
  const stored=await persisted('trust:data')
  assert.deepEqual(Object.keys(stored).sort(),['created','device','id','iv','salt','wrapped'])
  assert.equal(stored.device.extractable,false)
  await assert.rejects(crypto.subtle.exportKey('raw',stored.device))
  assert.equal(stored.id,original.trustId)
  const record=await persisted('data')
  assert.ok(record.cipher instanceof ArrayBuffer)
  assert.ok(!JSON.stringify(record).includes('fixture one'))

  const next=await restart()
  assert.equal(await next.openDB(),true)
  const reopened=await next.resume('',home)
  assert.equal(reopened.trustId,original.trustId)
  assert.deepEqual(reopened.items,[{text:'fixture one'}])
  await reopened.save([{text:'fixture two'}])
  const latest=await restart()
  assert.equal(await latest.openDB(),true)
  assert.deepEqual((await latest.resume('',home)).items,[{text:'fixture two'}])
})

test('network change or an unavailable check blocks quick unlock and retains manual access',async()=>{
  const vault=await restart()
  let check=home
  const opened=await setup(vault,first,salt=>check(salt))
  await opened.save(['history'])
  check=other
  assert.equal(await opened.check(),false)
  for(const bad of [other,unavailable,()=> 'invalid']){
    await assert.rejects(vault.resume(first,bad),/PIN/)
    assert.equal(await vault.resume(first,home),null)
    const recovered=await manual(vault,first,home)
    assert.deepEqual(recovered.items,['history'])
    assert.ok(recovered.trustId)
  }
})

test('manual access with no opt-in or unavailable network never enables quick unlock',async()=>{
  const vault=await restart()
  assert.equal(await vault.openDB(),false)
  const local=await vault.access(phrase,pin,true)
  await local.save(['local'])
  assert.equal(local.trustId,undefined)
  const offline=await manual(vault,'',unavailable)
  assert.deepEqual(offline.items,['local'])
  assert.equal(offline.trustId,undefined)
  assert.equal(await offline.check(),false)
  let calls=0
  assert.equal(await vault.resume('',()=>{calls++;return home(new Uint8Array(16))}),null)
  assert.equal(calls,0)
})

test('identical passphrase and network keep both account profiles and the local journal separate',async()=>{
  const vault=await restart()
  for(const [profile,item] of [['','local'],[first,'alpha'],[second,'beta']]){
    const opened=await setup(vault,profile)
    await opened.save([item])
  }
  const next=await restart()
  for(const [profile,item] of [[second,'beta'],[first,'alpha'],['','local']]){
    assert.equal(await next.openDB(profile),true)
    assert.deepEqual((await next.resume(profile,home)).items,[item])
  }
  await next.forgetTrust(first)
  assert.equal(await next.resume(first,home),null)
  assert.deepEqual((await next.resume(second,home)).items,['beta'])
  assert.deepEqual((await next.resume('',home)).items,['local'])
  await assert.rejects(next.resume('invalid-profile',home))
})

test('trust expires exactly at 30 days, without extending on use or allowing a reversed clock',async t=>{
  const start=Date.now()
  let now=start,calls=0
  t.mock.method(Date,'now',()=>now)
  const vault=await restart()
  const tagger=salt=>{calls++;return home(salt)}
  const opened=await setup(vault,'',tagger)
  now=start-1
  assert.equal(await opened.check(),false)
  now=start+30*86400000-1
  assert.equal((await vault.resume('',tagger)).trustId,opened.trustId)
  const before=calls
  now++
  await assert.rejects(vault.resume('',tagger),/PIN/)
  assert.equal(calls,before)
  assert.equal(await vault.resume('',tagger),null)
})

test('manual revocation wins against pending network replies and cannot clear newer consent',async()=>{
  const vault=await restart()
  const old=await setup(vault)
  const fresh=await manual(vault,'',home)
  assert.notEqual(fresh.trustId,old.trustId)
  await vault.forgetTrust('',old.trustId)
  assert.equal(await old.check(),false)
  assert.equal(await fresh.check(),true)

  let release,started
  const waiting=new Promise(resolve=>{started=resolve})
  const pending=vault.resume('',salt=>new Promise(resolve=>{
    release=()=>resolve(home(salt))
    started()
  }))
  await waiting
  await vault.forgetTrust('',fresh.trustId)
  release()
  await assert.rejects(pending,/PIN/)
  assert.equal(await fresh.check(),false)
  assert.equal(await vault.resume('',home),null)
  assert.equal(await persisted('trust:data'),undefined)
})

test('a failed manual login and a cancelled opt-in cannot leave trust behind',async()=>{
  const vault=await restart()
  await setup(vault)
  await assert.rejects(vault.access(phrase,'000000',false))
  assert.equal(await vault.resume('',home),null)
  let active=true
  const opened=await vault.access(phrase,pin,false,{
    active:()=>active,tagger:salt=>{active=false;return home(salt)}
  })
  assert.equal(opened.trustId,undefined)
  assert.equal(await vault.resume('',home),null)
})

test('only explicit pairing creates a per-profile key, encrypted and stable across tabs and restarts',async()=>{
 const initial=await restart()
 const one=await setup(initial,first)
 const two=await setup(initial,second)
 assert.equal(await one.deviceKey(), '')
 assert.equal(await one.deviceKey(true,()=>false), '')
 const keys=await Promise.all([one.deviceKey(true),one.deviceKey(true)])
 assert.match(keys[0],/^[a-f0-9]{64}$/)
 assert.equal(keys[0],keys[1])
 const entry=await persisted('pulse-device-v1:account:'+first)
 assert.deepEqual(Object.keys(entry).sort(),['cipher','iv'])
 assert.equal(entry.cipher.byteLength,48)
 assert.ok(!Buffer.from(entry.cipher).toString('hex').includes(keys[0]))
 await one.save([{text:'another revision'}])
 assert.equal(await two.deviceKey(), '')
 assert.notEqual(await two.deviceKey(true),keys[0])
 const fresh=await restart()
 await fresh.openDB(first)
 const unlocked=await manual(fresh,first)
 assert.equal(await unlocked.deviceKey(),keys[0])
 assert.equal(await unlocked.deviceKey(false,()=>false),'')
})
