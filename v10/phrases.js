import {t,deviceLanguages,locale} from './locale.js'
import {guard} from './core.js'
import {escape as e} from './ui.js'

// Only these local player and scroll commands can be aliased. No links, intents,
// server-side prompts or confirmation actions can be supplied from storage.
const actions={
 next:t('Следующий трек','Next track'),previous:t('Предыдущий трек','Previous track'),
 pause:t('Пауза','Pause'),play:t('Продолжить','Resume'),
 louder:t('Громче','Volume up'),quieter:t('Тише','Volume down'),
 restart:t('Воспроизвести сначала','Restart track'),repeat:t('Повтор','Repeat'),shuffle:t('Перемешать','Shuffle'),
 up:t('Прокрутить вверх','Scroll up'),down:t('Прокрутить вниз','Scroll down'),
 top:t('К началу страницы','Top of page'),bottom:t('К концу страницы','Bottom of page')
}
function read(key) {
 try{return window.localStorage.getItem('pulse-'+key)}catch{return null}
}
function save(key,value) {
 window.localStorage.setItem('pulse-'+key,value)
}
export function deviceVoice(){
 return read('use-device-voice')==='1'
}
export function speechTag() {
 if(deviceVoice()) {
  try{return Intl.getCanonicalLocales(deviceLanguages()[0].replace(/_/g,'-'))[0]||locale}catch{}
 }
 return locale
}
export function normalized(text) {
 return typeof text==='string'?text.trim().normalize('NFC').toLowerCase().replace(/ё/g,'е').replace(/[。!?.？！]+$/u,'').replace(/\s+/g,' '):''
}
export function validPhrase(value) {
 try{guard(value)}catch{return false}
 return typeof value==='string' && /^[\p{L}][\p{L}\p{M} ’'-]{1,39}$/u.test(value) &&
  !/^(?:да|нет|отмена|стоп|помощь|назад|выключи микрофон|останови ожидание|заблокируй пульс|stop|cancel|yes|no|help|back|stop listening|stop standby|lock pulse)$/iu.test(value)
}
export function mappings(data=read('shortcuts')){
 try{
  const entries=JSON.parse(data)
  if(Array.isArray(entries))return entries.slice(0,16).filter(pair=>Array.isArray(pair)&&pair.length===2&&validPhrase(pair[0])&&typeof pair[1]==='string'&&Object.hasOwn(actions,pair[1]))
 }catch{}
 return []
}
export function personalControl(input,items=mappings()){
 const phrase=normalized(input)
 const action=items.find(([k])=>normalized(k)===phrase)?.[1]
 if(!action||!Object.hasOwn(actions,action))return null
 return {type:['up','down','top','bottom'].includes(action)?'scroll':'media',action}
}
export function phraseMarkup(){
 return '<details id="phrases" class="prefs"><summary>'+t('Свои фразы и язык диктовки','My phrases and dictation language')+'</summary>'+
 '<p class="fine">'+t('Пока Pulse открыт, можно управлять плеером и прокруткой своими словами. Сохраните фразу без имени. Язык диктовки можно сменить отдельно от интерфейса.','Use your own words for playback and scrolling while Pulse is open. Leave out the wake name. Dictation language can differ from the interface.')+'</p>'+
 '<label for="dictationLocale">'+t('Язык распознавания','Speech recognition')+'</label><select id="dictationLocale">'+
 '<option value="0">'+t('Язык Pulse','Pulse language')+' · '+e(locale)+'</option><option value="1">'+t('Язык устройства','Device language')+' · '+(window.PulseIOSLanguage?'iOS':e(deviceLanguages()[0]||locale))+'</option></select>'+
 '<form id="phraseForm"><label for="aliasInput">'+t('Ваша фраза','Your phrase')+'</label><input id="aliasInput" autocomplete="off" maxlength="40" placeholder="'+t('Например, поехали','For example, let’s go')+'" required>'+
 '<label for="aliasAction">'+t('Что сделать','Action')+'</label><select id="aliasAction">'+
 Object.entries(actions).map(([v,label])=>'<option value="'+v+'">'+label+'</option>').join('')+'</select>'+
 '<button class="primary">'+t('Добавить фразу','Add phrase')+'</button></form><div id="phraseList"></div>'+
 '<p class="fine">'+t('До 16 фраз в настройках устройства. Не вводите секреты. Доступность языков зависит от диктовки телефона. В фоне работают только стандартные команды.','Save up to 16 phrases on this device. Avoid private information. Language support depends on your speech provider. Background controls use built-in commands only.')+'</p></details>'
}
export function bindPhrases(notify,reset) {
 const $=id=>document.getElementById(id)
 const language=$('dictationLocale')
 language.value=deviceVoice()?'1':'0'
 language.onchange=()=>{
  try{reset();save('use-device-voice',language.value);notify(t('Язык диктовки сохранён.','Dictation language saved.'))}
  catch{language.value=deviceVoice()?'1':'0';notify(t('Не удалось сохранить.','Could not save.'))}
 }
 function draw(){
  const pairs=mappings()
  const list=$('phraseList')
  list.innerHTML=pairs.map(([value,action],i)=>'<div class="aliasRow"><span>'+e(value)+' · '+actions[action]+'</span><button type="button" class="quiet" data-remove="'+i+'">'+t('Удалить','Remove')+'</button></div>').join('')
  for(const button of list.querySelectorAll('button'))button.onclick=()=>{
   try{save('shortcuts',JSON.stringify(pairs.filter((_,i)=>i!==Number(button.dataset.remove))));draw()}
   catch{notify(t('Не удалось удалить.','Could not remove.'))}
  }
 }
 $('phraseForm').onsubmit=event=>{
  event.preventDefault()
  const phrase=normalized($('aliasInput').value),action=$('aliasAction').value
  if(!validPhrase(phrase)||!Object.hasOwn(actions,action))return notify(t('Нужна фраза из 2–40 букв без цифр и слов остановки.','Use 2–40 letters without digits or stop commands.'))
  const pairs=mappings().filter(([key])=>normalized(key)!==phrase)
  if(pairs.length>=16)return notify(t('Удалите одну из 16 фраз.','Remove one of the 16 phrases first.'))
  try{
   save('shortcuts',JSON.stringify([...pairs,[phrase,action]]))
   $('aliasInput').value=''
   draw()
   notify(t('Фраза сохранена.','Phrase saved.'))
  }catch{notify(t('Не удалось сохранить.','Could not save.'))}
 }
 draw()
}
