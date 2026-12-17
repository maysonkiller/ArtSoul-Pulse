import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {anchorAlarm, handoffAlarm, mountAlarm, mountScheduled, parseAlarm, resolveAlarm} from '../www/alarm.js'

process.env.TZ='Europe/Warsaw'
const local=(day,h,m=0,s=0)=>new Date(2026,11,day,h,m,s)
const now=local(17,21,30)
const wake=+local(18,5)
const request={day:'tomorrow',time:'05:00'}

test('Dot and Pulse phrasing keeps the alarm time and refuses negation or extra commands',()=>{
  for(const sentence of [
    'Дот, через пульсу поставь будильник на 5 утра на завтра',
    'Поставь через Pulse будильник на 5 утра на завтра',
    'Точка, через Пульс на моём айфоне поставь будильник на завтра на 5 утра',
    'Поставь будильник на моём айфоне на 5 утра на завтра через Пульс',
    'Hey Dot, set an alarm on my iPhone for 5 am tomorrow via Pulse',
    'Through the Pulse app wake me up at 5 am tomorrow'
  ])assert.deepEqual(parseAlarm(sentence),{kind:'alarm',value:'tomorrow 05:00'},sentence)
  for(const sentence of [
    'Дот, не ставь через Pulse будильник на 5 утра',
    'Do not set an alarm on my iPhone at 5 am',
    'Заметка, поставь будильник на моём айфоне в 5 утра'
  ])assert.equal(parseAlarm(sentence),null,sentence)
  assert.throws(()=>parseAlarm('Дот, поставь будильник на 5 утра через Pulse и отправь сообщение'))
})

test('a chat handoff fixes the local date without converting a past today to tomorrow',()=>{
  assert.equal(handoffAlarm(request,now),'2026-12-18 05:00')
  assert.equal(handoffAlarm(request,local(17,4)),'2026-12-18 05:00')
  assert.equal(handoffAlarm(request,local(31,23,59)),'2027-01-01 05:00')
  assert.equal(handoffAlarm({...request,day:'next'},local(17,4)),'2026-12-17 05:00')
  assert.equal(handoffAlarm({...request,day:'next'},local(17,5)),'2026-12-18 05:00')
  assert.equal(handoffAlarm({...request,day:'today'},local(17,4)),'2026-12-17 05:00')
  assert.equal(handoffAlarm({...request,day:'today'},local(17,5)),null)
  assert.equal(handoffAlarm({...request,time:'02:30'},new Date(2026,2,28,21)),null)
  for(const payload of [null, [],{time:'05:00'},{...request,action:'set'},{...request,day:'yesterday'},
    ...['5:00','00:60','24:00', '05:00\n','+30', ['05:00'],null].map(time=>({...request,time}))]){
    assert.equal(handoffAlarm(payload,now),null)
  }
})

function fixture(ctx){
  ctx.mock.timers.enable({apis:['Date','setTimeout'],now:+now})
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true,url:'https://pulse.example/'})
  globalThis.window=dom.window
  globalThis.document=window.document
  const root=document.querySelector('main'),calls=[],reads=[],said=[],cleanup=[]
  const get=id=>document.getElementById(id)
  const emit=(type,detail)=>window.dispatchEvent(new window.CustomEvent(type,{detail}))
  const snapshot=(alarms,req=reads.at(-1))=>emit('pulse-alarm-status',{...req,status:'ok',alarms})
  const hidden=value=>{
    Object.defineProperty(document,'hidden',{value,configurable:true})
    document.dispatchEvent(new window.Event('visibilitychange'))
  }
  const kit=()=>{
    window.PulseIOSAlarmKit=true
    window.webkit={messageHandlers:{
      pulseAlarmStatus:{postMessage:req=>reads.push(req)},
      pulseSetAlarm:{postMessage:req=>calls.push(req)},
      pulseShowAlarms:{postMessage:()=>calls.push('list')}
    }}
  }
  const preview=(options={})=>{
    const close=mountAlarm(root,handoffAlarm(request,now),{back(){},notify(){},say:text=>said.push(text),...options})
    cleanup.push(close)
    return close
  }
  const home=()=>{
    const close=mountScheduled(root)
    cleanup.push(close)
    return close
  }
  ctx.after(()=>{
    for(const close of cleanup)close()
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {root,calls,reads,kit,preview,home,get,snapshot,emit,hidden,said}
}

test('a verified receipt uses the actual confirmation instant and ignores an older empty snapshot',ctx=>{
  const {kit,preview,get,snapshot,calls,emit,said}=fixture(ctx)
  kit()
  preview()
  assert.equal(get('wake-receipt').hidden,true)
  assert.equal(calls.length,0)
  get('alarm-set').click()
  assert.equal(calls[0].at,wake)
  ctx.mock.timers.tick(2000)
  emit('pulse-alarm',{...calls[0],status:'scheduled'})
  snapshot([])
  assert.equal(get('wake-receipt').hidden,false)
  assert.equal(get('wake-target').textContent,'05:00')
  assert.match(get('sleep-date').textContent,/Завтра, 18 декабря 2026/)
  assert.equal(get('sleep-time').textContent,'07:29:58')
  assert.match(said.at(-1),/На сон осталось 7 часов 29 минут 58 секунд/)
  ctx.mock.timers.tick(1000)
  assert.equal(get('sleep-time').textContent,'07:29:57')
  emit('pulse-alarm-removed',{at:wake})
  assert.equal(get('wake-receipt').hidden,true)
  assert.equal(get('wake-target').textContent,'')
  assert.equal(get('alarm-set').disabled,false)
})

test('a queued duration or next occurrence stays attached to the original message time',()=>{
  const at=anchorAlarm('+15',+local(17,23,55,1))
  assert.equal(at,'2026-12-18 00:11')
  assert.equal(+resolveAlarm(at,local(18,0,9)).target,+local(18,0,11))
  assert.throws(()=>resolveAlarm(at,local(18,0,11)))
  const nearest=anchorAlarm('21:31',+now)
  assert.equal(nearest,'2026-12-17 21:31')
  assert.throws(()=>resolveAlarm(nearest,local(17,21,32)))
  assert.equal(anchorAlarm('+120',+new Date(2026,2,29,1,30)),'2026-03-29 04:30')
  assert.throws(()=>anchorAlarm('+12',null))
})

test('browser transfers the edited time only on tap and refuses past or distant dates',ctx=>{
  const {preview,get,calls}=fixture(ctx)
  preview({openInstalled:payload=>calls.push(payload)})
  const button=get('alarm-installed')
  assert.ok(!button.hidden)
  assert.equal(calls.length,0)
  get('alarm-time').value='22:40'
  get('alarm-time').oninput()
  get('alarm-calendar').value='2026-12-17'
  get('alarm-calendar').onchange()
  button.click()
  assert.deepEqual(calls,[{day:'today',time:'22:40'}])
  assert.match(get('alarm-state').textContent,/Браузер не видит результат/)
  for(const date of ['2026-12-19','2026-12-16']){
    get('alarm-calendar').value=date
    get('alarm-calendar').onchange()
    assert.ok(button.hidden)
    button.click()
  }
  assert.equal(calls.length,1)
})

test('a restored alarm must exactly match the system snapshot, and a failed recheck clears the receipt',ctx=>{
  const {kit,preview,get,snapshot,calls,reads,emit,hidden}=fixture(ctx)
  kit()
  preview()
  snapshot([wake],{id:'wrong'})
  assert.ok(get('wake-receipt').hidden)
  snapshot([wake])
  assert.ok(!get('wake-receipt').hidden)
  get('alarm-set').click()
  assert.equal(calls.length,0)
  hidden(true)
  hidden(false)
  emit('pulse-alarm-status',{...reads.at(-1),status:'unavailable'})
  assert.ok(get('wake-receipt').hidden)
  assert.match(get('alarm-state').textContent,/Нет подтверждения/)
  assert.ok(!get('alarm-set').disabled)
})

test('home shows only a current, validated system result and advances on cancellation and expiry',ctx=>{
  const {kit,home,root,reads,calls,emit,snapshot,hidden}=fixture(ctx)
  kit()
  const stop=home()
  assert.equal(root.hidden,true)
  snapshot([+local(17,21,32),+local(17,21,31),+local(17,21)])
  assert.equal(root.hidden,false)
  assert.equal(root.querySelector('strong').textContent,'21:31')
  assert.equal(root.querySelector('[role=timer]').textContent,'00:01:00')
  assert.match(stop.read(),/осталось 1 минута/)
  ctx.mock.timers.tick(1000)
  assert.equal(root.querySelector('[role=timer]').textContent,'00:00:59')
  root.querySelector('button').click()
  assert.deepEqual(calls,['list'])
  emit('pulse-alarm-removed',{at:+local(17,21,31)})
  assert.equal(root.querySelector('strong').textContent,'21:32')
  ctx.mock.timers.tick(59000)
  snapshot([+local(17,21,32)])
  ctx.mock.timers.tick(60000)
  assert.equal(root.hidden,true)
  snapshot([wake])
  assert.equal(root.hidden,false)
  hidden(true)
  assert.equal(root.textContent,'')
  assert.equal(stop.read(),'')
  hidden(false)
  snapshot([String(wake)])
  assert.equal(root.hidden,true)
  ctx.mock.timers.tick(60000)
  const total=reads.length
  stop()
  snapshot([wake])
  ctx.mock.timers.tick(60000)
  assert.equal(root.textContent,'')
  assert.equal(reads.length,total)
})

test('neither a browser preview nor an Android Clock request counts as a scheduled alarm',ctx=>{
  const {preview,home,get,calls,reads,root,emit}=fixture(ctx)
  home()()
  assert.ok(root.hidden)
  root.hidden=false
  const close=preview()
  assert.ok(get('wake-receipt').hidden)
  assert.ok(get('alarm-set').hidden)
  close()
  window.PulseAndroid={setAlarm:(...args)=>calls.push(args)}
  preview()
  assert.equal(calls.length,0)
  get('alarm-set').click()
  assert.deepEqual(calls,[[5,0,wake]])
  emit('pulse-alarm',{at:wake,status:'scheduled'})
  assert.equal(reads.length,0)
  assert.ok(get('wake-receipt').hidden)
  assert.match(get('alarm-state').textContent,/не подтверждена/)
  assert.ok(!get('alarm-state').classList.contains('success'))
  ctx.mock.timers.tick(4000)
  assert.equal(get('sleep-time').textContent,'07:29:56')
})
