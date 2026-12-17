import {JSDOM} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'
import {readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {makeDB} from '../tests/db.mjs'
import worker from '../dist/server/index.js'
const origin='https://pulse.example'
const DB=makeDB()
const dom=new JSDOM(readFileSync('www/index.html','utf-8'),{pretendToBeVisual:true,url:origin+'/?open=music'})
const {window}=dom
for(const key of ['window','document','history','location','localStorage','navigator']){
 Object.defineProperty(globalThis,key,{value:window[key],configurable:true})
}
window.scrollTo=()=>{}
globalThis.indexedDB=indexedDB
globalThis.confirm=()=>true
const request=(url,options={})=>{
 let headers=new Headers(options.headers)
 headers.set('oai-authenticated-user-id','mock-user')
 return worker.fetch(new Request(new URL(url,origin),{...options,headers}),{DB,TRUSTED_INGRESS:true})
}
globalThis.fetch=request
const $=s=>document.querySelector(s)
const tap=async id=>{assert.ok($('#'+id),id);$('#'+id).click();await wait(22)}
const until=async s=>{for(let n=0;n<100;n++){if($(s))return;await wait(40)};throw Error(s+' missing '+$('main').textContent.slice(0,200)+' / '+$('#toast').textContent)}
const submit=(phrase,pin)=>{
 $('#phrase').value=phrase
 $('#pin').value=pin
 if($('#again'))$('#again').value=pin
 $('#gate').requestSubmit()
}
const cmd=async text=>{$('#command').value=text;$('#commandbox').requestSubmit();await wait(25)}
await import('../www/app.js')
await until('#prepare')
assert.equal($('h1').textContent,'YouTube Music')
await tap('prepare')
await tap('allow')
assert.equal($('#open').href,'https://music.youtube.com/')
await tap('tab-home')
assert.equal(document.querySelectorAll('.action').length,21)
assert.ok(!document.querySelector('path[d="undefined"]'))
for(const id of ['video','photo','camera','audio','contact','call','x','web','music','email','sms','apple','maps','note','form','telegram','podcast','wiki','translate','weather','youtube']){
 await tap(id)
 assert.ok($('main h1'),id)
 await tap('tab-home')
}
await cmd('Искра, открой журнал')
assert.ok($('main').textContent.includes('Проверьте итог'))
await tap('tab-inbox')
await tap('protect')
submit('synthetic testing only','884421')
await until('#queue')
const rpc=async(name,args)=>(await request('/mcp',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})).json()
let result=await rpc('pulse_prepare',{kind:'x',value:'Я проверяю Pulse'})
assert.ok(!result.result.isError)
await tap('refresh')
await until('.entry')
$('.entry').click()
await tap('receive')
await until('#allow')
await tap('allow')
assert.ok($('#open').href.startsWith('https://x.com/intent/post?text='))
const status=JSON.parse((await rpc('pulse_status',{})).result.content[0].text)
assert.equal(status.items[0].status,'received')
await tap('status')
submit('synthetic testing only','884421')
await until('#command')
await tap('tab-clock')
await tap('task0')
assert.ok(!$('#open')&&!$('#allow')&&$('#close'))
await tap('tab-home')
window.SpeechRecognition=class{
 start(){setTimeout(()=>this.onresult({results:[Object.assign([{transcript:'Искра, открой видео'}],{isFinal:true})]}),10)}
 abort(){}
}
await tap('speak')
await until('input[accept="video/*"]')
await tap('tab-home')
let answer='Разбуди меня в семь утра'
let requests=[],spoken=[]
window.PulseAndroid={
 listen(){window.dispatchEvent(new window.CustomEvent('pulse-voice',{detail:answer}))},
 speak(text,id){spoken.push(text);window.dispatchEvent(new window.CustomEvent('pulse-spoken',{detail:{id,ok:true}}))},
 setAlarm(...args){requests.push(args)},showAlarms(){throw Error('wrong date')},
 stopListening(){},stopSpeaking(){}
}
await tap('speak')
assert.equal($('#alarm-time').value,'07:00')
assert.match(spoken.at(-1),/На сон/)
assert.equal(requests.length,0)
answer='Сколько осталось спать?'
await tap('say')
assert.match(spoken.at(-1),/осталось/)
answer='Передай в Часы'
await tap('say')
assert.deepEqual(requests[0].slice(0,2),[7,0])
answer='Подтверди'
await tap('say')
assert.equal(requests.length,1)
await tap('tab-home')
await cmd('Давай поговорим')
await until('#iskraText')
$('#iskraText').value='Будильник через восемь часов'
$('#iskraAsk').requestSubmit()
await until('#iskraReview')
assert.equal(requests.length,1)
await tap('iskraReview')
assert.ok($('#sleep-time').textContent.startsWith('08:'))
assert.equal(requests.length,1)
await tap('tab-inbox')
result=await rpc('pulse_prepare',{kind:'alarm',value:'08:15'})
assert.ok(!result.result.isError)
await tap('refresh')
await until('.entry')
$('.entry').click()
await tap('receive')
await until('#alarm-time')
assert.equal($('#alarm-time').value,'08:15')
assert.equal(requests.length,1)
console.log('PASS — UI, 22 actions, vault, mock speech, explicit alarm review, companion, JS inbox → Worker → SQLite and back.')
DB.close();process.exit(0)
