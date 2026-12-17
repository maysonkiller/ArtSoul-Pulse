// Locale decisions are stable for the open page. The worker has no DOM, no
// assistant settings and no access to the owner's phone.
const browser = typeof window !== 'undefined' && !!window.document
function readSetting(key) {
  try { return browser ? window.localStorage.getItem('pulse-' + key) : null } catch { return null }
}
function writeSetting(key,value) {
  if (!browser) throw Error('Storage unavailable')
  if (value) window.localStorage.setItem('pulse-'+key,value)
  else window.localStorage.removeItem('pulse-'+key)
}
export function deviceLanguages() {
  if (!browser) return ['ru-RU']
  const nav = window.navigator
  let native
  try { native=window.PulseIOSLanguage || window.PulseAndroid?.deviceLocale?.() } catch {}
  return [native,...(nav.languages || []),nav.language].filter(x=>typeof x==='string' && x.length>0)
}
export const preference = ['ru','en'].includes(readSetting('language')) ? readSetting('language') : 'auto'
export function pickLocale(list,choice='auto') {
  const valid = []
  for (const tag of list) {
    try { valid.push(...Intl.getCanonicalLocales(tag.replace(/_/g,'-'))) } catch {}
  }
  const base = (choice==='ru'||choice==='en') ? choice :
    valid.map(tag=>tag.split('-')[0]).find(code=>['ru','en'].includes(code)) || 'en'
  return valid.find(tag=>tag.startsWith(base+'-')) || (base==='ru'?'ru-RU':'en-US')
}
const testing = typeof process !== 'undefined' && !!process.versions?.node
const override = testing && globalThis.PULSE_TEST_LANG
export const locale = pickLocale(deviceLanguages(),override || (testing ? 'ru' : preference))
export const lang = locale.split('-')[0]
export const isEN = lang==='en'
export const t = (ru,en) => isEN ? en : ru
export const defaultName = t('Искра','Iskra')
export function validName(name) {
  if (typeof name !== 'string') return false
  const value=name.trim().normalize('NFC')
  return /^[\p{L}][\p{L}\p{M}]{1,19}(?:[ -][\p{L}][\p{L}\p{M}]{0,15})?$/u.test(value) &&
    [...value].length<=24 &&
    !/^(?:пауза|громче|тише|да|нет|отмена|открой|стоп|start|stop|yes|no|play|pause|next|back|open|cancel|позвони|phone|пароль|password|pin|пин)$/iu.test(value)
}
export function assistantName() {
  const saved=readSetting('name')
  return validName(saved) ? saved : defaultName
}
export function savePreferences(choice,name) {
  if(!['auto','ru','en'].includes(choice) || (name.trim()&&!validName(name))) {
    throw Error(t('Выберите имя из 2–24 букв, без цифр и команд.','Choose a name of 2–24 letters, without digits or commands.'))
  }
  writeSetting('name',name.trim().normalize('NFC'))
  writeSetting('language',choice==='auto'?'':choice)
}
export function stripGreeting(text) {
  return text.replace(/^(?:hey|hi|hello|ok(?:ay)?|окей|эй|слушай|привет|алло|алё|ало|здравствуй(?:те)?)[\s,:;.!?…—–-]+/iu,'')
}
export function wakeMatch(input,name=assistantName()) {
  if(typeof input!=='string'||!validName(name))return null
  // A greeting is optional. Standby still requires the whole configured name.
  const text=stripGreeting(input.trim().normalize('NFC'))
  const re=new RegExp('^'+name.trim().normalize('NFC').replace(/ /g,'\\s+')+'(?=$|[\\s,:;.!?…—–-])','iu')
  const hit=re.exec(text)
  return hit ? text.slice(hit[0].length).replace(/^[\s,:;.!?…—–-]+/u,'').trim() : null
}
export function stripName(text) {
  return wakeMatch(text) ?? text
}
