import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {createVoice,rememberDictation,rememberChoice} from '../www/voice.js'
const {window}=new JSDOM('<meta name="pulse-static"><main></main>',{url:'https://example.test/sub/'})
globalThis.window=window
globalThis.document=window.document
const {mountDevice,readAccess,staticMode,mountInstall}=await import('../www/device.js')
const root=document.querySelector('main')
const tap=id=>document.getElementById(id).click()
const event=(type,detail)=>window.dispatchEvent(new window.CustomEvent(type,{detail}))

test('Static installation is local. No permission request on load or install tips',()=>{
  assert.equal(staticMode,true)
  const actions=[]
  mountInstall(root,id=>actions.push(id))
  assert.equal(root.querySelector('#web-install').hidden,true)
  assert.deepEqual(actions,[])
  tap('install-ready')
  assert.deepEqual(actions,['device'])
})
test('Android status only on request, test recording cannot run a phone command',async()=>{
  const actions=[]
  window.PulseAndroid={
    capabilities:()=>JSON.stringify({platform:'android',mic:'prompt',speech:'granted',call:true,contacts:true,settings:true,alarm:'granted'}),
    openSettings:()=>actions.push('settings')
  }
  const done=mountDevice(root,{voice:createVoice(window),go:name=>actions.push(name),listen:async()=>'позвони маме'})
  assert.deepEqual(actions,[])
  assert.match(document.getElementById('state-alarm').textContent,/Часы/)
  tap('try-mic')
  await Promise.resolve()
  assert.match(document.getElementById('device-result').textContent,/распознана/)
  assert.deepEqual(actions,[])
  tap('try-call')
  tap('try-contacts')
  tap('device-settings')
  assert.deepEqual(actions,['call','contact','settings'])
  done()
  delete window.PulseAndroid
})
test('iOS only requests a snapshot, never trusts event HTML and ignores late replies',()=>{
  const actions=[],snapshots=[]
  window.webkit={messageHandlers:{
    pickPhone:{postMessage(){actions.push('contacts')}},
    pulseCapabilities:{postMessage:body=>actions.push(body)},
    pulseSettings:{postMessage(){actions.push('settings')}}
  }}
  const done=readAccess(window,d=>snapshots.push(d))
  assert.deepEqual(actions,[{}])
  event('pulse-capabilities',{platform:'ios',mic:'denied',speech:'prompt',alarm:'<b>granted</b>',settings:'yes'})
  assert.deepEqual(snapshots[0],{platform:'ios',mic:'denied',speech:'prompt',alarm:'unknown',call:null,contacts:false,settings:false})
  done()
  event('pulse-capabilities',{platform:'ios',mic:'granted'})
  assert.equal(snapshots.length,1)
  delete window.webkit
})
test('Opt-in dictation can be revoked. OS refusal is final for a speech turn',async()=>{
  let prompted=0,id
  globalThis.confirm=()=>{prompted++;return false}
  window.PulseAndroid={listen:()=>{},listenTurn:x=>{id=x},stopListening:()=>{}}
  const voice=createVoice(window)
  assert.equal(rememberChoice(window),false)
  assert.equal(await voice.listen(),'')
  rememberDictation(true,window)
  voice.reset()
  const attempt=voice.listen()
  event('pulse-voice',{id,error:'denied',text:''})
  await assert.rejects(attempt,/микрофон/)
  assert.equal(prompted,1)
  rememberDictation(false,window)
  voice.reset()
  assert.equal(await voice.listen(),'')
  assert.equal(prompted,2)
  delete window.PulseAndroid
  delete globalThis.confirm
})
window.addEventListener('error',ev=>{throw ev.error})
