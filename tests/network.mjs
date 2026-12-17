import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,webcrypto} from 'node:crypto'
import {getEventListeners} from 'node:events'
import {networkTag} from '../www/network.js'

if(!globalThis.crypto)globalThis.crypto=webcrypto
const salt=Uint8Array.from({length:16},(_,i)=>i)
const v4='8.8.8.8',v6='2606:4700:abcd::1'
const expected=(value,seed=salt)=>createHash('sha256').update(seed).update(value).digest('hex')
const response=(body,options={})=>new Response(body,{
  headers:{'Content-Type':'application/json; charset=utf-8'},...options
})
const answer=ip=>response(JSON.stringify({ip}))
const tag=ip=>networkTag(salt,{fetcher:()=>answer(ip)})
const rejects=promise=>assert.rejects(promise,{message:'Network check unavailable'})
const reply=(host,id,ip)=>host.dispatchEvent(Object.assign(new Event('pulse-network'),{detail:{id,ip}}))

test('browser URL serialization adds a root path but never allows another host, path or redirect',async()=>{
  const fetcher=(target,redirected=false)=>url=>{
    const res=answer(v4)
    return Object.defineProperties(res,{
      url:{value:new Request(target||url).url},redirected:{value:redirected}
    })
  }
  assert.equal(await networkTag(salt,{fetcher:fetcher()}),expected(v4))
  for(const other of ['https://unrelated.invalid/?format=json','https://api64.ipify.org/other?format=json',
    'https://api64.ipify.org/?format=text']){
    await rejects(networkTag(salt,{fetcher:fetcher(other)}))
  }
  await rejects(networkTag(salt,{fetcher:fetcher(null,true)}))
})

test('fresh anonymous GET, canonical family and salt-specific local SHA-256',async()=>{
  const calls=[]
  const fetcher=(url,options)=>{
    calls.push({url,options})
    return answer(v4)
  }
  for(const seed of [salt,salt,salt.slice().reverse()]){
    const before=seed.slice()
    assert.equal(await networkTag(seed,{fetcher}),expected(v4,before))
    assert.deepEqual(seed,before)
  }
  assert.equal(calls.length,3)
  for(const {url,options} of calls){
    assert.equal(url,'https://api64.ipify.org/?format=json')
    const {signal,...rest}=options
    assert.ok(signal instanceof AbortSignal)
    assert.deepEqual(rest,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',
      redirect:'error',referrerPolicy:'no-referrer'})
  }
  assert.equal(await tag('2606:4700:ABCD:0000:0:0000:0000:0001'),expected(v6))
  assert.equal(await tag(v6),expected(v6))
  assert.equal(await tag('2606:0000:0:1:0:0:2:3'),expected('2606::1:0:0:2:3'))
})

test('no local, ambiguous, reserved, mapped or malformed address is accepted',async()=>{
  for(const invalid of [
    '',null,123,' 8.8.8.8','8.8.8.8\n','8.8.8.8:80','1.2.3','256.0.0.1','001.2.3.4',
    '0.0.0.1','10.1.1.1','127.0.0.1','100.64.1.1','100.127.255.255','169.254.1.1',
    '172.16.0.1','172.31.0.1','192.0.0.1','192.168.1.1','192.0.2.1','192.88.99.1',
    '198.18.1.1','198.19.1.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255',
    '::','::1','::ffff:808:808','::ffff:8.8.8.8','64:ff9b::1','fc00::1','fe80::1','ff02::1',
    '2001::1','2001:2::1','2001:db8::1','2002::1','3ffe::1','3fff:0::1',
    '2606::0::1','2606:1','2606::1%scope','[2606::1]','2606::1]/path'
  ])await rejects(tag(invalid))
})

test('reject HTTP, size, protocol, duplicate fields and transport failures without leaking details',async()=>{
  const json=JSON.stringify({ip:v4})
  for(const fetcher of [
    ()=>response(json,{status:503}),()=>response(json,{status:302}),
    ()=>response(json,{headers:{'Content-Type':'text/html'}}),
    ()=>response(json,{headers:{'Content-Type':'application/json','Content-Length':'999'}}),
    ()=>response(json.padEnd(257)),()=>response('{"ip":"x","ip":"'+v4+'"}'),
    ()=>response(JSON.stringify({ip:v4,extra:1})),()=>response('<html>'),
    ()=>{throw Error('private upstream details')}
  ])await rejects(networkTag(salt,{fetcher}))
  let calls=0
  const fetcher=()=>{calls++;return answer(v4)}
  await rejects(networkTag(salt.slice(0,15),{fetcher}))
  const controller=new AbortController()
  controller.abort()
  await rejects(networkTag(salt,{fetcher,signal:controller.signal}))
  assert.equal(calls,0)
})

test('native checks correlate UUIDs, validate independently and never fall back to fetch',async()=>{
  const host=new EventTarget()
  const ids=[]
  host.PulseChatPlan={checkNetwork(id){ids.push(id)}}
  let fetched=false
  const options={host,fetcher:()=>{fetched=true;return answer(v4)}}
  const a=networkTag(salt,options),b=networkTag(salt,options)
  assert.equal(ids.length,2)
  assert.notEqual(ids[0],ids[1])
  for(const id of ids)assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  reply(host,'stale','')
  reply(host,ids[1],v6.toUpperCase())
  reply(host,ids[0],v4)
  assert.equal(await a,expected(v4))
  assert.equal(await b,expected(v6))
  for(const bad of ['',null,'127.0.0.1','::1','8.8.8.8\n']){
    const pending=networkTag(salt,options)
    reply(host,ids.at(-1),bad)
    await rejects(pending)
  }
  assert.equal(getEventListeners(host,'pulse-network').length,0)
  host.PulseChatPlan={checkNetwork(){throw Error('private native error')}}
  await rejects(networkTag(salt,options))
  assert.equal(getEventListeners(host,'pulse-network').length,0)
  for(const offline of [{PulseChatPlan:{}},{PulseAndroid:{}},{webkit:{messageHandlers:{pickPhone:{}}}}]){
    await rejects(networkTag(salt,{...options,host:offline}))
  }
  assert.equal(fetched,false)
})

test('native and web checks stop after seven seconds or on abort even without a response',async t=>{
  let timeout,delay
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timeout=fn;delay=ms})
  const host=new EventTarget()
  host.PulseChatPlan={checkNetwork(){}}
  for(const native of [true,false]){
    for(const cancel of [true,false]){
      const controller=new AbortController()
      let transport
      const fetcher=(_,opts)=>{transport=opts.signal;return new Promise(()=>{})}
      const pending=networkTag(salt,{host:native?host:{},signal:controller.signal,fetcher})
      assert.equal(delay,7000)
      if(cancel)controller.abort()
      else timeout()
      await rejects(pending)
      assert.equal(getEventListeners(host,'pulse-network').length,0)
      assert.equal(getEventListeners(controller.signal,'abort').length,0)
      if(!native)assert.ok(transport.aborted)
    }
  }
})
