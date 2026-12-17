import test from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {anchorAlarm, mountAlarm} from '../www/alarm.js'
import {appURL} from '../www/handoff.js'

process.env.TZ='Europe/Warsaw'
const local=(day,h,m=0,s=0)=>+new Date(2026,11,day,h,m,s)
const android='Mozilla/5.0 (Linux; Android 15) Chrome/133.0 Mobile'
const ios='Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15'

function fixture(t,ua,now=local(17,21,30)){
  t.mock.timers.enable({apis:['Date','setTimeout'],now})
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true,url:'https://pulse.example/'})
  globalThis.window=dom.window
  globalThis.document=window.document
  Object.defineProperty(window.navigator,'userAgent',{value:ua})
  const get=id=>document.getElementById(id)
  let stop
  const events=[]
  const show=(extra={},value=anchorAlarm('tomorrow 05:00',now))=>{
    stop?.()
    stop=mountAlarm(document.querySelector('main'),value,{
      back(){},notify(){},
      linked:async at=>events.push(['verify',at]),
      received:async()=>{events.push('received')},
      openInstalled:data=>events.push(appURL(data)),
      openShortcut:url=>events.push(url),
      ...extra
    })
    return stop
  }
  t.after(()=>{
    stop?.()
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {get,show,events}
}

test('Android browser claims the task before opening an edited alarm in the APK, never via an iPhone ticket',async t=>{
  const {get,show,events}=fixture(t,android)
  show()
  assert.equal(get('alarm-linked'),null)
  assert.ok(get('shortcut-options').hidden)
  const button=get('alarm-installed')
  assert.ok(!button.hidden)
  assert.deepEqual(events,[])
  get('alarm-time').value='05:15'
  get('alarm-time').oninput()
  await button.onclick()
  assert.deepEqual(events,['received','artsoulpulse://alarm?time=05%3A15&day=tomorrow'])
  assert.ok(get('wake-receipt').hidden)
  assert.equal(get('sleep-time').textContent,'07:45:00')
  assert.match(get('alarm-state').textContent,/Браузер не видит результат/)
})

test('a blocked gesture permits one-tap Android retry without a replayed claim or day rollover',async t=>{
  const {get,show,events}=fixture(t,android,local(17,23,59,58))
  const activation={isActive:false}
  Object.defineProperty(window.navigator,'userActivation',{value:activation})
  show()
  const button=get('alarm-installed')
  await button.onclick()
  assert.deepEqual(events,['received'])
  t.mock.timers.tick(5000)
  activation.isActive=true
  await button.onclick()
  assert.deepEqual(events,['received','artsoulpulse://alarm?time=05%3A00&day=today'])
})

test('rejected, stale and closed requests cannot hand off, even after a delayed response',async t=>{
  const {get,show,events}=fixture(t,android)
  show({received:async()=>{throw Error('offline')}})
  await get('alarm-installed').onclick()
  assert.match(get('alarm-state').textContent,/Не удалось принять/)
  const waiting=Promise.withResolvers()
  const stop=show({received:()=>waiting.promise})
  const pending=get('alarm-installed').onclick()
  assert.equal(get('alarm-installed').disabled,true)
  stop()
  waiting.resolve()
  await pending
  for(const date of ['2026-12-17 19:00','2026-12-19 05:00']){
    show({},date)
    assert.ok(get('alarm-installed').hidden)
    await get('alarm-installed').onclick()
  }
  assert.deepEqual(events,[])
})

test('Android APK opens Clock separately from transmitting a new alarm',t=>{
  const {get,show,events}=fixture(t,android)
  window.PulseAndroid={
    showAlarms:()=>events.push('clock'),
    setAlarm:(h,m,at)=>events.push([h,m,at])
  }
  show()
  assert.ok(!get('alarm-list').hidden)
  assert.ok(get('alarm-installed').hidden)
  get('alarm-list').click()
  assert.deepEqual(events,['clock'])
  get('alarm-set').click()
  assert.deepEqual(events,['clock',[5,0,local(18,5)]])
  assert.ok(get('wake-receipt').hidden)
  show({},'2026-12-19 05:00')
  get('alarm-set').click()
  assert.equal(events.at(-1),'clock')
})

test('iPhone with a task uses an exact verification ticket while time-only shortcuts reject the wrong day',async t=>{
  const {get,show,events}=fixture(t,ios,local(17,4,55))
  show()
  assert.ok(get('alarm-installed').hidden)
  assert.ok(get('shortcut-ready').disabled)
  assert.ok(!get('alarm-linked').disabled)
  assert.deepEqual(events,[])
  await get('alarm-linked').onclick()
  assert.deepEqual(events,[['verify',local(18,5)]])
  assert.ok(get('wake-receipt').hidden)
})

test('a manual iPhone shortcut claims the task then passes only HH:mm without a signed result',async t=>{
  const {get,show,events}=fixture(t,ios)
  show()
  await get('shortcut-ready').onclick()
  assert.deepEqual(events,['received','shortcuts://run-shortcut?name=Pulse%20Alarm&input=text&text=05%3A00'])
  assert.ok(get('wake-receipt').hidden)
  assert.ok(get('alarm-linked').disabled)
  get('alarm-linked').click()
  assert.equal(events.length,2)
})

test('the iPhone browser without a queue request opens the local app preview with no ticket',async t=>{
  const {get,show,events}=fixture(t,ios)
  show({linked:null,received:null})
  assert.equal(get('alarm-linked'),null)
  assert.ok(!get('alarm-installed').hidden)
  await get('alarm-installed').onclick()
  assert.deepEqual(events,['artsoulpulse://alarm?time=05%3A00&day=tomorrow'])
  assert.ok(get('wake-receipt').hidden)
})
