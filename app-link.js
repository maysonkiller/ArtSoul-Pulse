import {href,validate} from './core.js'

// Keep schemes and packages fixed. A caller supplies only a typed action and
// (optionally) a search. No intent extras, automatic fallback or app detection.
const players={
 youtube:['vnd.youtube','com.google.android.youtube'],
 music:['vnd.youtube.music','com.google.android.apps.youtube.music'],
 apple:['music','com.apple.android.music']
}

export function appLinks(task,nav=globalThis.navigator){
 const {kind,value}=task
 // Native hosts identify themselves by their bridge, even in desktop mode.
 const android=nav==='android'||/Android/i.test(nav?.userAgent)
 const ios=nav==='ios'||/iPhone|iPad|iPod/i.test(nav?.userAgent)||
   (nav?.platform==='MacIntel'&&nav?.maxTouchPoints>1)
 const mobile=android||ios
 if(kind==='sms'&&value==='')return {primary:'sms:',web:null}
 if(kind==='telegram'){
  const username=value===''?'':validate(kind,value).value
  const web=username?'https://t.me/'+username:'https://web.telegram.org/'
  if(mobile)return {primary:username?'tg://resolve?domain='+username:'tg://',web}
  return {primary:web,web:null}
 }
 const web=href({kind,value})
 if(!mobile||!Object.hasOwn(players,kind))return {primary:web,web:null}
 // href() validates and encodes the query. Only the original scheme changes.
 const [scheme,packageName]=players[kind]
 const path=web.slice('https:'.length)
 const primary=android?'intent:'+path+'#Intent;scheme=https;package='+packageName+';end':scheme+':'+path
 return {primary,web}
}
