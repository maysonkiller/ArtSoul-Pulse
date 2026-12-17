import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createVoice} from '../www/voice.js'
import {screenFor,labels,interpret} from '../www/core.js'

let requests=0
globalThis.confirm=()=>{requests++;return true}
const emit=(host,type,detail)=>host.dispatchEvent(new CustomEvent(type,{detail}))

test('voice can navigate to every action and local tab, with no voice approval',()=>{
  const keys=['Пост в икс','Телефон','Контакты','Заметку','Сайт','Заявление','Ютуб','Ютуб мьюзик','Эпл мьюзик','Карты','СМС','Почту','Фото','Видео','Аудио','Камеру','Подкасты','Википедию','Переводчик','Погоду','Телеграм','Будильник']
  assert.deepEqual(keys.map(k=>screenFor('Искра, открой '+k+'!')), Object.keys(labels))
  assert.equal(screenFor('Сделай фото'),'camera')
  assert.equal(screenFor('Открой фото'),'photo')
  assert.deepEqual(['Домой','Давай поговорим','Помощь','Журнал','Входящие','Доступ'].map(screenFor),['home','companion','help','clock','inbox','shield'])
  for(const s of ['Да','Разреши один раз','Подтверди','Вызвать','Переведи деньги','Открой банк']){
    assert.equal(screenFor(s),'')
    assert.throws(()=>interpret(s))
  }
  assert.deepEqual(interpret('Искра, через Пульс разбуди меня через восемь часов'),{kind:'alarm',value:'+480'})
  assert.deepEqual(interpret('Пост в Х: Разбуди меня в семь утра!'),{kind:'x',value:'Разбуди меня в семь утра!'})
})

test('Android recognition, consent, lock, TTS ownership and cancellation',async()=>{
  const host=new EventTarget()
  const calls=[]
  host.PulseAndroid={
    listen:()=>calls.push('in'),stopListening:()=>calls.push('end'),
    speak:(text,id)=>calls.push(id),stopSpeaking:()=>calls.push('cancel')
  }
  const voice=createVoice(host)
  const pending=voice.listen()
  emit(host,'pulse-voice',' Привет ')
  assert.equal(await pending,'Привет')
  const muted=voice.listen()
  assert.equal(requests,1)
  voice.reset()
  emit(host,'pulse-voice','Опоздал')
  assert.equal(await muted,'')
  const one=voice.speak('Первый')
  const two=voice.speak('Второй')
  emit(host,'pulse-spoken',{id:'1',ok:true})
  emit(host,'pulse-spoken',{id:'2',ok:true})
  assert.equal(await one,false)
  assert.equal(await two,true)
  const locked=voice.listen()
  assert.equal(requests,2)
  voice.stopVoice()
  assert.equal(await locked,'')
  assert.deepEqual(calls,['in','in','end','1','cancel','2','in','end'])
})

test('iOS native dictation stops on lock and ignores delayed input',async()=>{
  const host=new EventTarget(),calls=[]
  host.webkit={messageHandlers:{
    pulseListen:{postMessage:()=>calls.push('start')},
    pulseStopListening:{postMessage:()=>calls.push('stop')}
  }}
  const voice=createVoice(host)
  const input=voice.listen()
  emit(host,'pulse-voice','Погода в Казани')
  assert.equal(await input,'Погода в Казани')
  const closed=voice.listen()
  voice.reset()
  emit(host,'pulse-voice','Другая команда')
  assert.equal(await closed,'')
  assert.deepEqual(calls,['start','start','stop'])
})

test('unsupported browser and blocked mic give actionable feedback',async()=>{
  const host=new EventTarget()
  const voice=createVoice(host)
  await assert.rejects(voice.listen(),/клавиатуры/)
  assert.equal(await voice.speak('Привет'),false)
  host.webkitSpeechRecognition=class {
    start(){this.onerror({error:'not-allowed'})}
    abort(){}
  }
  await assert.rejects(voice.listen(),/доступ к микрофону/)
  const old=globalThis.confirm
  try{
    voice.reset()
    globalThis.confirm=()=>false
    assert.equal(await voice.listen(),'')
  }finally{globalThis.confirm=old}
})

const part=(transcript,isFinal)=>Object.assign([{transcript}],{isFinal})
function webSpeech(userAgent='') {
  const host=new EventTarget(), turns=[]
  host.navigator={userAgent}
  host.webkitSpeechRecognition=class {
    start(){turns.push(this)}
    stop(){this.stopped=true}
    abort(){this.aborted=true}
  }
  return {host,turns,voice:createVoice(host)}
}

test('Safari single dictation shows interim text but cannot authorize a second turn',async()=>{
  const {voice,turns}=webSpeech('iPhone Mobile Safari')
  assert.equal(voice.canListen(),true)
  assert.equal(voice.canAutoListen(),true)
  const updates=[]
  const pending=voice.listen(true,item=>updates.push(item))
  const [rec]=turns
  assert.equal(rec.lang,'ru-RU')
  assert.equal(rec.continuous,false)
  assert.equal(rec.interimResults,true)
  rec.onstart()
  rec.onaudiostart()
  rec.onspeechstart()
  rec.onresult({results:[part('Пауза',false)]})
  rec.onresult({resultIndex:1,results:[part(' Открой ',true),part('Почту',false)]})
  assert.equal(rec.aborted,undefined)
  assert.equal(updates.at(-1).text,'Открой Почту')
  assert.equal(updates.every(update=>update.lang==='ru-RU' && update.message),true)
  assert.deepEqual(updates.map(item=>item.phase),['starting','listening','hearing','partial','partial'])
  rec.onresult({resultIndex:1,results:[part(' Открой ',true),part('Видео ',true)]})
  assert.equal(await pending,'Открой Видео')
  assert.equal(rec.aborted,true)
  assert.equal(rec.onstart,null)
  assert.equal(rec.onend,null)
  await assert.rejects(voice.listen(false,undefined,'auto'),{code:'aborted'})
  assert.equal(turns.length,1)
})

test('iPhone dialogue uses the companion consent and renews after each final result and completed reply',async()=>{
  for (const ua of ['iPhone Mobile Safari','iPhone CriOS/130.0 Mobile Safari']) {
    const {host,voice,turns}=webSpeech(ua)
    const before=requests
    let reply
    host.SpeechSynthesisUtterance=class {}
    host.speechSynthesis={speak:utterance=>{reply=utterance}}
    const next=()=>voice.listen(false,undefined,'auto')
    await assert.rejects(next(),{code:'aborted'})
    assert.equal(requests,before)
    for (let i=0;i<8;i++){
      const input=i ? next() : voice.listen(false,undefined,'dialog')
      assert.equal(turns.length,i+1)
      const rec=turns[i]
      rec.onstart()
      rec.onresult({results:[part('Привет '+i,true)]})
      assert.equal(await input,'Привет '+i)
      const output=voice.speak('Ответ '+i)
      reply.onstart()
      await assert.rejects(next(),{code:'aborted'})
      assert.equal(turns.length,i+1)
      reply.onend()
      assert.equal(await output,true)
    }
    assert.equal(requests,before)
    voice.stopVoice()
    await assert.rejects(next(),{code:'aborted'})
    assert.equal(turns.length,8)
    const single=voice.listen()
    assert.equal(requests,before+1)
    voice.stopVoice()
    assert.equal(await single,'')
  }
})

test('a stopped, locked or hidden dialogue and failed playback cannot open the next microphone',async()=>{
  for (const reason of ['stop','lock','hidden','playback']) {
    const {voice,host,turns}=webSpeech('iPhone Safari')
    const input=voice.listen(true,undefined,'dialog')
    turns[0].onresult({results:[part('Привет',true)]})
    await input
    if(reason==='stop') voice.stopVoice()
    if(reason==='lock') voice.reset()
    if(reason==='hidden') host.document={hidden:true}
    if(reason==='playback') assert.equal(await voice.speak('Привет'),false)
    await assert.rejects(voice.listen(true,undefined,'auto'),{code:'aborted'})
    host.document={hidden:false}
    await assert.rejects(voice.listen(true,undefined,'auto'),{code:'aborted'})
    assert.equal(turns.length,1)
  }
})

test('interim or unmarked speech is never a command, even at end or after a lock',async()=>{
  const {voice,turns}=webSpeech()
  for (const result of [part('Открой фото',false),[{transcript:'Открой фото'}]]) {
    const pending=voice.listen(true)
    const rec=turns.at(-1)
    rec.onresult({results:[result]})
    rec.onend()
    await assert.rejects(pending,{code:'incomplete'})
  }
  const updates=[]
  const locked=voice.listen(true,item=>updates.push(item))
  const {onresult}=turns.at(-1)
  voice.reset()
  onresult({results:[part('Пауза',false)]})
  onresult({results:[part('Пауза',true)]})
  assert.equal(await locked,'')
  assert.equal(updates.length,1)
})

test('silence, rejection, a missing service or interrupted audio ends the turn without retry',async()=>{
  for (const [failure,code] of [
    ['no-speech','no-speech'],['aborted','aborted'],['not-allowed','denied'],
    ['service-not-allowed','denied'],['network','network'],['audio-capture','audio-capture'],
    ['language-not-supported','language'],['unrecognized','unavailable']
  ]) {
    const {voice,turns}=webSpeech('Android')
    assert.equal(voice.canAutoListen(),true)
    const pending=voice.listen(true)
    turns[0].onerror({error:failure})
    await assert.rejects(pending,error=>error.code===code && /клавиатуры/.test(error.message))
    assert.equal(turns.length,1)
  }
  const {host,voice}=webSpeech()
  host.SpeechRecognition=class {start(){throw new DOMException('Denied','NotAllowedError')}}
  await assert.rejects(voice.listen(true),{code:'denied'})
})

test('a stalled iOS Chrome turn offers Safari and keyboard dictation and allows explicit retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {voice,turns}=webSpeech('iPhone CriOS/130.0 Mobile Safari')
  assert.equal(voice.canAutoListen(),true)
  const before=requests
  const stuck=voice.listen(false,undefined,'dialog')
  t.mock.timers.tick(12000)
  await assert.rejects(stuck,{code:'timeout',message:/Открыть в Safari.*поле ввода.*клавиатуры/})
  assert.equal(turns[0].aborted,true)
  assert.equal(voice.canListen(),true)
  assert.equal(voice.canAutoListen(),false)
  await assert.rejects(voice.listen(false,undefined,'auto'),{code:'aborted'})
  assert.equal(turns.length,1)
  const retry=voice.listen(false,undefined,'dialog')
  turns[1].onresult({results:[part('Открой камеру',true)]})
  assert.equal(await retry,'Открой камеру')
  assert.equal(voice.canAutoListen(),true)
  assert.equal(requests,before)
})

test('iOS speech permission and interruption failures require a new explicit gesture',async()=>{
  for (const failure of ['not-allowed','service-not-allowed','aborted','early-end','network']) {
    const {voice,turns}=webSpeech('iPhone Mobile Safari')
    const next=()=>voice.listen(false,undefined,'auto')
    const input=voice.listen(false,undefined,'dialog')
    turns[0].onresult({results:[part('Привет',true)]})
    await input
    const second=next()
    const stale=turns[1].onresult
    if(failure==='early-end') turns[1].onend()
    else turns[1].onerror({error:failure})
    const code=failure.endsWith('not-allowed') ? 'denied' : failure==='network' ? 'network' : 'aborted'
    await assert.rejects(second,error=>error.code===code&&!/Safari/.test(error.message))
    stale({results:[part('Открой камеру',true)]})
    assert.equal(voice.canAutoListen(),false)
    assert.equal(voice.canListen(),true)
    const before=requests
    await assert.rejects(next(),{code:'aborted'})
    assert.equal(requests,before)
    assert.equal(turns.length,2)
    const manual=voice.listen(false,undefined,'dialog')
    turns[2].onresult({results:[part('Громче',true)]})
    assert.equal(await manual,'Громче')
    const resumed=next()
    turns[3].onresult({results:[part('Тише',true)]})
    assert.equal(await resumed,'Тише')
  }
})

test('iOS embedded browsers give alternatives for a missing API and a synchronous abort',async()=>{
  const {voice,host}=webSpeech('iPhone AppleWebKit Mobile')
  delete host.webkitSpeechRecognition
  await assert.rejects(voice.listen(),{code:'unavailable',message:/Открыть в Safari.*клавиатуры/})
  host.SpeechRecognition=class {start(){throw new DOMException('Interrupted','AbortError')}}
  await assert.rejects(voice.listen(),{code:'aborted',message:/Открыть в Safari.*клавиатуры/})
  assert.equal(voice.canAutoListen(),false)
})

test('only clean silence on a started recognizer allows another dialogue turn',async()=>{
  const {voice,turns}=webSpeech('iPad Safari')
  const silent=voice.listen(true,undefined,'dialog')
  turns[0].onaudiostart()
  turns[0].onerror({error:'no-speech'})
  await assert.rejects(silent,{code:'no-speech'})
  assert.equal(voice.canAutoListen(),true)
  const second=voice.listen(true,undefined,'auto')
  turns[1].onstart()
  turns[1].onresult({results:[part('Открой',false)]})
  turns[1].onerror({error:'no-speech'})
  await assert.rejects(second,{code:'incomplete'})
  assert.equal(voice.canAutoListen(),false)
  await assert.rejects(voice.listen(true,undefined,'auto'),{code:'aborted'})
  const failed=voice.listen(true,undefined,'dialog')
  turns[2].onerror({error:'no-speech'})
  await assert.rejects(failed,{code:'no-speech'})
  assert.equal(voice.canAutoListen(),false)
  assert.equal(turns.length,3)
})

test('a pause requests a final result, then releases the microphone even if the provider hangs',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {voice,turns}=webSpeech('iPad')
  const transcript=voice.listen(true)
  turns[0].onstart()
  turns[0].onresult({results:[part('Пауза',false)]})
  t.mock.timers.tick(2400)
  assert.equal(turns[0].stopped,true)
  turns[0].onresult({results:[part('Дальше',true)]})
  assert.equal(await transcript,'Дальше')
  const silent=voice.listen(true)
  turns[1].onaudiostart()
  t.mock.timers.tick(9000)
  assert.equal(turns[1].stopped,true)
  t.mock.timers.tick(4500)
  await assert.rejects(silent,{code:'no-speech'})
  assert.equal(turns[1].aborted,true)
  assert.equal(turns.length,2)
})

test('native status is scoped to the current turn. Only pulse-voice can complete recognition',async()=>{
  const {host,voice,turns}=webSpeech('iPhone')
  let id
  host.PulseIOSVoiceTurns=true
  host.webkit={messageHandlers:{
    pulseListen:{postMessage:body=>{id=body.id; assert.equal(body.locale,'ru-RU')}},
    pulseStopListening:{postMessage(){}}
  }}
  assert.equal(voice.canAutoListen(),true)
  const updates=[]
  const heard=voice.listen(true,item=>updates.push(item))
  emit(host,'pulse-voice-progress',{id:'old',phase:'partial',text:'Пауза'})
  emit(host,'pulse-voice-progress',{id,phase:'hearing'})
  emit(host,'pulse-voice-progress',{id,phase:'partial',text:'Пауза'})
  emit(host,'pulse-voice',{id,isFinal:false,text:'Отмена'})
  emit(host,'pulse-voice',{id,text:' Открой карты '})
  emit(host,'pulse-voice-progress',{id,phase:'processing'})
  assert.equal(await heard,'Открой карты')
  assert.deepEqual(updates.map(u=>u.phase),['starting','hearing','partial'])
  const failed=voice.listen(true)
  emit(host,'pulse-voice',{id,error:'unavailable',text:'Пауза'})
  await assert.rejects(failed,{code:'unavailable'})
  const empty=voice.listen(true)
  emit(host,'pulse-voice',{id,text:''})
  await assert.rejects(empty,{code:'no-speech'})
  assert.equal(turns.length,0)
})

test('local recognition is exclusive, cancellable, and cannot grant consent for another provider',async()=>{
  const {host,voice,turns}=webSpeech('iPhone CriOS')
  const updates=[],tasks=[]
  let enabled=true,cancels=0
  host.PulseLocalSpeech={
    enabled:()=>enabled,
    listen:status=>new Promise((resolve,reject)=>tasks.push({status,resolve,reject})),
    cancel:()=>cancels++
  }
  const before=requests
  assert.equal(voice.canListen(),true)
  assert.equal(voice.canAutoListen(),true)
  const one=voice.listen(false,item=>updates.push(item))
  tasks[0].status({phase:'partial',message:'Распознаю',lang:'ru-RU',text:'Пауза'})
  tasks[0].resolve(' Дальше ')
  assert.equal(await one,'Дальше')
  assert.equal(updates.at(-1).text,'Пауза')
  const two=voice.listen(false,item=>updates.push(item))
  voice.reset()
  assert.equal(cancels,1)
  tasks[1].status({phase:'partial',text:'Громче'})
  tasks[1].resolve('Громче')
  assert.equal(await two,'')
  assert.equal(updates.at(-1).phase,'starting')
  const three=voice.listen()
  tasks[2].reject(new DOMException('Denied','NotAllowedError'))
  await assert.rejects(three,{code:'denied'})
  assert.equal(requests,before)
  assert.equal(turns.length,0)
  assert.equal(voice.canAutoListen(),false)
  enabled=false
  assert.equal(voice.canAutoListen(),true)
  await assert.rejects(voice.listen(false,undefined,'auto'),{code:'aborted'})
  const four=voice.listen()
  assert.equal(requests,before+1)
  voice.stopVoice()
  assert.equal(await four,'')
})

test('switching away from local recognition in a dialogue never starts Web Speech automatically',async()=>{
  const {host,voice,turns}=webSpeech('iPhone')
  host.PulseLocalSpeech={enabled:()=>true,listen:async()=>'Привет'}
  const before=requests
  assert.equal(await voice.listen(false,undefined,'dialog'),'Привет')
  delete host.PulseLocalSpeech
  await assert.rejects(voice.listen(false,undefined,'auto'),{code:'aborted'})
  assert.equal(requests,before)
  assert.equal(turns.length,0)
})

test('WebKit voice output resumes and never leaves playback stuck if start or end events are missing',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {host,voice}=webSpeech('iPhone')
  const spoken=[]
  let cancels=0
  host.SpeechSynthesisUtterance=class {constructor(text){this.text=text}}
  host.speechSynthesis={
    paused:true,resume(){this.paused=false},speak:u=>spoken.push(u),cancel:()=>cancels++
  }
  const first=voice.speak('Проверка')
  assert.equal(host.speechSynthesis.paused,false)
  assert.equal(spoken[0].lang,'ru-RU')
  t.mock.timers.tick(4000)
  assert.equal(await first,false)
  const second=voice.speak('Проверка')
  spoken[1].onstart()
  t.mock.timers.tick(8000)
  assert.equal(await second,false)
  assert.equal(cancels,2)
  const third=voice.speak('Проверка')
  spoken[2].onstart()
  spoken[2].onend()
  assert.equal(await third,true)
  t.mock.timers.tick(90000)
  assert.equal(cancels,2)
})
