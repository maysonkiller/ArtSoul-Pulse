import {guard,interpret,isOpenRequest,isStructuredRequest,normalizeRequest} from './core.js'
import {t} from './locale.js'

// A device type is a selector, never a permission or a fallback to this tab.
// Resolve it against the current account's linked devices on the server.
const devices={
 iphone:'(?:ай[ -]?фоне?|i[ -]?phone)(?: (?:[1-9]\\d?|se|xs?)(?: (?:plus|mini|(?:pro|про)(?: (?:max|макс))?))?)?|ios',
 tablet:'(?:андроид )?планшете?|айпаде?|ipad|(?:android )?tablet',
 android:'андроид(?:е)?(?: телефоне)?|android(?: phone)?',
 phone:'(?:мобильном )?телефоне?|смартфоне?|мобильном|(?:mobile )?phone|smartphone|mobile',
 pc:'пк|п[иэ] си|компьютере?|компе?|ноутбуке?|макбуке?|маке|pc|computer|desktop|laptop|macbook|mac',
 browser:'браузере?|browser'
}
const selector=new RegExp('(^|[\\s,.:;!?—–-])(?:на|в|через|on|in|to)\\s+'+
 '(?:(?:мо[её]м|мой|сво[её]м|свой|my|the)\\s+)?(?:'+
 Object.values(devices).map(pattern=>'('+pattern+')').join('|')+
 ')(?=$|[\\s,.:;!?…—–-])','giu')
const searchOrPlay=/^(?:найди|найти|поищи|воспроизведи|поставь|сыграй|проиграй|search|play|find|look up)\s/iu
const serviceName=/^(?:you[ -]?tube|yt|ю[ -]?т[ую]б|apple|[эеа]пп?л|музык[ау]|music)/iu
const alarmAction=/^(?:(?:на |for )?(?:завтра|сегодня|tomorrow|today) )?(?:поставь|заведи|установи|включи|создай|добавь|запусти|настрой|открой|будильник|разбуди|буди|подними|set|create|add|start|open|turn on|alarm|wake)(?=$|[ :,])/iu
const alarmWord=/(?:^| )(?:будильник|разбуди|буди|подними|alarm|wake)(?=$|[ :,])/iu
const complex=/(?:^|[\s,])(?:и|или|затем|потом|не|and|or|then|not|don['’]t)(?=$|[\s,])|[;?!\r\n]|\.\s|https?:|www\.|@/iu
const anotherAction=/(?:^|[\s,:])(?:позвони|набери|отправь|напиши|подтверди|удали|открой|запусти|отмени|отключи|включи|call|dial|send|text|post|confirm|delete|open|launch|cancel|disable|enable|sms|смс)(?=$|[\s,:])|(?:\d[ -]?){7}/iu
const via=/(?:^|\s)(?:через|с помощью|via|through|using) (?:artsoul )?(?:пульс[ау]?|pulse)(?=$|[\s,])/giu
const unsupported=()=>({error:t(
 'Назовите одно устройство и одну команду для будильника, YouTube Music, YouTube или Apple Music.',
 'Name one device and one command for an alarm, YouTube Music, YouTube or Apple Music.'
)})

export function remoteRequest(text){
 if(typeof text!=='string'||/^\s*(?:\{|\[|\x60)/u.test(text))return null
 // normalizeRequest removes some spoken phone prefixes for local navigation.
 // Capture the destination on the original utterance before that happens.
 const plain=text.normalize('NFKC').replace(/\p{Cf}/gu,'').replace(/\s+/gu,' ').trim()
 const matches=Array.from(plain.matchAll(selector))
 if(!matches.length)return null
 const [hit]=matches
 try{
  guard(text)
  // Device words inside drafts are content, including quoted commands.
  if(hit.index>0){
   let draft
   try{draft=interpret(text)}catch{}
   if(['note','x','translate'].includes(draft?.kind))return null
  }
  if(matches.length!==1||/[\p{Cf}\r\n]/u.test(text)||isStructuredRequest(text))return unsupported()
  const target=Object.keys(devices)[hit.slice(2).findIndex(Boolean)]
  const before=plain.slice(0,hit.index).replace(/[ ,]+$/u,'')
  const after=plain.slice(hit.index+hit[0].length).replace(/^[ ,:—–-]+/u,'')
  const clean=normalizeRequest((before+' '+after).replace(via,' ').trim())
  const {kind,value}=interpret(clean)
  // The strict alarm parser consumes the complete phrase, including durations
  // such as “an hour and ten minutes”. Time-only edits and questions are not
  // remote commands. Leave date resolution to the destination's time zone.
  if(kind==='alarm'){
   if(target==='browser'||!alarmAction.test(clean)||!alarmWord.test(clean)||/[;!?]/u.test(clean))return unsupported()
   if(!value)return {error:t('Укажите время и устройство, например «Разбуди меня завтра в пять утра на айфоне».','Give a time and device, for example “Wake me up tomorrow at 5 AM on my phone”.')}
   return {kind,value,target}
  }
  if(complex.test(clean)||!['music','youtube','apple'].includes(kind)||anotherAction.test(value))return unsupported()
  // The local parser accepts free-form searches. Remote requests additionally
  // require a deliberate verb, except for a bare service name.
  if(!isOpenRequest(clean)&&!searchOrPlay.test(clean)&&(value||!serviceName.test(clean)))return unsupported()
  return {kind,value,target}
 }catch{return unsupported()}
}
