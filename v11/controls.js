import {t,assistantName,wakeMatch,stripName} from './locale.js'
import {guard} from './core.js'
import {personalControl} from './phrases.js'
import {mediaCommand} from './media.js'

const mediaPatterns = [
  ['repeat-on', /^(?:включи повтор(?: трека| одной песни)?|повтор включи|(?:turn on|enable) (?:repeat|loop)|repeat on)$/iu],
  ['repeat-off', /^(?:выключи повтор(?: трека| одной песни)?|повтор выключи|(?:turn off|disable) (?:repeat|loop)|repeat off)$/iu],
  ['shuffle-on', /^(?:включи (?:перемешивание|случайный порядок)|(?:turn on|enable) shuffle|shuffle on)$/iu],
  ['shuffle-off', /^(?:выключи (?:перемешивание|случайный порядок)|(?:turn off|disable) shuffle|shuffle off)$/iu],
  ['pause', /^(?:пауза|приостанови|поставь(?: музыку| видео)? на паузу|останови (?:музыку|видео|воспроизведение)|pause|pause (?:the )?(?:music|track|video|playback))$/iu],
  ['play', /^(?:воспроизведи|продолжи(?: воспроизведение| музыку| видео)?|сними с паузы|играй|resume|play|continue playing|resume (?:music|playback))$/iu],
  ['toggle', /^(?:переключи паузу|play pause|toggle playback)$/iu],
  ['next', /^(?:(?:включи |поставь |переключи (?:на )?)?(?:следующ(?:ая|ее|ий|ую|ую музыку|ий трек|ую песню|ее видео|ая песня)|друг(?:ую музыку|ую песню|ой трек|ое видео)|вперед)|переключи|переключи видео|толкни(?: вперед)?|дальше|(?:play |go to |skip to )?(?:the )?(?:next|another)(?: song| video| track)?|skip(?: track)?)$/iu],
  ['previous', /^(?:(?:включи |верни |поставь )?(?:предыдущ(?:ая|ую|ий|ее)(?: песня| песню| трек| видео)?|прошлый трек|прошлую песню|то что играло)|переключи назад|повтори (?:тот |этот )?трек,? (?:что|который) играл (?:только что|до этого)|(?:play |go to )?(?:the )?(?:previous|last)(?: song| video| track)?)$/iu],
  ['restart', /^(?:сначала|включи сначала|с начала|с самого начала|повтори(?: этот трек| эту песню| трек| видео)?|заново|restart|play (?:it )?again|from the beginning|replay(?: (?:the )?(?:song|video|track))?)$/iu],
  ['repeat', /^(?:(?:включи |выключи )?повтор(?: трека| одной песни| включи| выключи)?|зацикли|(?:toggle )?(?:repeat|loop)(?: track| song| video)?)$/iu],
  ['shuffle', /^(?:перемешай(?: песни| музыку| треки)?|случайный порядок|shuffle(?: the)?(?: songs| music| playlist)?)$/iu],
  ['louder', /^(?:сделай громче|громче|прибавь (?:звук|громкость)|volume up|turn (?:it |the volume )?up|louder)$/iu],
  ['quieter', /^(?:сделай тише|тише|убавь (?:звук|громкость)|volume down|turn (?:it |the volume )?down|quieter)$/iu],
  ['forward', /^(?:перемотай вперед|вперед на (?:10|десять) секунд|fast forward|skip ahead(?: (?:10|ten) seconds)?)$/iu],
  ['rewind', /^(?:перемотай назад|назад на (?:10|десять) секунд|rewind(?: (?:10|ten) seconds)?)$/iu]
]
const scrollPatterns = [
  ['top',/^(?:в самое начало|в начало страницы|наверх|(?:scroll |go )?(?:to )?(?:the )?top)$/iu],
  ['bottom',/^(?:в самый конец|в конец страницы|(?:scroll |go )?(?:to )?(?:the )?bottom)$/iu],
  ['down',/^(?:(?:листай|перелистни|пролистай|прокрути|опусти)(?: страницу| страничку)?(?: вниз)?|вниз|следующая страница|переверни страничку|(?:scroll|page) down|next page|turn the page)$/iu],
  ['up',/^(?:(?:листай |пролистай |прокрути )?(?:страницу )?вверх|предыдущая страница|(?:scroll|page) up|previous page)$/iu]
]
export function controlFor(input) {
  guard(input)
  const phrase=stripName(input).toLowerCase().replace(/ё/g,'е').replace(/^(?:пожалуйста|please)[, ]+/,'')
    .replace(/[?!.,]+$/,'').replace(/[, ]+(?:пожалуйста|please)$/,'').trim().replace(/\s+/g,' ')
  const personal=personalControl(stripName(input))
  if(personal)return personal
  for (const [action,re] of scrollPatterns) if(re.test(phrase))return {type:'scroll',action}
  for (const [action,re] of mediaPatterns) if(re.test(phrase))return {type:'media',action}
  return null
}
export function quick(input, host=window){
  const cmd=controlFor(input)
  if(!cmd)return ''
  const {type,action}=cmd
  if(type==='scroll'){
    const behavior=host.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
    const page=host.document.scrollingElement||host.document.documentElement
    const focused=host.document.querySelector('#iskraLog:not([hidden])')
    const view=focused&&focused.scrollHeight>focused.clientHeight ? focused:page
    const height=view===page?host.innerHeight:view.clientHeight
    const top=action==='top'?0:action==='bottom'?view.scrollHeight:view.scrollTop+(action==='up'?-1:1)*height*.7
    if(view===page)host.scrollTo({top,behavior})
    else view.scrollTo({top,behavior})
    return t('Прокрутка в Pulse.','Scrolling in Pulse.')
  }
  const reply=mediaCommand(action)
  if(reply)return reply
  if(host.PulseAndroid?.media&&['play','pause','toggle','next','previous','quieter','louder'].includes(action)){
    const sent=host.PulseAndroid.media(action)
    return sent===false ? t('Плеер недоступен.','Player unavailable.') : t('Команда передана Android.','Sent to Android.')
  }
  if(['louder','quieter'].includes(action))return t('Используйте кнопки громкости телефона.','Use the volume buttons on your phone.')
  return t('Выберите файл в разделе «Аудио» или «Видео».','Choose a file in Audio or Video.')
}

// Name matching is local. Unmatched speech is not saved or sent to a model.
export function createStandby({listen,speak,stopVoice,onCommand,indicator,active,now=Date.now,
  pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  let seq=0,running=false,deadline,followUntil
  function stop(){
    ++seq
    if(!running)return
    running=false
    clearTimeout(deadline)
    stopVoice()
    indicator('')
  }
  async function start(){
    if(running)return
    const session=++seq
    running=true;followUntil=0
    const name=assistantName()
    const live=()=>running&&seq===session&&active()
    deadline=setTimeout(()=>{if(seq===session)stop()},10*60*1000)
    let empty=0
    try{
      while(live()){
        const next=now()<followUntil
        indicator(next?t('Слушаю команду…','Listening for a command…'):t('Скажите «','Say “')+name+t('»','”'))
        const text=await listen()
        if(!live())break
        if(!text){
          if(++empty>=3)throw Error(t('Тишина. Ожидание остановлено.','No speech. Standby stopped.'))
          await pause(650)
          continue
        }
        empty=0
        if(/^(?:стоп|stop|замолчи|останови ожидание|выключи микрофон|stop listening|stop standby)[.!?]*$/iu.test(text))break
        const matched=wakeMatch(text,name)
        if(matched===null&&(!next||now()>=followUntil)){await pause(320);continue}
        const command=matched===null?text:matched
        if(/^(?:стоп|замолчи|отмена|stop|cancel|stop listening|выключи микрофон)[.!?]*$/iu.test(command))break
        followUntil=0
        if(!command){
          const greeting=t('Да, слушаю.','I’m listening.')
          indicator(greeting)
          await speak(greeting)
          if(!live())break
          followUntil=now()+12000
        }else{
          indicator(t('Проверяю…','Checking…'))
          const keep=await onCommand(command)
          if(!live()||!keep)break
        }
        await pause(400)
      }
    }finally{if(session===seq)stop()}
  }
  return {start,stop,get running(){return running}}
}
