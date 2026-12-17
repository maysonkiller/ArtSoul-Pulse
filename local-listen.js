// Optional, explicitly downloaded web model. Audio stays in the current page and
// its worker. Do not mix local recognition with SpeechRecognition or a remote API.
import {lang,t,assistantName} from './locale.js'
import {isOpenRequest,screenFor} from './core.js'
import {icon} from './ui.js'

const languageFiles={ru:'vosk-model-small-ru-0.22',en:'vosk-model-small-en-us-0.15'}
const modelPath='./speech/'+languageFiles[lang]+'.tar.gz'
const reason=(code)=>Object.assign(new Error(code),{code})
// Only this explicit shortcut uses a small vocabulary. Never use a grammar
// to reinterpret a free-form request, a chat message or a recipient.
const apps=new Set(['camera','video','photo','audio','youtube','music','sms','telegram'])
function vocabulary(){
 const names=t(['камеру','звук','фото','видео','музыку','ютуб мьюзик','ютуб','телеграм','телеграмм','сообщения'],
   ['the camera','camera','sound','photos','video','music','youtube music','youtube','telegram','messages'])
 return JSON.stringify(['[unk]',assistantName().toLowerCase(),...t(['привет','алло','пожалуйста','запусти','покажи','включи'],['hi','hey','hello','please','launch','start','show']),
   ...names.flatMap(app=>[t('открой ','open ')+app,t('открой мне ','open my ')+app])])
}

export function localEngine(host=window){
 const nav=host.navigator
 const Audio=host.AudioContext||host.webkitAudioContext
 let model,loading,engine,stop,abort,enabled=false
 let live=false,held,context,expiry
 function release(){
   clearTimeout(expiry)
   held?.getTracks().forEach(track=>track.stop())
   try{context?.close()?.catch(()=>{})}catch{}
   held=context=null
 }
 function endDialog(){
   live=false
   stop?.()
   release()
 }
 const available=()=>!!(Audio&&nav.mediaDevices?.getUserMedia&&host.Worker&&host.WebAssembly&&host.isSecureContext)
 function cleanup(){
   endDialog()
   enabled=false
   abort?.()
   try{model?.worker?.terminate()}catch{}
   model=null
   loading=null
 }
 function preference(value){
   try{
     if(value===true)host.localStorage.setItem('pulse-speech-local',lang)
     if(value===false)host.localStorage.removeItem('pulse-speech-local')
     return host.localStorage.getItem('pulse-speech-local')===lang
   }catch{return false}
 }
 function loadEngine(){
   if(host.Vosk)return Promise.resolve()
   if(engine)return engine
   engine=new Promise((resolve,reject)=>{
     const entry=host.document.createElement('script')
     entry.src='./speech/engine-008.js'
     entry.onload=()=>resolve()
     entry.onerror=()=>{engine=null;reject(reason('network'))}
     host.document.head.append(entry)
   })
   return engine
 }
 function prepare(){
   if(model?.ready)return Promise.resolve()
   if(loading)return loading
   if(!available())return Promise.reject(reason('unavailable'))
   enabled=true
   loading=new Promise((resolve,reject)=>{
     let finished=false
     const finish=err=>{
       if(finished)return
       finished=true;clearTimeout(timer);abort=null
       if(err){
         try{model?.worker?.terminate()}catch{}
         model=null;loading=null
         reject(err)
       }else{
         preference(true)
         resolve()
       }
     }
     const timer=setTimeout(()=>finish(reason('timeout')),130000)
     abort=()=>finish(reason('aborted'))
     loadEngine().then(()=>{
       if(finished)return
       model=new host.Vosk.Model(new URL(modelPath,host.document.baseURI).href,-1)
       model.worker?.addEventListener('error',()=>finish(reason('unavailable')))
       model.on('load',event=>finish(event.result?null:reason('unavailable')))
       model.on('error',()=>finish(reason('network')))
     }).catch(finish)
   })
   return loading
 }
 async function listen(update=()=>{},mode){
   stop?.()
   if(!enabled || !model?.ready)throw reason('unavailable')
   if(host.document.hidden)throw reason('aborted')
   return new Promise((resolve,reject)=>{
     let ctx,stream,source,node,rec,timer,ending,idle,partial='',captured=false,finished=false
     const report=(phase,message,text='')=>{if(!finished)update({phase,message,text,lang})}
     const end=(text='',error=null)=>{
       if(finished)return
       finished=true
       clearTimeout(timer);clearTimeout(ending);clearTimeout(idle)
       if(node)node.onaudioprocess=null
       try{source?.disconnect();node?.disconnect()}catch{}
       if(live&&text&&!error&&stream&&!host.document.hidden){
         stream.getTracks().forEach(track=>{track.enabled=false})
         held=stream;context=ctx
         expiry=setTimeout(release,45000)
       }else{
         stream?.getTracks().forEach(track=>track.stop())
         try{ctx?.close()?.catch(()=>{})}catch{}
       }
       try{rec?.remove()}catch{}
       if(stop===cancel)stop=null
       error?reject(error):resolve(text)
     }
     const cancel=()=>end()
     stop=cancel
     const finishSpeech=()=>{
       if(finished||ending)return
       if(!captured)return end('',reason('no-speech'))
       report('processing',t('Распознаю…','Processing…'))
       if(node)node.onaudioprocess=null
       source?.disconnect()
       try{rec.retrieveFinalResult()}catch{return end('',reason('unavailable'))}
       ending=setTimeout(()=>end('',reason('incomplete')),4000)
     }
     try{
       if(!live||held?.getTracks().some(track=>track.readyState==='ended'))release()
       clearTimeout(expiry)
       ctx=context||new Audio()
       stream=held
       held=context=null
       stream?.getTracks().forEach(track=>{track.enabled=true})
       timer=setTimeout(()=>end('',reason('timeout')),18000)
       report('starting',t('Подключаю микрофон…','Starting microphone…'))
       const resumed=ctx.resume()
       const permission=stream?Promise.resolve():nav.mediaDevices.getUserMedia({video:false,audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})
         .then(s=>{if(finished)s.getTracks().forEach(track=>track.stop());else stream=s})
       Promise.all([permission,resumed]).then(()=>{
         if(finished||host.document.hidden)return cancel()
         if(ctx.state!=='running')return end('',reason('audio-capture'))
         rec=new model.KaldiRecognizer(ctx.sampleRate,mode==='apps'?vocabulary():undefined)
         if(mode==='apps')rec.setWords(true)
         rec.on('partialresult',evt=>{
           const value=evt.result?.partial||''
           if(finished||!value||partial===value)return
           partial=value
           report('partial',t('Слушаю…','Listening…'),value)
           clearTimeout(idle);idle=setTimeout(finishSpeech,2200)
         })
         rec.on('result',evt=>{
           if(finished)return
           const result=evt.result?.text?.trim()
           if(result&&mode==='apps'&&(!isOpenRequest(result)||!apps.has(screenFor(result))||
             evt.result.result?.some(word=>word.conf<0.6))){
             return end('',Object.assign(reason('incomplete'),{userMessage:t('Не расслышал название. Скажите, например, «Открой камеру».','App name unclear. Try “Open camera”.')}))
           }
           if(result)return end(result)
           if(ending)return end('',reason('no-speech'))
         })
         rec.on('error',()=>end('',reason('unavailable')))
         source=ctx.createMediaStreamSource(stream)
         // ScriptProcessor also works on WebKit versions without an AudioWorklet.
         // No output samples are copied, so the microphone is never monitored.
         node=ctx.createScriptProcessor(4096,1,1)
         node.onaudioprocess=evt=>{
           if(finished||ending)return
           const samples=evt.inputBuffer.getChannelData(0)
           if(!captured&&samples.some(v=>Math.abs(v)>.012)){
             captured=true;report('hearing',t('Слышу голос…','Hearing sound…'))
           }
           try{rec.acceptWaveformFloat(samples,ctx.sampleRate)}
           catch{end('',reason('audio-capture'))}
         }
         source.connect(node);node.connect(ctx.destination)
         report('listening',t('Слушаю на устройстве…','Listening locally…'))
         clearTimeout(timer);timer=setTimeout(finishSpeech,13500)
       }).catch(err=>end('',err))
     }catch(err){end('',err)}
   })
 }
 // A reload remembers the user’s provider. Do not silently send audio to a
 // different provider if local storage is unavailable or the download fails.
 enabled=preference()
 return {
   enabled:()=>enabled,ready:()=>!!model?.ready,available,prepare,listen,
   beginDialog:()=>{if(enabled&&model?.ready)live=true},endDialog,
   cancel:()=>stop?.(),disable:()=>{preference(false);cleanup()},
   close:cleanup
 }
}
export function attachLocalSpeech(){
 if(!document.querySelector('meta[name="pulse-asr"]')||window.PulseAndroid||window.webkit?.messageHandlers?.pickPhone)return
 const provider=window.PulseLocalSpeech=localEngine()
 document.addEventListener('visibilitychange',()=>{if(document.hidden)provider.endDialog()})
 window.addEventListener('pagehide',provider.endDialog)
 if(provider.enabled())provider.prepare().catch(()=>{})
 return provider
}

export function modelPanel(panel,{go,notify,beforeStart}){
 const local=window.PulseLocalSpeech
 if(!local)return ()=>{}
 panel.innerHTML='<section class="local-pack card"><h2>'+t('Голос на устройстве','On-device voice')+'</h2><p>'+
 t('Русская модель Vosk слушает через микрофон и распознаёт речь прямо на телефоне. Записи никуда не отправляются.','The Vosk English model uses your microphone to recognize speech on this device. Recordings stay here.')+
 '</p><p id="pack-state" role="status"></p><button id="load-pack" class="primary"></button><button id="try-pack" class="primary" hidden>'+icon('mic')+
 t('Произнести команду','Speak a command')+'</button><button id="apps-pack" class="secondary" hidden>'+t('Открыть приложение голосом','Open app by voice')+
 '</button><button id="talk-pack" class="secondary" hidden>'+t('Начать разговор','Start a conversation')+
 '</button><button id="live-pack" class="secondary" hidden>'+t('Диалог без рук','Hands-free chat')+
 '</button><button id="stop-pack" class="secondary" hidden>'+t('Перейти на системную диктовку','Use system dictation')+
 '</button><p class="fine">'+t('При первом запуске загрузится около 51 МБ. Для системного голоса правила обработки звука определяет поставщик.','First use downloads about 47 MB. System dictation follows the speech provider’s audio policy.')+'</p></section>'
 const $=key=>panel.querySelector('#'+key)
 const output=$('pack-state'),load=$('load-pack')
 let closed=false
 const draw=()=>{
   const ready=local.ready()
   load.hidden=ready;load.disabled=!local.available()
   load.textContent=t('Подключить голос · 51 МБ','Enable voice · 47 MB')
   $('stop-pack').hidden=!local.enabled()
   $('live-pack').hidden=$('try-pack').hidden=$('talk-pack').hidden=$('apps-pack').hidden=!ready
   output.textContent=ready?t('Готово. Попробуйте «Открой камеру».','Ready. Try “Open camera”.'):
    !local.available()?t('Откройте страницу в Safari или Chrome и проверьте доступ к микрофону.','Open this page in Safari or Chrome and check microphone access.'):
    t('Подходит, если браузер не слышит команды.','Try this if browser dictation fails.')
 }
 const prepare=async()=>{
   beforeStart()
   load.disabled=true
   load.textContent=t('Подключение…','Connecting…')
   $('stop-pack').hidden=false
   output.textContent=t('Загружаю модель. Оставьте экран открытым. Микрофон выключен.','Loading the model. Keep this screen open. The microphone is off.')
   try{await local.prepare();if(!closed)draw()}
   catch(err){
     if(closed)return
     draw()
     if(err?.code==='aborted')return
     output.textContent=t('Не получилось запустить модель. Проверьте сеть и свободную память или используйте микрофон клавиатуры.','Could not load the model. Check network and free memory or use keyboard dictation.')
   }
 }
 load.onclick=prepare
 $('stop-pack').onclick=()=>{local.disable();draw()}
 $('try-pack').onclick=()=>go('dictate')
 $('apps-pack').onclick=()=>go('apps')
 $('live-pack').onclick=()=>go('live')
 $('talk-pack').onclick=()=>go('companion')
 draw()
 if(local.enabled()&&!local.ready())prepare()
 return ()=>{closed=true}
}
