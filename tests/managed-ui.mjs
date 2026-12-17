// Integrate the generated Sites response with the actual UI. Each simulated
// navigation gets a fresh page. The in-memory IndexedDB survives those visits.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {IDBFactory} from 'fake-indexeddb'
import {JSDOM, VirtualConsole} from 'jsdom'
import {accountSource} from '../scripts/public-account.mjs'

const site='https://pulse.example'
const alice='synthetic-profile-one', bob='synthetic-profile-two'
const first='Alpha test journal', second='Beta test journal'
const passphrase='test-only local passphrase'
const pin='572019'

test('managed account isolation, mandatory local gate, plan separation and session expiry',async t=>{
  const source=await accountSource()
  const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
  const errors=[], unexpected=[], calls=[], intervals=[]
  const storage=new IDBFactory()
  let user, page=0, w, checks=0, changeOnCheck=false
  const original=new Map()
  function bind(key,value) {
    if(!original.has(key))original.set(key,Object.getOwnPropertyDescriptor(globalThis,key))
    Object.defineProperty(globalThis,key,{value,configurable:true})
  }
  t.after(()=>{
    w?.close()
    for (const [k,v] of original) {
      if(v)Object.defineProperty(globalThis,k,v)
      else delete globalThis[k]
    }
  })
  bind('indexedDB',storage)
  // Manually tick the session check rather than waiting a minute.
  t.mock.method(globalThis,'setInterval',(fn,ms)=>{
    intervals.push({fn,ms})
    return intervals.length
  })
  const schedule=globalThis.setTimeout
  t.mock.method(globalThis,'setTimeout',(...args)=>schedule(...args).unref())

  function dispatch(path) {
    const headers=user?{'oai-authenticated-user-id':user}:{}
    return worker.fetch(new Request(site+path,{headers}))
  }
  async function fetchSession(path,options={}) {
    if(path==='https://api64.ipify.org/?format=json'&&options.credentials==='omit'){
      checks++
      if(changeOnCheck)user=bob
      return Response.json({ip:'8.8.8.8'})
    }
    if(path!=='/api/session'||options.body||(options.method??'GET')!=='GET'){
      unexpected.push('network')
      throw Error('Unexpected request')
    }
    calls.push(options)
    return dispatch(path)
  }
  const $=selector=>w.document.querySelector(selector)
  async function until(selector,condition=()=>true) {
    for(let i=0;i<250;i++) {
      const el=$(selector)
      if(el&&condition(el))return el
      await wait(20)
    }
    assert.fail('Timed out waiting for '+selector)
  }
  function tap(selector) {
    const el=$(selector)
    assert.ok(el&&!el.closest('[hidden]')&&!el.disabled,selector)
    el.click()
  }
  async function open(id,setup,expectExpiry=false) {
    w?.close()
    intervals.length=0
    user=id
    const html=await (await dispatch('/?open=account')).text()
    const virtualConsole=new VirtualConsole()
    virtualConsole.on('jsdomError',err=>errors.push(err.type))
    w=new JSDOM(html,{url:site+'/?open=account',pretendToBeVisual:true,virtualConsole}).window
    for(const k of ['window','document','history','location','navigator','localStorage','sessionStorage'])bind(k,w[k])
    bind('fetch',w.fetch=fetchSession)
    w.scrollTo=()=>{}
    assert.ok($('meta[name="pulse-static"]'))
    assert.match($('meta[name="pulse-account"]').content,/^[a-f0-9]{64}$/)
    await import('../www/app.js?managed-view='+ ++page)
    if(expectExpiry)return closed()
    await until('#gate #enter:enabled')
    assert.equal(!!$('#again'),setup)
    assert.equal($('#trust-device').checked,false)
    assert.ok($('nav').hidden&&!$('#cancel')&&!$('#command')&&!$('.task'))
    assert.equal($('#web-exit').getAttribute('href'),'/signout-with-chatgpt')
    assert.equal($('#web-exit').target,'_top')
    assert.ok(!w.document.body.textContent.includes(id))
  }
  function submit() {
    $('#phrase').value=passphrase
    $('#pin').value=pin
    if($('#again'))$('#again').value=pin
    $('#gate').requestSubmit()
  }
  async function unlock() {
    const before=calls.length
    submit()
    await until('.signed-web')
    assert.ok(calls.length>before)
    assert.equal($('#open-personal-chat').href,'https://chatgpt.com/')
    assert.equal($('#open-personal-chat').target,'_blank')
    assert.ok(!$('#planPanel')&&!$('#planIn')&&!$('#planUse')&&!$('#gate'))
    assert.ok(!$('nav').hidden)
  }
  async function save(value) {
    tap('#tab-home')
    tap('#note')
    $('#value').value=value
    tap('#prepare')
    await until('.task',el=>el.textContent===value)
  }
  function journal(value) {
    tap('#tab-clock')
    assert.equal(w.document.querySelectorAll('main .entry').length,value?1:0)
    if(value) {
      tap('#task0')
      assert.equal($('.task').textContent,value)
    }
  }
  async function closed() {
    await until('main a[href="/"]')
    assert.ok($('nav').hidden&&!$('#gate')&&!$('.task')&&!$('#iskraLog')&&!$('#command'))
    for(const entry of [first,second])assert.ok(!w.document.body.textContent.includes(entry))
  }

  await open(alice,true)
  await unlock()
  journal(null)
  await save(first)
  // A managed sign-in never enables native plan use, even after a stray
  // notification that looks like a connected native session.
  const state={signedIn:true,planEnabled:true,sessionId:crypto.randomUUID(),profileId:'a'.repeat(64)}
  w.PulseChatPlan={status:()=>JSON.stringify(state),send:()=>unexpected.push('native request')}
  w.dispatchEvent(new w.CustomEvent('pulse-plan',{detail:state}))
  tap('#tab-inbox')
  assert.ok(!$('#planUse')&&!$('#planIn'))
  tap('#device-talk')
  assert.ok($('#iskraUsage').hidden)
  $('#iskraText').value='Почему небо голубое?'
  $('#iskraAsk').requestSubmit()
  const log=await until('#iskraLog',el=>el.childElementCount>0)
  user=bob
  const heartbeat=intervals.find(({ms})=>ms===60000)
  assert.ok(heartbeat)
  await heartbeat.fn()
  await closed()
  assert.equal(log.textContent,'')

  // Same browser, passphrase and PIN. The two journals must still be distinct.
  await open(bob,true)
  await unlock()
  journal(null)
  await save(second)
  user=null
  w.dispatchEvent(new w.Event('pageshow'))
  await closed()

  await open(alice,false)
  await unlock()
  journal(first)
  Object.defineProperty(w.document,'hidden',{value:true,configurable:true})
  w.document.dispatchEvent(new w.Event('visibilitychange'))
  await until('#gate')
  assert.ok(!$('main .task')&&$('nav').hidden)
  user=bob
  Object.defineProperty(w.document,'hidden',{value:false,configurable:true})
  w.document.dispatchEvent(new w.Event('visibilitychange'))
  await closed()

  await open(bob,false)
  await unlock()
  journal(second)
  // Change account between initial HTML and submitting the local secrets.
  await open(alice,false)
  user=bob
  submit()
  await closed()
  await open(alice,false)
  tap('#trust-device')
  changeOnCheck=true
  submit()
  await closed()
  assert.equal(checks,1)
  changeOnCheck=false
  await open(alice,false)
  tap('#trust-device')
  await unlock()
  assert.equal(checks,2)
  changeOnCheck=true
  await open(alice,false,true)
  assert.equal(checks,3)
  assert.ok(calls.every(opts=>opts.credentials==='same-origin'&&opts.redirect==='error'&&opts.cache==='no-store'))
  assert.deepEqual(unexpected,[])
  assert.deepEqual(errors,[])
})
