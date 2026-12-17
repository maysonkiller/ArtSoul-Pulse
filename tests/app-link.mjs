import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {appLinks} from '../www/app-link.js'
import {mountLauncher} from '../www/launcher.js'

const iphone={userAgent:'Mozilla/5.0 (iPhone) Safari'}
const ipad={userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:5}
const android={userAgent:'Mozilla/5.0 (Linux; Android) Chrome'}
const pc={userAgent:'Mozilla/5.0 (Windows NT 10.0) Chrome'}
const players={
 youtube:['www.youtube.com','vnd.youtube','com.google.android.youtube','results?search_query='],
 music:['music.youtube.com','vnd.youtube.music','com.google.android.apps.youtube.music','search?q='],
 apple:['music.apple.com','music','com.apple.android.music','search?term=']
}

for(const [kind,[host,scheme,packageName,search]] of Object.entries(players)){
 test(kind+' targets the installed app on mobile with a separate web action',()=>{
  for(const value of ['','Джаз & Blues / 東京','hey#Intent;scheme=evil;package=test;end']){
   const path='//'+host+'/'+(value?search+encodeURIComponent(value):'')
   const web='https:'+path
   const task={kind,value}
   for(const nav of [iphone,ipad,'ios']){
    assert.deepEqual(appLinks(task,nav),{primary:scheme+':'+path,web})
   }
   const intent=appLinks(task,android)
   assert.deepEqual(appLinks(task,'android'),intent)
   assert.deepEqual(intent,{primary:'intent:'+path+'#Intent;scheme=https;package='+packageName+';end',web})
   assert.equal(intent.primary.split('#').length,2)
   assert.ok(!intent.primary.includes('browser_fallback_url'))
   assert.deepEqual(appLinks(task,pc),{primary:web,web:null})
  }
 })
}

test('only typed actions receive a scheme, and an arbitrary web URL cannot become an intent',()=>{
 for(const nav of [iphone,android]){
  assert.deepEqual(appLinks({kind:'telegram',value:''},nav),{primary:'tg://',web:'https://web.telegram.org/'})
  assert.deepEqual(appLinks({kind:'telegram',value:'@Newsfeed'},nav),{primary:'tg://resolve?domain=Newsfeed',web:'https://t.me/Newsfeed'})
  assert.deepEqual(appLinks({kind:'sms',value:''},nav),{primary:'sms:',web:null})
  const url='https://music.youtube.com/'
  assert.deepEqual(appLinks({kind:'web',value:url},nav),{primary:url,web:null})
  for(const [kind,value] of [['telegram','login'],['sms','?body=hi'],['web','intent://abc'],['music','password'],
      ['apple','jazz\nhello'],['youtube','a'.repeat(201)],['__proto__',''],['constructor','']]){
    assert.throws(()=>appLinks({kind,value},nav))
  }
 }
})

function setup(t,nav){
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true})
 const win=dom.window
 const root=win.document.querySelector('main')
 Object.defineProperty(win.navigator,'userAgent',{value:nav.userAgent})
 const saved=['window','document','navigator'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])
 for(const [key,value] of [['window',win],['document',win.document],['navigator',win.navigator]]){
  Object.defineProperty(globalThis,key,{configurable:true,value})
 }
 t.after(()=>{
  win.close()
  for(const [key,d] of saved){
   if(d)Object.defineProperty(globalThis,key,d)
   else delete globalThis[key]
  }
 })
 return root
}

test('launcher exposes the app as the primary link and the website as an explicit choice',t=>{
 const root=setup(t,iphone)
 for(const kind of ['music','youtube','apple','telegram','sms']){
  const task={kind,value:''}
  const cleanup=mountLauncher(root,task,{native:false})
  const {primary,web}=appLinks(task,iphone)
  assert.equal(root.querySelector('#launch-go').getAttribute('href'),primary)
  assert.equal(root.querySelector('#launch-web')?.href??null,web)
  cleanup()
 }
 assert.throws(()=>mountLauncher(root,{kind:'music',value:'test'},{native:false}))
 assert.throws(()=>mountLauncher(root,{kind:'web'},{native:false}))
})

test('native bridge receives only a fixed kind and has no implicit browser retry',t=>{
 const root=setup(t,iphone),calls=[]
 window.webkit={messageHandlers:{pulseLaunch:{postMessage:value=>calls.push(value)}}}
 const cleanup=mountLauncher(root,{kind:'music',value:''},{native:true})
 const website=root.querySelector('#launch-web')
 website.onclick=event=>{event.preventDefault();assert.fail('automatic web launch')}
 root.querySelector('#launch-go').click()
 assert.deepEqual(calls,[{kind:'music'}])
 assert.equal(website.href,'https://music.youtube.com/')
 assert.equal(website.target,'_blank')
 cleanup()
 cleanup.launch()
 assert.equal(calls.length,1)
})
