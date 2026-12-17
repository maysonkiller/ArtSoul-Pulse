// The journal lives only in this browser profile. A signed-in native profile
// uses its own opaque, installation-specific namespace, never an email address.
import {t} from './locale.js'
const utf8=new TextEncoder()
const random=n=>crypto.getRandomValues(new Uint8Array(n))
let db,opening
function slot(profile=''){
 if(!profile)return 'data'
 if(!/^(?:[0-9a-f]{64}|[\w-]{43})$/.test(profile))throw Error(t('Проверьте вход в ChatGPT.','Check your ChatGPT sign-in.'))
 return 'account:'+profile
}
const trustKey=name=>'trust:'+name
export async function openDB(profile=''){
 if(!db)db=await (opening ||= new Promise((ok,no)=>{
  const req=indexedDB.open('pulse-local-v1',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('vault')
  req.onsuccess=()=>ok(req.result)
  req.onerror=()=>{opening=null;no(req.error)}
 }))
 return !!await read(slot(profile))
}
function read(name){
 return new Promise((ok,no)=>{
  const r=db.transaction('vault').objectStore('vault').get(name)
  r.onsuccess=()=>ok(r.result)
  r.onerror=()=>no(r.error)
 })
}
function change(name,edit){
 return new Promise((ok,no)=>{
  const tx=db.transaction('vault','readwrite')
  const store=tx.objectStore('vault')
  const req=store.get(name)
  req.onsuccess=()=>{
   try{edit(store,req.result,tx)}catch{tx.abort()}
  }
  tx.oncomplete=()=>ok()
  tx.onabort=()=>no(Error(t('Не удалось сохранить. Закройте другие вкладки и войдите снова.','Could not save. Close other tabs and sign in again.')))
 })
}
function commit(name,before,record,active){
 return change(name,(store,prior,tx)=>{
  if((active&&active()!==true)||prior?.revision!==before?.revision)tx.abort()
  else store.put(record,name)
 })
}
export async function forgetTrust(profile='',id){
 if(!db)return
 const name=trustKey(slot(profile))
 await change(name,(store,prior)=>{
  if(!id||prior?.id===id)store.delete(name)
 })
}
async function derive(phrase,pin,salt){
 const raw=utf8.encode(JSON.stringify([phrase.normalize('NFC').trim(),pin]))
 try{
  const material=await crypto.subtle.importKey('raw',raw,'PBKDF2',false,['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},material,256))
 }finally{raw.fill(0)}
}
const importKey=bits=>crypto.subtle.importKey('raw',bits,'AES-GCM',false,['encrypt','decrypt'])
const decode=async (record,key)=>{
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},key,record.cipher))
 try{return JSON.parse(new TextDecoder().decode(plain))}finally{plain.fill(0)}
}
// The network tag is authenticated additional data, never persisted. The
// non-exportable wrapping key is local to IndexedDB. IP is a change signal,
// not proof of identity. An explicit lock also deletes the wrapping key.
async function binding(name,trust,tagger){
 const tag=await tagger(trust.salt)
 if(typeof tag!=='string'||!/^[a-f0-9]{64}$/.test(tag))throw Error('Network unavailable')
 return {name:'AES-GCM',iv:trust.iv,additionalData:utf8.encode(JSON.stringify([name,tag,trust.id,trust.created]))}
}
async function makeTrust(name,bits,tagger){
 const trust={id:crypto.randomUUID(),created:Date.now(),iv:random(12),salt:random(24)}
 trust.device=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 trust.wrapped=await crypto.subtle.encrypt(await binding(name,trust,tagger),trust.device,bits)
 return trust
}
async function unwrap(profile,tagger,trust){
 const name=slot(profile)
 const age=Date.now()-trust.created
 if(!(age>=0&&age<30*86400000)||trust.device?.extractable!==false)throw Error('Trust expired')
 const bits=new Uint8Array(await crypto.subtle.decrypt(await binding(name,trust,tagger),trust.device,trust.wrapped))
 try{
  if((await read(trustKey(name)))?.id!==trust.id)throw Error('Trust revoked')
  return await importKey(bits)
 }finally{bits.fill(0)}
}
function trustCheck(profile,trust,tagger){
 return async()=>{
  if(!trust)return false
  try{await unwrap(profile,tagger,trust);return true}catch{return false}
 }
}
function opened(profile,record,key,items,trust,tagger){
 const name=slot(profile)
 async function save(next,active){
  const before=record
  const iv=random(12)
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(JSON.stringify(next)))
  const updated={salt:record.salt,iv,cipher,attempts:0,until:0,revision:(before.revision||0)+1}
  await commit(name,before.revision?before:undefined,updated,active)
  record=updated
 }
 // An acknowledgement requires an authenticated read from IndexedDB. A
 // concurrent edit, even in a different tab, invalidates the snapshot.
 async function verifyNote({id,value,created}){
  const stored=await read(name)
  if(!stored||stored.revision!==record.revision)return false
  const snapshot=await decode(stored,key)
  if(!Array.isArray(snapshot))return false
  const matches=snapshot.filter(item=>item?.id===id)
  const note=matches[0]
  return matches.length===1&&note.kind==='note'&&note.state==='saved'&&
   note.value===value&&note.created===created&&
   (await read(name))?.revision===stored.revision&&record.revision===stored.revision
 }
 // This bearer key never goes into a link, a chat message or a journal item.
 // Independently encrypted to avoid lost journal edits when two tabs first link.
 async function deviceKey(create=false,active=()=>true){
  const id='pulse-device-v1:'+name,additionalData=utf8.encode(id)
  let entry=await read(id)
  if(!entry&&create&&active()){
   const iv=random(12),secret=random(32)
   let cipher
   try{cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,secret)}
   finally{secret.fill(0)}
   await change(id,(store,prior,tx)=>{
    if(!active())tx.abort()
    else if(!prior)store.put({iv,cipher},id)
   })
   entry=await read(id)
  }
  if(!entry||!active())return ''
  const bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv,additionalData},key,entry.cipher))
  try{return active()&&bytes.length===32?Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join(''):''}
  finally{bytes.fill(0)}
 }
 return {items,save,verifyNote,deviceKey,trustId:trust?.id,check:trustCheck(profile,trust,tagger)}
}
export async function resume(profile,tagger){
 const name=slot(profile)
 const trust=await read(trustKey(name))
 if(!trust)return null
 try{
  const record=await read(name)
  if(!record||record.attempts||record.until>Date.now())throw Error('Manual login required')
  const key=await unwrap(profile,tagger,trust)
  const items=await decode(record,key)
  return opened(profile,record,key,items,trust,tagger)
 }catch{
  await forgetTrust(profile,trust.id)
  throw Error(t('Сеть изменилась или её не удалось проверить. Введите пароль и PIN.','The network changed or could not be verified. Enter your password and PIN.'))
 }
}
export async function access(phrase,pin,setup,{profile='',tagger,active=()=>true}={}){
 if(phrase.trim().length<12||!/^\d{6}$/.test(pin))throw Error(t('Фраза от 12 символов и код из 6 цифр.','Use a passphrase of at least 12 characters and a 6-digit PIN.'))
 const name=slot(profile)
 let record=await read(name)
 if(setup===!!record)throw Error(t('Хранилище изменилось. Обновите страницу.','The vault has changed. Reload this page.'))
 if(record?.until>Date.now()){
  const seconds=Math.ceil((record.until-Date.now())/1000)
  throw Error(t(`Пауза после ошибок. Повторите через ${seconds} с.`,`Too many attempts. Try again in ${seconds} s.`))
 }
 const salt=record?.salt||random(16)
 const bits=await derive(phrase,pin,salt)
 try{
  const key=await importKey(bits)
  let items=[]
  if(record){
   try{items=await decode(record,key)}
   catch{
    const n=record.attempts+1
    const delay=n<3?0:Math.min(300,5*2**(n-3))
    await commit(name,record,{...record,attempts:n,revision:record.revision+1,until:Date.now()+1000*delay})
    await forgetTrust(profile)
    throw Error(t('Фраза или код не подошли.','Incorrect passphrase or PIN.')+(delay?t(` Пауза ${delay} с.`,` Try again in ${delay} s.`):''))
   }
  }
  if(!active())throw new DOMException('Cancelled','AbortError')
  await forgetTrust(profile)
  const vault=opened(profile,record||{salt},key,items,null)
  if(!record||record.attempts)await vault.save(items)
  if(!tagger)return vault
  let trust
  try{
   trust=await makeTrust(name,bits,tagger)
   if(!active())return vault
   await change(trustKey(name),store=>store.put(trust,trustKey(name)))
   if(!active()){await forgetTrust(profile,trust.id);return vault}
   // Keep the save closure bound to the latest revision.
   return {...vault,trustId:trust.id,check:trustCheck(profile,trust,tagger)}
  }catch{
   if(trust)await forgetTrust(profile,trust.id).catch(()=>{})
   return vault
  }
 }finally{bits.fill(0)}
}
