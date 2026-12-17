import {validate} from './core.js'
import {t} from './locale.js'

const taskID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const saving=new WeakSet()
const failed=()=>Error(t('Не удалось проверить заметку. Откройте журнал перед повтором.','Could not verify the note. Check history before retrying.'))

// Call after explicit approval in the unlocked inbox. Reuse the server task
// ID for retries. Nothing here transmits the note, the ID or a receipt.
export async function saveVerifiedNote(vault,task,active){
 const check=()=>{
  if(typeof active!=='function'||active()!==true)throw new DOMException('Cancelled','AbortError')
 }
 check()
 const {id,value,kind='note'}=task??{}
 if(!vault||vault.guest||!Array.isArray(vault.items)||typeof vault.save!=='function'||
    typeof vault.verifyNote!=='function'||saving.has(vault)||kind!=='note'||
    typeof id!=='string'||!taskID.test(id)||typeof value!=='string'||value.length>2000||
    validate('note',value).value!==value)throw failed()
 const prior=vault.items.filter(item=>item?.id===id)
 if(prior.length>1||prior.some(item=>item.kind!=='note'||item.state!=='saved'||item.value!==value||
    !Number.isSafeInteger(item.created)))throw failed()
 if(!prior.length&&vault.items.length>=200)
  throw Error(t('Удалите завершённые записи из журнала.','Remove completed history items to make room.'))
 const entry={id,kind:'note',value,created:prior[0]?.created??Date.now(),state:'saved'}
 saving.add(vault)
 try{
  if(!prior.length){
   const next=[entry,...vault.items]
   await vault.save(next,active)
   vault.items=next
  }
  check()
  if(!await vault.verifyNote(entry))throw failed()
  check()
  return entry
 }catch{
  check()
  throw failed()
 }finally{saving.delete(vault)}
}
