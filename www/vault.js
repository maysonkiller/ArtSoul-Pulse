// Encrypted record with transactional compare-and-swap. No recoverable secret or server copy.
const utf8=new TextEncoder()
const random=n=>crypto.getRandomValues(new Uint8Array(n))
let db
export async function openDB(){
 db=await new Promise((ok,no)=>{
  const req=indexedDB.open('pulse-local-v1',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('vault')
  req.onsuccess=()=>ok(req.result)
  req.onerror=()=>no(req.error)
 })
 return !!await read()
}
function read(){
 return new Promise((ok,no)=>{
  const r=db.transaction('vault').objectStore('vault').get('data')
  r.onsuccess=()=>ok(r.result)
  r.onerror=()=>no(r.error)
 })
}
function commit(before,record){
 return new Promise((ok,no)=>{
  const tx=db.transaction('vault','readwrite')
  const store=tx.objectStore('vault')
  const req=store.get('data')
  req.onsuccess=()=>{
   if(req.result?.revision!==before?.revision)tx.abort()
   else store.put(record,'data')
  }
  tx.oncomplete=()=>ok()
  tx.onabort=()=>no(Error('Не удалось сохранить. Закройте другие вкладки и войдите снова.'))
 })
}
async function derive(phrase,pin,salt){
 const raw=utf8.encode(JSON.stringify([phrase.normalize('NFC').trim(),pin]))
 const material=await crypto.subtle.importKey('raw',raw,'PBKDF2',false,['deriveKey'])
 raw.fill(0)
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},
   material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function access(phrase,pin,setup){
 if(phrase.trim().length<12||!/^\d{6}$/.test(pin))throw Error('Фраза от 12 символов и код из 6 цифр.')
 let record=await read()
 if(setup===!!record)throw Error('Хранилище изменилось. Обновите страницу.')
 if(record?.until>Date.now())throw Error('Пауза после ошибок. Повторите через '+Math.ceil((record.until-Date.now())/1000)+' с.')
 const salt=record?.salt||random(16)
 const key=await derive(phrase,pin,salt)
 let items=[]
 if(record){
  try{
   const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},key,record.cipher)
   items=JSON.parse(new TextDecoder().decode(data))
  }catch{
   const n=record.attempts+1
   const delay=n<3?0:Math.min(300,5*2**(n-3))
   await commit(record,{...record,attempts:n,revision:record.revision+1,until:Date.now()+1000*delay})
   throw Error('Фраза или код не подошли.'+(delay?' Пауза '+delay+' с.':''))
  }
 }
 async function save(next){
  const before=record
  const iv=random(12)
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(JSON.stringify(next)))
  const updated={salt,iv,cipher,attempts:0,until:0,revision:(before?.revision||0)+1}
  await commit(before,updated)
  record=updated
 }
 if(!record||record.attempts)await save(items)
 return {items,save}
}
