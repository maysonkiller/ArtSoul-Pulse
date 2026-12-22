// Native-only, foreground command lab. Only per-target open preferences persist locally.
const phrases=new Map(Object.entries({
 'otwórz aparat':'camera','otwórz kamerę':'camera','открой камеру':'camera',
 'otwórz kamerę pulse':'camera','otwórz aparat pulse':'camera','открой камеру pulse':'camera','открой камеру пульс':'camera',
 'otwórz budzik':'clock','otwórz zegar':'clock','открой будильник':'clock','открой часы':'clock',
 'otwórz kamerę systemową':'stock','otwórz aparat systemowy':'stock','открой системную камеру':'stock',
 'ustaw budzik na siódmą':'seven','ustaw budzik na 7':'seven','поставь будильник на семь':'seven','поставь будильник на 7':'seven'
}));
export function intentFor(s){
 if(typeof s!=='string'||s.length>96)return null;
 return phrases.get(s.normalize('NFC').trim().toLowerCase().replace(/[.!?]+$/u,'').trim().replace(/\s+/gu,' '))||null
}
const opens=['camera','clock','stock'],modes=['ask','always','deny'];
export function openMode(storage,action,target){if(!opens.includes(action)||!target||target==='-')return 'ask';try{const v=storage?.getItem('pulse.open.v1/'+action+'/'+target);return modes.includes(v)?v:'ask'}catch{return 'ask'}}
export function setMode(storage,action,target,v){if(!opens.includes(action)||!target||target==='-'||!modes.includes(v))return false;
 try{const k='pulse.open.v1/'+action+'/'+target;if(v==='ask')storage.removeItem(k);else storage.setItem(k,v);return true}catch{return false}}
export function attachLab(host=window, doc=document){
 const a=host.PulseAndroid,i=host.webkit?.messageHandlers;
 if(typeof a?.nativeLab!=='function'&&!i?.pulseNativeLab)return;
 const wrap=doc.createElement('details'), label=doc.createElement('summary');wrap.id='pulse-native-lab';label.textContent='Pulse · Kamera i budzik / Камера и будильник';wrap.append(label);
 const el=(t,s)=>{let n=doc.createElement(t);n.textContent=s;wrap.append(n);return n};
 const lang=el('select','');for(const [v,s] of [['pl','Polski'],['ru','Русский']]){let o=doc.createElement('option');o.value=v;o.textContent=s;lang.append(o)}
 const langPL=()=>lang.value==='pl',name=(pl,ru)=>langPL()?pl:ru;
 const desc=el('p',''),input=el('input','');input.type='text';input.autocomplete='off';input.spellcheck=false;input.maxLength=96;
 const speak=el('button',''),review=el('button',''),confirm=el('button',''),cancel=el('button',''),msg=el('p','');msg.setAttribute('role','status');
 const info=el('div',''),titles=()=>({camera:name('Kamera Pulse','Камера Pulse'),stock:name('Aparat systemowy','Системная камера'),clock:name('Budzik systemowy','Системный будильник'),seven:name('Ustawienie alarmu','Поставить будильник'),listen:name('Mowa lokalna','Локальная речь')});
 let action=null,token=null,timer,catalog={},modeTarget,shortcutUntil=0;
 const storage=()=>{try{return host.localStorage}catch{return null}};
 const nonce=()=>{try{if(host.crypto?.randomUUID)return host.crypto.randomUUID();const b=host.crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-')}catch{return null}};
 const stop=()=>{shortcutUntil=0;host.clearTimeout(timer);action=null;token=null;modeTarget=null;confirm.hidden=cancel.hidden=true;speak.disabled=false;msg.textContent=''};
 const send=(kind,arg)=>{if(a)a.nativeLab(kind,arg);else i.pulseNativeLab.postMessage({kind,arg})};
 const current=(act)=>catalog[act]||{s:'unknown',k:'-'};
 const populate=(o)=>{catalog=o&&typeof o==='object'?o:{};info.replaceChildren();
   const h=doc.createElement('h3');h.textContent=name('Możliwości i zgody','Возможности и разрешения');info.append(h);
   for(const [key,title] of Object.entries(titles())){let row=doc.createElement('div'),lab=doc.createElement('label'),target=current(key),st={ready:name('Dostępne','Доступно'),permission:name('Wymaga uprawnienia','Нужно разрешение'),unsupported:name('Nieobsługiwane','Не поддерживается'),device:name('Rozpoznawanie na urządzeniu; sprawdzimy język przy użyciu','Локальная служба есть; язык проверяется при запуске')};lab.textContent=title+': '+(st[target.s]||name('Nie sprawdzono','Не проверено'));row.append(lab);
    if(opens.includes(key)&&target.k&&target.k!=='-'&&target.s!=='unsupported'){let sel=doc.createElement('select');sel.setAttribute('aria-label',title);for(const [v,title] of [['ask',name('Pytaj','Спрашивать')],['always',name('Zawsze zezwalaj na otwarcie','Всегда разрешать открытие')],['deny',name('Zabroń','Запретить')]]){let op=doc.createElement('option');op.value=v;op.textContent=title;sel.append(op)}
     sel.value=openMode(storage(),key,target.k);sel.onchange=()=>{stop();if(!setMode(storage(),key,target.k,sel.value)){sel.value='ask';msg.textContent=name('Nie zapisano zgody','Настройка не сохранена')}};row.append(sel)}
    info.append(row)}
 };
 const caps=()=>{catalog={};info.replaceChildren();if(a){try{populate(JSON.parse(a.labCapabilities(lang.value)))}catch{populate({})}}else send('catalog',lang.value)};
 const draw=()=>{stop();input.value='';desc.textContent=name('Powiedz lub wpisz: „Otwórz aparat”, „Otwórz budzik” albo „Ustaw budzik na siódmą”. Dźwięk nie jest wysyłany.','Скажи или введи: «Открой камеру», «Открой будильник» или «Поставь будильник на семь». Звук не отправляется.');input.setAttribute('aria-label',name('Polecenie','Команда'));speak.textContent=name('Mów lokalnie','Говорить локально');review.textContent=name('Wykonaj polecenie','Выполнить команду');confirm.textContent=name('Potwierdź','Подтвердить');cancel.textContent=name('Anuluj','Отмена');if(wrap.open)caps()};
 const foreground=()=>doc.visibilityState!=='hidden';
 const execute=(v,key)=>{const latest=current(v);stop();input.value='';const isOpen=opens.includes(v);
   if(!wrap.open||!foreground()||(isOpen&&(!['ready','permission'].includes(latest.s)||key!==latest.k))){msg.textContent=name('Cel już niedostępny. Powtórz polecenie.','Цель больше недоступна. Повтори команду.');return}
   if(isOpen&&openMode(storage(),v,key)==='deny'){msg.textContent=name('Otwarcie zablokowane.','Открытие запрещено.');return}
   // Bind a stored allowance to the exact currently resolved target; native rechecks before launching.
   send(v,lang.value+(isOpen?'|'+key:''))
 };
 const prepare=()=>{stop();if(!wrap.open||!foreground())return;action=intentFor(input.value);if(!action){msg.textContent=name('Nie rozpoznano polecenia. Nic nie wykonano.','Команда не распознана. Ничего не выполнено.');return}
  let v=action,target=current(v),isOpen=opens.includes(v);
  if(target.s==='unknown'){action=null;msg.textContent=name('Brak potwierdzonej możliwości.','Возможность не подтверждена.');return}
  if(target.s==='unsupported'){action=null;msg.textContent=(v==='clock'||v==='stock') ? name('Brak bezpośredniego otwarcia w tym systemie. Użyj aplikacji Zegar/Aparat lub własnego skrótu Otwórz aplikację.','Прямое открытие здесь недоступно. Используй системное приложение или собственную команду «Открыть приложение».') : name('Nieobsługiwane.','Не поддерживается.');return}
  modeTarget=target.k;let allowed=isOpen&&openMode(storage(),v,target.k);
  if(allowed==='deny'){stop();msg.textContent=name('Otwarcie zablokowane.','Открытие запрещено.');return}
  if(allowed==='always'){execute(v,target.k);return}
  msg.textContent=v==='seven'?name('Sprawdzić najbliższą 07:00?','Проверить ближайшие 07:00?'):name('Otworzyć: ','Открыть: ')+titles()[v]+'?';confirm.hidden=cancel.hidden=false;timer=host.setTimeout(()=>{stop();input.value=''},45000)
 };
 input.addEventListener('input',stop);lang.onchange=draw;review.onclick=prepare;cancel.onclick=draw;
 confirm.onclick=()=>{if(action&&!confirm.hidden&&wrap.open)execute(action,modeTarget)};
 speak.onclick=()=>{stop();input.value='';if(!wrap.open||!foreground())return;if(current('listen').s==='unsupported'){msg.textContent=name('Brak lokalnej obsługi. Wpisz polecenie.','Локальное распознавание недоступно. Введи команду.');return}
  token=nonce();if(!token){msg.textContent=name('Wpisz polecenie.','Введи команду.');return}const id=token;speak.disabled=true;msg.textContent=name('Rozpoznawanie na urządzeniu…','Распознавание на устройстве…');timer=host.setTimeout(()=>{if(token===id){stop();msg.textContent=name('Brak wyniku. Wpisz polecenie.','Нет результата. Введи команду.')}},48000);send('listen',lang.value+':'+id)};
 host.addEventListener('pulse-lab-catalog',e=>{if(!wrap.open||e.detail?.lang!==lang.value)return;populate(e.detail.items);
    const valid=shortcutUntil>Date.now();shortcutUntil=0;if(valid){input.value=name('Otwórz aparat','Открой камеру');prepare()}});
 host.addEventListener('pulse-lab-shortcut',e=>{
    if(!i?.pulseNativeLab||e.detail!=='camera'||!foreground())return;stop();wrap.open=true;shortcutUntil=Date.now()+4000;caps();
 });
 host.addEventListener('pulse-lab-transcript',e=>{if(!wrap.open||!token||!e.detail||e.detail.id!==token)return;stop();input.value=e.detail.text||'';if(input.value)prepare();else msg.textContent=name('Brak lokalnego rozpoznawania lub uprawnienia. Wpisz polecenie.','Нет локального распознавания или разрешения. Введи команду.')});
 host.addEventListener('pulse-lab-status',e=>{if(e.detail==='missing'){msg.textContent=name('Cel działania niedostępny.','Цель недоступна.');caps()}});
 const leave=()=>{stop();input.value='';catalog={};info.replaceChildren()};
 doc.addEventListener('visibilitychange',()=>{if(!foreground())leave();else if(wrap.open)caps()});
 host.addEventListener('pagehide',leave);host.addEventListener('pageshow',()=>{if(wrap.open&&foreground())caps()});
 host.addEventListener('gala-lock',()=>{wrap.open=false;catalog={};info.replaceChildren();draw()});wrap.addEventListener('toggle',()=>{if(wrap.open)caps();else{stop();input.value=''}});
 draw();doc.body.append(wrap)
}
if(typeof window!=='undefined'&&typeof document!=='undefined')attachLab();
