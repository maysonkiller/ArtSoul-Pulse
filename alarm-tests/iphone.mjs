import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {alarmFromLink,anchorAlarm,resolveAlarm,mountAlarm,shortcutFor} from '../www/alarm.js'
import {interpret,uuid7} from '../www/core.js'

process.env.TZ='Europe/Warsaw'
const local=(day,h,m=0,s=0)=>new Date(2026,11,day,h,m,s)
const at=+local(18,5)

function view(ctx,now,kit=true){
  ctx.mock.timers.enable({apis:['Date','setTimeout'],now:+now})
  const dom=new JSDOM('<main></main>',{url:'https://pulse.test/'})
  globalThis.window=dom.window
  globalThis.document=window.document
  const get=id=>document.getElementById(id)
  const calls=[],spoken=[]
  Object.defineProperty(window.navigator,'userAgent',{value:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'})
  if(kit){
    window.PulseIOSAlarmKit=true
    window.webkit={messageHandlers:{
      pulseSetAlarm:{postMessage:req=>calls.push(req)},
      pulseShowAlarms:{postMessage:()=>calls.push('list')}
    }}
  }
  const fire=(detail,name='pulse-alarm')=>window.dispatchEvent(new window.CustomEvent(name,{detail}))
  const screens=[]
  const mount=value=>{
    const clean=mountAlarm(document.querySelector('main'),value,{back(){},notify(){},say:text=>spoken.push(text),requestID:uuid7})
    screens.push(clean)
    return clean
  }
  ctx.after(()=>{
    for(const clean of screens)clean()
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {calls,get,fire,mount,spoken}
}
test('A dated link is a preview and never rolls an expired date forward',()=>{
 const link=q=>alarmFromLink(new URLSearchParams(q))
 assert.equal(link('date=2026-12-18&time=05%3A00'),'2026-12-18 05:00')
 assert.equal(link('open=alarm'),'')
 for(const q of ['date=2026-12-18','time=05:00','date=2026-12-18&time=5:00','date=2026-12-18&time=00:00&time=09:00','date=2026-02-29&time=05:00','date=2026-02-28&time=05:00%0A'])assert.equal(link(q),null)
 const value=anchorAlarm('tomorrow 05:00',+local(17,23,59,59))
 assert.equal(value,'2026-12-18 05:00')
 assert.equal(+resolveAlarm(value,local(18,0)).target,at)
 assert.throws(()=>resolveAlarm(value,local(18,5)))
 assert.equal(anchorAlarm('+15',+local(17,23)),'+15')
})
test('actual tomorrow even at 04:55, one native request, success only for matching ID and time',ctx=>{
 const {calls,get,fire,mount,spoken}=view(ctx,local(17,4,55))
 const screen=mount(interpret('Поставь будильник на 5 утра на завтра').value)
 assert.match(get('sleep-date').textContent,/18 декабря 2026.*05:00/)
 assert.match(spoken[0],/18 декабря 2026/)
 assert.equal(get('sleep-time').textContent,'24:05:00')
 assert.deepEqual(calls,[])
 assert.equal(get('alarm-set').disabled,false)
 get('alarm-set').click()
 const req=calls[0]
 assert.equal(req.at,at)
 assert.match(req.id,/^[a-f\d-]{36}$/)
 screen.requestReview()
 assert.equal(calls.length,1)
 fire({...req,at:at-86400000,status:'scheduled'})
 fire({...req,id:'other',status:'scheduled'})
 assert.doesNotMatch(get('alarm-state').textContent,/подтвердила/)
 fire({...req,status:'scheduled'})
 assert.match(get('alarm-state').textContent,/подтвердила/)
 assert.ok(get('alarm-set').disabled)
 get('alarm-list').click()
 assert.deepEqual(calls,[req,'list'])
 fire({at},'pulse-alarm-removed')
 assert.equal(get('alarm-set').disabled,false)
 assert.match(get('alarm-state').textContent,/отменён/)
})
test('denial, timeout, cancellation, stale response and closing cannot fake a successful alarm',ctx=>{
 const {calls,get,fire,mount}=view(ctx,local(17,23,59,58))
 const clean=mount('tomorrow 05:00')
 for(const status of ['denied','cancelled','failed','stale']){
  get('alarm-set').click()
  fire({...calls.at(-1),status})
  assert.equal(get('alarm-set').disabled,false)
  assert.doesNotMatch(get('alarm-state').textContent,/подтвердила/)
 }
 ctx.mock.timers.tick(3000)
 assert.equal(get('sleep-time').textContent,'04:59:59')
 assert.match(get('sleep-date').textContent,/Сегодня, 18 декабря 2026/)
 assert.equal(get('alarm-day').value,'today ')
 get('alarm-set').click()
 ctx.mock.timers.tick(90500)
 assert.match(get('alarm-state').textContent,/Нет подтверждения/)
 clean()
 mount('2026-12-18 05:00')
 fire({...calls.at(-1),status:'scheduled'})
 assert.doesNotMatch(get('alarm-state').textContent,/подтвердила/)
})
test('fixed day preserved on edits and deliberate date selection',ctx=>{
 const {get,mount,calls}=view(ctx,local(17,21,30))
 mount('2026-12-18 05:00')
 assert.equal(get('sleep-time').textContent,'07:30:00')
 assert.equal(get('alarm-calendar').value,'2026-12-18')
 get('alarm-time').value='23:30'
 get('alarm-time').oninput()
 assert.equal(get('sleep-time').textContent,'26:00:00')
 get('alarm-calendar').value='2026-12-17'
 get('alarm-calendar').onchange()
 assert.equal(get('sleep-time').textContent,'02:00:00')
 assert.deepEqual(calls,[])
})
test('Safari only offers a reviewed handoff for the next unambiguous time',ctx=>{
 const {get,mount,calls}=view(ctx,local(17,4,55),false)
 mount('tomorrow 05:00')
 assert.ok(get('alarm-set').disabled)
 assert.ok(!get('shortcut-setup').hidden)
 assert.equal(shortcutFor(local(18,5),local(17,4,55)),'')
 assert.equal(shortcutFor(local(18,5),local(18,4,59,30)),'')
 assert.equal(shortcutFor(local(18,5),local(17,21,30)),'shortcuts://run-shortcut?name=Pulse%20Alarm&input=text&text=05%3A00')
 assert.equal(shortcutFor(new Date(2026,9,25,2,30),new Date(2026,9,24,22)),'')
 get('alarm-day').value='today '
 get('alarm-day').onchange()
 assert.ok(!get('alarm-set').disabled)
 window.confirm=()=>false
 get('alarm-set').click()
 assert.deepEqual(calls,[])
 assert.equal(window.location.href,'https://pulse.test/')
 assert.match(get('alarm-state').textContent,/ещё не установлен/)
})
