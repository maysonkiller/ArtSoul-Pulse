import {lang,t} from './locale.js'
import {guard} from './core.js'

export function planStatus(bridge=window.PulseChatPlan){
  if(!bridge?.status)return null
  try{return JSON.parse(bridge.status())}catch{return null}
}
// A single approved chat turn. The callback carries text or an error, never
// a URL, credential, tool invocation or app command.
export function createPlanModel(host=window){
  const bridge=host.PulseChatPlan
  let closed=false, cancelTurn
  function destroy(){
    closed=true
    cancelTurn?.()
  }
  async function prompt(text,{signal}={}){
    guard(text)
    if(closed||signal?.aborted)throw new DOMException('Cancelled','AbortError')
    if(!text.trim()||text.length>8192||cancelTurn||!planStatus(bridge)?.signedIn)throw Error(t('Проверьте подключение ChatGPT.','Check your ChatGPT connection.'))
    const id=crypto.randomUUID()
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
        finish(new DOMException('Cancelled','AbortError'))
        try{bridge.cancel()}catch{}
      }
      const receive=({detail})=>{
        if(detail?.id!==id)return
        if(detail.cancelled||detail.error){
          const message=typeof detail.error==='string'&&detail.error.length<=300?detail.error:t('Запрос отменён.','Request cancelled.')
          return finish(Object.assign(Error(message),{userMessage:message}))
        }
        if(detail.state==='sending')return
        if(typeof detail.text!=='string'||!detail.text.trim()||detail.text.length>65536)return finish(Error(t('Проверьте ответ.','Check the reply.')))
        // The assistant renders this as text. Never feed replies into the command parser.
        finish(null,detail.text)
      }
      const timer=setTimeout(cancel,120000)
      cancelTurn=cancel
      host.addEventListener('pulse-plan',receive)
      signal?.addEventListener('abort',cancel,{once:true})
      try{bridge.send(id,text,lang)}catch(err){finish(err)}
    })
  }
  return {prompt,destroy}
}
