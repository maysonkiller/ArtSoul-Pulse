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
