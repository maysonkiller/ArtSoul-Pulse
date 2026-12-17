import {validOffer} from './results.js'
// An external link is a request to preview one alarm, never a command to execute.
// Do not forward free text, credentials, the account handle or queue IDs to an app.
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/
const days=new Set(['today','tomorrow','next'])
export function parseHandoff(data,now=Date.now()){
 if(!data||typeof data!=='object'||Array.isArray(data))return null
 const keys=Object.keys(data)
 if(keys.includes('received')){
  const ms=data.received
  if(!Number.isSafeInteger(ms)||ms>now||ms<now-90000||new Date(ms).toDateString()!==new Date(now).toDateString())return null
  keys.splice(keys.indexOf('received'),1)
 }
 if(keys.length===1&&keys[0]==='talk'&&data.talk===true)return {talk:true}
 if(keys.length!==2||!keys.includes('time')||!keys.includes('day')||typeof data.time!=='string'||
    !timePattern.test(data.time)||!days.has(data.day))return null
 return {time:data.time,day:data.day}
}
export function fromFragment(hash){
 if(typeof hash!=='string'||hash.length>64)return null
 if(hash==='#chat')return {talk:true}
 if(!/^#alarm\?(?:time=\d\d(?:%3[Aa]|:)\d\d&day=\w+|day=\w+&time=\d\d(?:%3[Aa]|:)\d\d)$/.test(hash))return null
 return parseHandoff(Object.fromEntries(new URLSearchParams(hash.slice(7))))
}
export function appURL(data){
 const draft=parseHandoff(data)
 if(!draft)return ''
 if(draft.talk)return 'artsoulpulse://talk'
 return 'artsoulpulse://alarm?time='+encodeURIComponent(draft.time)+'&day='+draft.day
}
export function takeHandoff(host){
 try{
  const raw=host.PulseHandoff?.take?.()
  if(!raw||typeof raw!=='string'||raw.length>260)return null
  const obj=JSON.parse(raw)
  if(obj&&Object.keys(obj).length===3&&validOffer(obj)&&host.PulseIOSAlarmKit===true)return obj
  return parseHandoff(obj)
 }catch{return null}
}
// A site login never grants use of the ChatGPT plan. Only a native OAuth
// client that has obtained the plan scope may issue a model request.
export async function verifySite(profile,fetcher=globalThis.fetch){
 const abort=new AbortController()
 const timer=setTimeout(()=>abort.abort(),6000)
 try{
  if(!/^[a-f0-9]{64}$/.test(profile))return false
  const res=await fetcher('/api/session',{signal:abort.signal,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'})
  return res.status===200 && (await res.json()).profile===profile
 }catch{return false}
 finally{clearTimeout(timer)}
}
