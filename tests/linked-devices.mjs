import test from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {mountDevices} from '../www/linked-devices.js'

const phone={id:crypto.randomUUID(),type:'iphone',name:'Телефон 1',lastSeen:Date.now(),isDefault:true}
const pc={id:crypto.randomUUID(),type:'pc',name:'Ноутбук',lastSeen:Date.now()-999999,isDefault:false}
const tablet={id:crypto.randomUUID(),type:'tablet',name:'Планшет',lastSeen:Date.now(),isDefault:false}
const pause=()=>new Promise(resolve=>setImmediate(resolve))

function setup(t,{userAgent='iPhone',platform='',maxTouchPoints=0,devices=[],current=null,request}={}){
 const {window:w}=new JSDOM('<main><div id="view"></div><button id="receiver-start"></button></main>',
  {url:'https://pulse.example/?open=devices&session=private#task=private',pretendToBeVisual:true})
 for(const [key,value] of Object.entries({userAgent,platform,maxTouchPoints}))
  Object.defineProperty(w.navigator,key,{value})
 const root=w.document.getElementById('view')
 const calls=[],updates=[],notices=[],clipboard=[],questions=[]
 const response={devices,current}
 w.confirm=question=>{questions.push(question);return false}
 const options={
  async api(name,fields){
   calls.push([name,fields])
   if(request)return request(name,fields)
   if(name==='link'){
    response.current=phone.id
    response.devices=[...devices,{...phone,...fields}]
   }
   if(name==='default-device')response.devices=response.devices.map(d=>({...d,isDefault:d.id===fields.id}))
   if(name==='unlink'){
    response.devices=response.devices.filter(d=>d.id!==fields.id)
    if(response.current===fields.id)response.current=null
   }
   return structuredClone(response)
  },
  notify:text=>notices.push(text),copy:text=>clipboard.push(text),changed:data=>updates.push(data)
 }
 const cleanup=mountDevices(root,options)
 const $=sel=>w.document.querySelector(sel)
 t.after(()=>{cleanup();w.close()})
 return {w,$,root,calls,updates,notices,clipboard,questions,cleanup}
}

test('linking is explicit and only uses the chosen type and validated name',async t=>{
 const {$,w,calls,updates,notices,clipboard}=setup(t)
 await pause()
 assert.deepEqual(calls,[['devices',{}]])
 assert.equal($('#link-type').value,'iphone')
 assert.equal($('#link-name').value,'iPhone')
 assert.equal($('#linked-share'),null)
 const field=$('#link-name')
 for(const name of ['   ','123@fake.example','A'.repeat(33),'---','click\u202Eok']){
  field.value=name
  field.dispatchEvent(new w.Event('input'))
  $('#link-device').click()
  assert.equal(calls.length,1)
  assert.ok(!field.validity.valid)
 }
 field.value='  Телефон 1  '
 field.dispatchEvent(new w.Event('input'))
 $('#link-device').click()
 $('#link-device').click()
 await pause()
 assert.deepEqual(calls[1],['link',{name:'Телефон 1',type:'iphone'}])
 assert.equal(calls.length,2)
 assert.equal(updates.length,2)
 assert.equal(notices.length,1)
 assert.equal($('#linked-form'),null)
 assert.match($('.linked-destination').textContent,/Телефон 1/)
 assert.match($('.linked-destination').textContent,/Недавно на связи|Seen recently/)
 assert.equal($('#linked-remote').hidden,false)
 $('#linked-remote').click()
 assert.equal(w.document.activeElement.id,'receiver-start')
 $('#linked-command').click()
 assert.ok(clipboard[0].includes('iPhone')&&clipboard[0].includes('Телефон 1'))
 assert.ok(clipboard[0].includes('target='+phone.id)&&clipboard[0].includes('kind=music'))
 assert.doesNotMatch(clipboard[0],/private/)
})

test('computer sends a clean setup link and a phone-only music command even with PC default',async t=>{
 const other={...phone,id:crypto.randomUUID(),name:'Android тест',type:'android',isDefault:false}
 const {$,w,clipboard,calls}=setup(t,{userAgent:'Mozilla Windows',devices:[{...pc,isDefault:true},{...phone,isDefault:false},other],current:pc.id})
 await pause()
 $('#linked-share').click()
 assert.equal(clipboard[0],'https://pulse.example/?open=devices')
 $('#linked-command').click()
 assert.ok(clipboard[1].includes('target='+phone.id))
 assert.ok(!clipboard[1].includes(pc.id))
 $('#linked-phone').selectedIndex=1
 $('#linked-phone').dispatchEvent(new w.Event('change'))
 $('#linked-command').click()
 assert.ok(clipboard[2].includes('target='+other.id))
 assert.ok(!clipboard[2].includes(pc.id))
 assert.equal(calls.length,1)
})

test('browser and tablet detection can be corrected before linking without losing a typed name',async t=>{
 for(const [userAgent,platform,maxTouchPoints,type] of [
  ['Mozilla/5.0 (Android 15) Mobile Safari','','0','android'],
  ['Mozilla/5.0 (Android 15) Safari','','0','tablet'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X)','MacIntel',5,'tablet'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X)','MacIntel',0,'pc'],
  ['Mozilla/5.0 (iPad)','','0','tablet'],['Unknown','','0','browser']
 ]){
  const {$,w}=setup(t,{userAgent,platform,maxTouchPoints})
  await pause()
  const select=$('#link-type'),field=$('#link-name')
  assert.equal(select.value,type)
  assert.equal(!!$('#linked-share'),['pc','browser'].includes(type))
  field.value='Свой браузер'
  select.value='iphone'
  select.dispatchEvent(new w.Event('change'))
  assert.equal(field.value,'Свой браузер')
 }
})

test('explicit default selection and confirmation are scoped to one installation',async t=>{
 const {$,w,calls,questions,updates}=setup(t,{devices:[phone,pc,tablet],current:phone.id})
 await pause()
 assert.equal($('[data-set-default="0"]'),null)
 $('[data-set-default="1"]').click()
 await pause()
 assert.deepEqual(calls.at(-1),['default-device',{id:pc.id}])
 assert.match($('.linked-destination').textContent,/Ноутбук/)
 assert.match($('.linked-destination').textContent,/Последняя связь|Last seen/)
 $('[data-unlink="0"]').click()
 assert.equal(questions.length,1)
 assert.ok(questions[0].includes(phone.name)&&questions[0].includes(phone.id.slice(0,8)))
 assert.match(questions[0],/отменены|cancelled/)
 assert.equal(calls.length,2)
 w.confirm=()=>true
 $('[data-unlink="0"]').click()
 await pause()
 assert.deepEqual(calls.at(-1),['unlink',{id:phone.id}])
 assert.equal(updates.at(-1).current,null)
 assert.ok($('#linked-form'))
 assert.equal($('#linked-command'),null)
})

test('unsafe installation lists fail closed, reload is explicit and safe',async t=>{
 let broken=true
 const {$,updates,root}=setup(t,{request:()=>{
  if(broken)return {devices:[{...phone,name:'<img src=x>'}],current:null}
  return {devices:[],current:null}
 }})
 await pause()
 assert.equal($('img'),null)
 assert.equal(updates.length,0)
 assert.equal($('#link-device'),null)
 assert.ok(!root.textContent.includes('<img'))
 broken=false
 $('#linked-refresh').click()
 await pause()
 assert.ok($('#link-device'))
 assert.equal(updates.length,1)
})

test('a late response after leaving the page cannot update this or the next view',async t=>{
 for(const detached of [true,false]){
  let release
  const {root,updates,cleanup,notices}=setup(t,{request:()=>new Promise(resolve=>{release=resolve})})
  if(detached)root.remove()
  else cleanup()
  release({devices:[phone],current:phone.id})
  await pause()
  assert.equal(notices.length,0)
  assert.equal(updates.length,0)
  assert.equal(root.querySelector('#linked-command'),null)
 }
})
