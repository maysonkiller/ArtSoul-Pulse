import test from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {mountMicTest} from '../www/mic-test.js'

function setup(t, request) {
  const {window:w} = new JSDOM('<main></main>',{pretendToBeVisual:true})
  const d = w.document, root = d.querySelector('main')
  const el = key => d.querySelector('#mic' + key)
  const log = [], timers = new Map(), blobs = []
  const stream = {getTracks:() => [{stop(){ log.push('release') }}]}
  w.setTimeout = (fn, delay) => { timers.set(delay,fn); return delay }
  w.clearTimeout = id => timers.delete(id)
  w.setInterval = w.setTimeout
  w.clearInterval = w.clearTimeout
  w.navigator.mediaDevices = {getUserMedia(args){
    assert.deepEqual(args,{audio:true})
    log.push('request')
    return request ? request() : stream
  }}
  w.MediaRecorder = class {
    constructor(input) { assert.equal(input,stream) }
    start() { this.state = 'recording'; log.push('record') }
    stop() {
      this.state = 'inactive'
      log.push('stop')
      this.ondataavailable?.({data:new w.Blob(['audio'],{type:'audio/mp4'})})
      this.onstop?.()
    }
  }
  w.URL.createObjectURL = blob => { blobs.push(blob); return 'blob:sample' }
  w.URL.revokeObjectURL = url => log.push('revoke '+url)
  w.HTMLMediaElement.prototype.play = async function(){log.push('play')}
  w.HTMLMediaElement.prototype.pause = function(){log.push('pause')}
  w.HTMLMediaElement.prototype.load = function(){}
  const dispose = mountMicTest(root,{beforeStart(){log.push('reset')}})
  t.after(() => { dispose(); w.close() })
  const hide = () => {
    Object.defineProperty(d,'hidden',{value:true, configurable:true})
    d.dispatchEvent(new w.Event('visibilitychange'))
  }
  return {el,log,stream,timers,blobs,dispose,w,hide,root}
}

test('permission only after tap, automatic stop after 5 s, local playback and erase',async t=>{
  const {el,log,timers,blobs,root} = setup(t)
  assert.deepEqual(log,[])
  await el('Record').onclick()
  assert.deepEqual(log,['reset','request','record'])
  assert.match(el('Elapsed').textContent,/5/)
  timers.get(5000)()
  assert.equal(timers.size,0)
  assert.deepEqual(log.slice(-2),['stop','release'])
  assert.equal(blobs[0].type,'audio/mp4')
  assert.equal(el('Play').hidden,false)
  await el('Play').onclick()
  el('Erase').click()
  assert.deepEqual(log.slice(-3),['play','pause','revoke blob:sample'])
  assert.equal(root.querySelector('audio'),null)
  assert.equal(el('Record').hidden,false)
})

test('manual stop, hidden clip removal and repeated cleanup',async t=>{
  const {el,hide,log,dispose,root} = setup(t)
  await el('Record').onclick()
  el('Stop').click()
  assert.equal(el('Play').hidden,false)
  hide()
  assert.equal(el('Play').hidden,true)
  dispose()
  dispose()
  assert.equal(log.filter(v=>v.startsWith('revoke')).length,1)
  assert.equal(root.childElementCount,0)
})

test('tab hiding or leaving while recording discards audio without creating a URL',async t=>{
  for (const action of ['hide','dispose','reset']) {
    const {el,hide,log,dispose,timers,blobs} = setup(t)
    await el('Record').onclick()
    const actions = {hide,dispose,reset:dispose.reset}
    actions[action]()
    assert.equal(timers.size,0)
    assert.deepEqual(log.slice(-2),['stop','release'])
    assert.equal(blobs.length,0)
  }
})

test('late permission releases the microphone even after cleanup',async t=>{
  const {promise,resolve} = Promise.withResolvers()
  const {el,log,stream,dispose} = setup(t,()=>promise)
  const pending = el('Record').onclick()
  dispose()
  resolve(stream)
  await pending
  assert.deepEqual(log,['reset','request','release'])
})

test('a late first request cannot replace a newer recording',async t=>{
  const first = Promise.withResolvers()
  let requests = 0, released = 0
  const {el,stream,blobs,log} = setup(t,()=> ++requests === 1 ? first.promise : stream)
  const pending = el('Record').onclick()
  el('Stop').click()
  await el('Record').onclick()
  first.resolve({getTracks:() => [{stop(){released++}}]})
  await pending
  assert.equal(released,1)
  assert.equal(log.at(-1),'record')
  el('Stop').click()
  assert.equal(blobs.length,1)
})

test('detaching the panel cancels late permission without erasing the next screen',async t=>{
  const {promise,resolve} = Promise.withResolvers()
  const {el,root,stream,dispose,log} = setup(t,()=>promise)
  const pending = el('Record').onclick()
  root.textContent = 'New page'
  resolve(stream)
  await pending
  dispose()
  assert.equal(root.textContent,'New page')
  assert.equal(log.at(-1),'release')
})

test('permission refusal and unsupported recorder keep raw errors private',async t=>{
  const {el,w,log} = setup(t,()=>{throw new DOMException('unsafe detail','NotAllowedError')})
  await el('Record').onclick()
  assert.match(el('State').textContent,/микрофон|microphone/i)
  assert.doesNotMatch(el('State').textContent,/unsafe detail/)
  assert.equal(el('Record').hidden,false)
  delete w.MediaRecorder
  await el('Record').onclick()
  assert.match(el('State').textContent,/Safari/)
  assert.deepEqual(log,['reset','request'])
})

test('Web Audio probe caps PCM at 5 seconds and discards an interrupted turn', async t=>{
  const {el,w,blobs,log,hide,timers} = setup(t)
  delete w.MediaRecorder
  let node
  w.AudioContext=class {
    sampleRate=16000
    async resume(){}
    async close(){}
    createMediaStreamSource(){return {connect(){},disconnect(){}}}
    createScriptProcessor(){return node={connect(){},disconnect(){}}}
  }
  const sound=()=>node.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(81000).fill(.25)}})
  await el('Record').onclick()
  sound()
  timers.get(5000)()
  assert.equal(blobs[0].type,'audio/wav')
  assert.equal(blobs[0].size,160044)
  assert.equal(node.onaudioprocess,null)
  el('Erase').click()
  await el('Record').onclick()
  sound()
  hide()
  assert.equal(node.onaudioprocess,null)
  assert.equal(blobs.length,1)
  assert.equal(log.filter(v=>v==='release').length,2)
})
