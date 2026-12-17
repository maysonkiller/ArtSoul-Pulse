import {lang,t} from './locale.js'
import {guard} from './core.js'

// Session identifiers are opaque, temporary native handles. They are never
// sent in a prompt, logged, saved, or taken from a URL or an event.
export function planStatus(bridge=window.PulseChatPlan){
  if(!bridge?.status)return null
  try{
    const v=JSON.parse(bridge.status())
    if(!v || typeof v!=='object' || Array.isArray(v))return null
    if(v.signedIn!==true || typeof v.sessionId!=='string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v.sessionId)){
      return {...v,signedIn:false,sessionId:null,account:'',conversationApproved:false}
    }
    return v
  }catch{return null}
}
const aborted=()=>new DOMException('Cancelled','AbortError')
const disconnected=()=>new Error(t('Проверьте подключение ChatGPT.','Check your ChatGPT connection.'))

// All questions go directly from the signed-in native client to OpenAI.
// An untrusted model response is only text. It never becomes a local command.
export function createPlanModel(host=window){
  const bridge=host.PulseChatPlan
  const signed=planStatus(bridge),sessionId=signed?.sessionId
  if(!sessionId||signed.planEnabled===false)throw disconnected()
  let conversationId=crypto.randomUUID(), closed=false, cancelTurn, started=false
  const current=()=>{
    if(closed||host.PulseChatPlan!==bridge)return false
    const info=planStatus(bridge)
    return info?.sessionId===sessionId && info.profileId===signed.profileId && info.planEnabled!==false
  }
  function endConversation(){
    if(!started)return
    started=false
    const id=conversationId
    conversationId=crypto.randomUUID()
    cancelTurn?.()
    try{bridge.endConversation(sessionId,id)}catch{}
  }
  function destroy(){
    closed=true
    endConversation()
  }
  async function prompt(text,{signal}={}){
    guard(text)
    if(closed||signal?.aborted)throw aborted()
    if(!text.trim()||text.length>8192||cancelTurn||!current())throw disconnected()
    const id=crypto.randomUUID()
    const turnConversation=conversationId
    started=true
    return new Promise((resolve,reject)=>{
      let done=false
      function finish(error,answer){
        if(done)return
        done=true;clearTimeout(timer)
        host.removeEventListener('pulse-plan',receive)
        signal?.removeEventListener('abort',cancel)
        cancelTurn=undefined
        if(error)reject(error)
        else resolve(answer)
      }
      function cancel(){
        if(done)return
        finish(aborted())
        try{bridge.cancelTurn(id,sessionId)}catch{}
      }
      const receive=({detail})=>{
        if(!current()||turnConversation!==conversationId)return cancel()
        if(detail?.id!==id || detail?.sessionId!==sessionId)return
        if(detail.cancelled||detail.error||detail.limit){
          const message=detail.limit?t('Достигнут лимит. Проверьте использование в ChatGPT.','Limit reached. Check your ChatGPT usage.')
            :typeof detail.error==='string'&&detail.error.length<=300?detail.error:t('Запрос отменён.','Request cancelled.')
          return finish(Object.assign(Error(message),{userMessage:message,limit:detail.limit===true}))
        }
        if(detail.state==='sending'&&!detail.text)return
        if(typeof detail.text!=='string'||!detail.text.trim()||detail.text.length>65536)return finish(Error(t('Проверьте ответ.','Check the reply.')))
        finish(null,detail.text)
      }
      const timer=setTimeout(cancel,120000)
      cancelTurn=cancel
      host.addEventListener('pulse-plan',receive)
      signal?.addEventListener('abort',cancel,{once:true})
      try{bridge.send(id,text,lang,sessionId,turnConversation)}catch{finish(disconnected())}
    })
  }
  return {prompt,destroy,current,endConversation,usage:()=>{if(current())bridge.usage?.()}}
}
