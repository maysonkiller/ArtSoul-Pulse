import {beforeEach,test} from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {saveVerifiedNote as save} from '../www/note-result.js'

const active=()=>true
const task={id:crypto.randomUUID(),value:'Fixture for local readback'}
const note={...task,created:1,kind:'note',state:'saved'}
const cancelled={name:'AbortError'}
const phrase='Synthetic passphrase for tests', pin='657314'
let page=0
beforeEach(()=>{globalThis.indexedDB=new IDBFactory()})
async function unlock(setup=true,profile=''){
 const storage=await import('../www/vault.js?note-test='+ ++page)
 await storage.openDB(profile)
 return storage.access(phrase,pin,setup,{profile})
}
function request(req){
 return new Promise((ok,no)=>{
  req.onsuccess=()=>ok(req.result)
  req.onerror=()=>no(req.error)
 })
}
async function record(modify){
 const db=await request(indexedDB.open('pulse-local-v1',1))
 try{
  const read=await request(db.transaction('vault').objectStore('vault').get('data'))
  if(modify)await request(db.transaction('vault','readwrite').objectStore('vault').put(modify(read),'data'))
  return read
 }finally{db.close()}
}

test('retries verify persisted ciphertext and preserve IDs after a lost reply and page reload',async()=>{
 const vault=await unlock()
 const first=await save(vault,task,active)
 assert.deepEqual(first,{...note,created:first.created})
 assert.ok(Number.isSafeInteger(first.created))
 assert.deepEqual(vault.items,[first])
 const written=await record()
 assert.equal(written.revision,2)
 assert.equal(Buffer.from(written.cipher).includes(task.value),false)
 assert.deepEqual(await save(vault,task,active),first)
 const reopened=await unlock(false)
 assert.deepEqual(await save(reopened,task,active),first)
 assert.deepEqual(reopened.items,[first])
 assert.equal((await record()).revision,2)
 const other=await unlock(true,'a'.repeat(64))
 assert.deepEqual(other.items,[])
 assert.equal(await other.verifyNote(first),false)
})

test('guest, invalid IDs, other actions, secrets, noncanonical data and missing guard never commit',async()=>{
 const vault=await unlock()
 await assert.rejects(save(null,task,active))
 await assert.rejects(save({...vault,guest:true},task,active))
 await assert.rejects(save(vault,task),cancelled)
 await assert.rejects(save(vault,task,async()=>true),cancelled)
 for(const change of [{id:'1234'},{id:null},{kind:'alarm'},{value:''},{value:' padded '},{value:'test password'},{value:'x'.repeat(2001)}]){
  await assert.rejects(save(vault,{...task,...change},active),err=>!err.message.includes(task.value))
 }
 assert.equal((await record()).revision,1)
})

test('same ID cannot replace a different value, action or state, or bypass the limit',async()=>{
 const vault=await unlock()
 const full=Array.from({length:199},()=>({...note,id:crypto.randomUUID()}))
 vault.items=[note,...full]
 await vault.save(vault.items)
 await assert.rejects(save(vault,{...task,id:crypto.randomUUID()},active))
 await assert.rejects(save(vault,{...task,value:'Another fixture'},active))
 assert.deepEqual(await save(vault,task,active),note)
 for(const first of [{...note,kind:'x'},{...note,state:'draft'},note]){
  const stored=first===note?[note,note]:[first]
  await vault.save(stored)
  // Matching in-memory data alone must never suffice.
  vault.items=[note]
  await assert.rejects(save(vault,task,active))
 }
})

test('failure to write or decrypt from storage never produces a positive receipt',async()=>{
 const vault=await unlock()
 const original=vault.save
 vault.save=async()=>{throw Error(task.value)}
 await assert.rejects(save(vault,task,active),err=>!err.message.includes(task.value))
 assert.deepEqual(vault.items,[])
 vault.save=async(...args)=>{
  await original(...args)
  await record(row=>({...row,cipher:new ArrayBuffer(16)}))
 }
 await assert.rejects(save(vault,task,active))
 await assert.rejects(save(vault,task,active))
})

test('losing a session before commit aborts, losing it after commit blocks reporting and allows a safe retry',async()=>{
 const vault=await unlock()
 let current=true
 const session=()=>current
 const before=save(vault,task,session)
 current=false
 await assert.rejects(before,cancelled)
 assert.equal((await record()).revision,1)
 current=true
 const verify=vault.verifyNote
 vault.verifyNote=async entry=>{
  const ok=await verify(entry)
  current=false
  return ok
 }
 await assert.rejects(save(vault,task,session),cancelled)
 assert.equal((await record()).revision,2)
 const reopened=await unlock(false)
 assert.deepEqual(await save(reopened,task,active),reopened.items[0])
 assert.equal(reopened.items.length,1)
 assert.equal((await record()).revision,2)
})

test('double tap and stale second tab cannot duplicate or overwrite a note',async()=>{
 const a=await unlock(),b=await unlock(false)
 const attempts=await Promise.allSettled([save(a,task,active),save(a,task,active),save(b,task,active)])
 assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
 const reopened=await unlock(false)
 assert.equal(reopened.items.length,1)
 const {id}=reopened.items[0]
 assert.equal(id,task.id)
 await reopened.save([])
 const winner=attempts[0].status==='fulfilled'?a:b
 await assert.rejects(save(winner,task,active))
 assert.deepEqual((await unlock(false)).items,[])
})
