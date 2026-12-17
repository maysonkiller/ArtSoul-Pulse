import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {mountReceiver} from '../www/receiver.js'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const serverTime=Date.UTC(2032,2,1)
const device={id:crypto.randomUUID(),name:'<img src=x>',type:'iphone'}
const item=(options={})=>({
 id:crypto.randomUUID(),deviceId:device.id,kind:'music',value:'',
 created:serverTime+100,expires:serverTime+600_000,...options
})
function phone(t){
 const {window}=new JSDOM('<div id="receiver-hub"></div>',{pretendToBeVisual:true})
 const doc=window.document,root=doc.querySelector('#receiver-hub')
 const get=name=>doc.getElementById('receiver-'+name)
 const state={window,doc,root,get,focused:true,visible:true,active:true,time:0,polls:0,scrolls:0,
  opens:[],reviews:[],claimed:[],notices:[],
  check:()=>({current:device.id,now:serverTime}),launch:()=>({ok:true})}
 doc.hasFocus=()=>state.focused
 Object.defineProperty(doc,'hidden',{get:()=>!state.visible})
 Object.defineProperty(window.performance,'now',{value:()=>state.time})
 window.HTMLElement.prototype.scrollIntoView=()=>state.scrolls++
 const receiver=mountReceiver(root,{
  device,active:()=>state.active,open:u=>{
   if(state.blockOpen)throw new Error('Browser blocked navigation')
   state.opens.push(u)
  },
  notify:m=>state.notices.push(m),review:i=>state.reviews.push(i),requestPoll:()=>state.polls++,
  api:async(action,body)=>{
   if(action==='receiver'){assert.deepEqual(body,{});return state.check()}
   assert.equal(action,'launch')
   assert.deepEqual(Object.keys(body),['id'])
   state.claimed.push(body.id)
   return state.launch(body.id)
  }
 })
 t.after(()=>{receiver.stop();window.close()})
 state.start=async(auto=false)=>{
  get('auto').checked=auto
  get('start').click()
  await flush()
  state.time+=1000
 }
 return Object.assign(state,receiver)
}

test('Remote starts explicitly, defaults to tap, and preserves focus on duplicate polls',async t=>{
 const p=phone(t)
 const music=item()
 p.update([music],true)
 assert.equal(p.running(),false)
 assert.equal(p.get('auto').checked,false)
 assert.equal(p.root.querySelector('img'),null)
 await p.start()
 assert.equal(p.running(),true)
 assert.equal(p.get('stop').hidden,false)
 assert.equal(p.scrolls,1)
 assert.equal(p.polls,1)
 const all=[music,music,item({kind:'note',value:'Example'})]
 p.update(all,true)
 const button=p.get('open')
 button.focus()
 p.update(all,true)
 assert.equal(p.doc.activeElement,button)
 assert.equal(p.get('tasks').children.length,2)
 assert.deepEqual(p.claimed,[])
 p.get('review').click()
 assert.deepEqual(p.reviews,[all.at(-1)])
 button.click()
 button.click()
 await flush()
 assert.deepEqual(p.claimed,[music.id])
 assert.deepEqual(p.opens,['https://music.youtube.com/'])
 assert.equal(p.get('link').href,p.opens[0])
 assert.equal(p.polls,2)
 p.get('stop').click()
 assert.equal(p.get('link'),null)
 assert.equal(p.running(),false)
})

test('Unlinked, inactive and unfocused pages cannot start',async t=>{
 const p=phone(t)
 p.focused=false
 await p.start(true)
 assert.equal(p.running(),false)
 p.focused=true
 for(const response of [{current:crypto.randomUUID(),now:serverTime},{current:device.id,now:'today'},null]){
  p.check=()=>response
  await p.start(true)
  assert.equal(p.running(),false)
 }
 p.active=false
 await p.start(true)
 assert.equal(p.polls,0)
})

test('Only fresh, pending, correctly addressed media URLs can auto-open',async t=>{
 const p=phone(t)
 await p.start(true)
 p.time=65_000
 const malformed=[
  {id:'bad'},{deviceId:crypto.randomUUID()},{deviceId:undefined},{status:'received'},
  {status:'dismissed'},{kind:'constructor'},{value:'API key'},{value:null},
  {expires:serverTime+1000},{created:null},{created:serverTime+99_000},
  {expires:serverTime+1_900_000},{created:serverTime-100},{created:serverTime},
  {created:serverTime+5000},{kind:'note',value:'Review me'},{kind:'camera'},
  {kind:'web',value:'https://example.com'},{kind:'call',value:'+12025550180'}
 ].map(fields=>item({created:serverTime+64_000,...fields}))
 p.update(malformed,true)
 assert.deepEqual(p.claimed,[])
 p.get('review').click()
 assert.equal(p.reviews[0].kind,'note')
 for(const [kind,url] of [
  ['music','https://music.youtube.com/search?q='],
  ['youtube','https://www.youtube.com/results?search_query='],
  ['apple','https://music.apple.com/search?term=']
 ]){
  const task=item({kind,value:'https://example.org/?q=a&b=#123',created:serverTime+64_000,url:'https://example.org'})
  p.update([task],false)
  assert.ok(!p.claimed.includes(task.id))
  p.update([task],true)
  await flush()
  assert.equal(p.opens.at(-1),url+encodeURIComponent(task.value))
  assert.equal(p.get('link').href,p.opens.at(-1))
 }
 assert.equal(p.opens.length,3)
})

test('Simultaneous polls, including stale polls, launch a request only once',async t=>{
 const p=phone(t),deferred=Promise.withResolvers(),request=item()
 p.launch=()=>deferred.promise
 await p.start(true)
 for(let i=0;i<5;i++)p.update([request],true)
 assert.equal(p.get('link'),null)
 assert.deepEqual(p.opens,[])
 deferred.resolve({ok:true})
 await flush()
 p.update([request],true)
 assert.deepEqual(p.claimed,[request.id])
 assert.deepEqual(p.opens,['https://music.youtube.com/'])
})

test('A pending request from before activation is tap-only and keeps a safe fallback link',async t=>{
 const p=phone(t)
 await p.start(true)
 const older=item({created:serverTime-100})
 p.update([older],true)
 assert.deepEqual(p.claimed,[])
 p.blockOpen=true
 p.get('open').click()
 await flush()
 assert.deepEqual(p.claimed,[older.id])
 assert.deepEqual(p.opens,[])
 assert.equal(p.get('link').href,'https://music.youtube.com/')
})

test('Network loss or uncertain acknowledgement never retries automatically',async t=>{
 const p=phone(t),request=item()
 await p.start(true)
 p.launch=()=>{throw Error('Network failed')}
 p.update([request],true)
 await flush()
 p.update([request],true)
 assert.deepEqual(p.claimed,[request.id])
 assert.deepEqual(p.opens,[])
 assert.equal(p.get('link'),null)
 assert.equal(p.get('open').disabled,false)
 p.update([],false)
 assert.equal(p.get('open').disabled,true)
})

test('Two tabs need independent server acknowledgements, with no retry on conflict',async t=>{
 const a=phone(t),b=phone(t),request=item()
 b.launch=()=>({ok:false})
 for(const p of [a,b]){
  await p.start(true)
  p.update([request],true)
  await flush()
  p.update([request],true)
  assert.deepEqual(p.claimed,[request.id])
 }
 assert.equal(a.opens.length,1)
 assert.deepEqual(b.opens,[])
 assert.equal(b.get('link'),null)
 assert.equal(b.notices.length,1)
})

test('A stopped receiver ignores a late start even after restarting',async t=>{
 const p=phone(t),deferred=Promise.withResolvers()
 p.check=()=>deferred.promise
 await p.start(true)
 p.get('stop').click()
 assert.equal(p.get('auto').checked,false)
 p.check=()=>({current:device.id,now:serverTime})
 await p.start()
 deferred.resolve({current:device.id,now:serverTime})
 await flush()
 p.update([item()],true)
 assert.deepEqual(p.claimed,[])
 assert.equal(p.polls,1)
})

test('A late acknowledgement cannot revive stopped, hidden, locked or expired sessions',async t=>{
 for(const interrupt of [
  p=>p.get('stop').click(),p=>p.stop(),p=>{p.active=false},
  p=>{p.time=600_000},p=>{p.focused=false},
  p=>p.window.dispatchEvent(new p.window.Event('blur')),
  p=>p.window.dispatchEvent(new p.window.Event('pagehide')),
  p=>p.doc.dispatchEvent(new p.window.Event('freeze')),
  p=>{p.visible=false;p.doc.dispatchEvent(new p.window.Event('visibilitychange'));p.visible=true}
 ]){
  const p=phone(t),deferred=Promise.withResolvers()
  await p.start(true)
  p.launch=()=>deferred.promise
  p.update([item()],true)
  interrupt(p)
  deferred.resolve({ok:true})
  await flush()
  assert.equal(p.claimed.length,1)
  assert.equal(p.running(),false)
  assert.deepEqual(p.opens,[])
  assert.equal(p.get('link'),null)
 }
})

test('A delayed claim leaves a link but cannot auto-open or extend the session',async t=>{
 const p=phone(t),deferred=Promise.withResolvers(),request=item()
 p.launch=()=>deferred.promise
 await p.start(true)
 p.update([request],true)
 p.time=61_000
 deferred.resolve({ok:true})
 await flush()
 assert.deepEqual(p.opens,[])
 assert.equal(p.get('link').href,'https://music.youtube.com/')
 p.time=599_999
 p.update([request],true)
 assert.equal(p.running(),true)
 p.time+=1
 p.update([],true)
 assert.equal(p.running(),false)
 assert.equal(p.get('link'),null)
})
