"""Offline mobile layout and gesture test. Synthetic bridge, no accounts or audio."""
from pathlib import Path
import mimetypes
import os
import time
import shutil
import sys
import re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
screens = Path(sys.argv[1]) if len(sys.argv)>1 else None
if screens:
    screens.mkdir(exist_ok=True,parents=True)
base='https://pulse.test/'
bridge="""
window.calls=[];
window.waiting=false;
window.PulseAndroid={
 deviceLocale:()=>navigator.language,
 setLanguage:l=>calls.push(['lang',l]),
 takeSharedText:()=>'',
 speak:(text,id)=>{calls.push(['spoken',text]);dispatchEvent(new CustomEvent('pulse-spoken',{detail:{id,ok:true}}))},
 stopSpeaking:()=>{},
 listen:()=>{window.waiting=true},
 listenTurn:(id,device)=>{window.waiting=true;window.turn=id;calls.push(['mic',device])},
 stopListening:()=>{window.waiting=false},
 setAlarm:(h,m)=>calls.push(['alarm',h,m]),
 showAlarms:()=>calls.push(['clocks']),
 startBackground:(n,m)=>calls.push(['background',n,m]),
 stopBackground:()=>calls.push(['stop']),
 backgroundState:()=>JSON.stringify({active:false,available:true,reason:'idle'}),
 media:a=>{calls.push(['media',a]);return true},
 openMusic:(k,v)=>calls.push(['search',k,v]),
 openApp:l=>calls.push(['launch',l])
};
window.answer=text=>{waiting=false;dispatchEvent(new CustomEvent('pulse-voice',{detail:{text,id:turn}}))};
window.PulseReader={openReader:url=>calls.push(['reader',url])};
window.PulseChatPlan={
 status:()=>JSON.stringify({state:'ready',signedIn:true,registered:true}),
 send:(id,text,lang)=>{calls.push(['prompt',text,lang]);dispatchEvent(new CustomEvent('pulse-plan',{detail:{state:'ready',signedIn:true,id,text:'Open Telegram'}}))},
 cancel:()=>calls.push(['cancel'])
}
"""
def handle(route):
    name=urlparse(route.request.url).path.strip('/') or 'index.html'
    target=root/'www'/name
    if not route.request.url.startswith(base) or target.parent!=root/'www' or not target.is_file():
        route.abort()
        return
    route.fulfill(body=target.read_bytes(),content_type=mimetypes.guess_type(name)[0] or 'application/octet-stream',
        headers={"Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'none'; form-action 'none'"})
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROME') or shutil.which('chromium'))
    errors=[]
    for language,width in [('en-US',393),('ru-RU',375),('fr-FR',320)]:
        is_en=not language.startswith('ru')
        tag='en' if is_en else 'ru'
        name='Luna' if is_en else 'Коля'
        page=browser.new_page(locale=language,viewport={'width':width,'height':852},is_mobile=True,reduced_motion='reduce')
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('dialog',lambda d:d.accept())
        page.route('**/*',handle)
        page.add_init_script(bridge)
        page.set_default_timeout(3700)
        page.goto(base)
        page.wait_for_selector('#speak')
        assert page.locator('html').get_attribute('lang')==tag
        assert page.evaluate('calls[0]')==['lang',tag]
        def snap(key):
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), key
            if screens:
                page.screenshot(path=screens/(language+'-'+key+'.png'))
        def eventually(query,arg=None):
            until=time.monotonic()+4
            while time.monotonic()<until:
                try:
                    if page.evaluate(query,arg): return
                except Exception:
                    if not page.is_closed(): continue
                    raise
                time.sleep(.04)
            raise AssertionError((query, errors, page.evaluate('calls'),page.inner_text('#toast')))
        def say(text):
            eventually('window.waiting===true')
            page.evaluate('text=>answer(text)',text)
        def dictation(text):
            page.click('#speak' if page.locator('#speak').count() else '#say')
            say(text)
        page.click('#prefs')
        page.fill('#assistantName',name)
        page.click('#prefsSave')
        eventually('name=>localStorage.getItem("pulse-name")===name',arg=name)
        page.click('#tab-home')
        assert name in page.inner_text('#companion')
        snap('home')
        page.click('#standby')
        say('Next track')
        assert not page.evaluate('calls.some(c=>c[0]==="media")')
        say(name)
        assert page.evaluate('calls.some(c=>c[0]==="spoken")')
        say('Next track' if is_en else 'Толкни')
        assert page.evaluate('calls.at(-1)')==['media','next']
        snap('standby')
        say(name+(', find jazz on YouTube Music' if is_en else ', найди джаз в YouTube Music'))
        assert page.evaluate('calls.at(-1)')==['search','music','jazz' if is_en else 'джаз']
        assert page.is_hidden('#standby-bar')
        dictation('Open Spotify' if is_en else 'Открой Spotify')
        assert page.evaluate('calls.at(-1)')==['launch','Spotify']
        page.click('#prefs')
        snap('settings')
        page.click('#phrases summary')
        page.select_option('#dictationLocale','1')
        page.fill('#aliasInput','siguiente canción')
        page.select_option('#aliasAction','next')
        page.click('#phraseForm button')
        assert page.locator('#phraseList button').count()==1
        page.click('#tab-home')
        dictation('Siguiente canción!')
        assert page.evaluate('calls.at(-2)')==['mic',True]
        assert page.evaluate('calls.at(-1)')==['media','next']
        page.click('#prefs')
        page.click('#phrases summary')
        page.click('#phraseList button')
        assert not page.locator('#phraseList button').count()
        page.select_option('#dictationLocale','0')
        page.click('#bgStart')
        assert page.evaluate('calls.at(-1)')==['background',name,15]
        page.click('#planUse')
        page.wait_for_selector('#iskraText')
        assert name in page.inner_text('main h1')
        snap('assistant')
        page.fill('#iskraText','What is an antipode?' if is_en else 'Объясни явление полярного сияния')
        page.click('#iskraSend')
        eventually('document.querySelector("#iskraLog").textContent.includes("Open Telegram")')
        assert not page.locator('#iskraReview').count()
        page.evaluate("dispatchEvent(new Event('gala-lock'))")
        assert not page.locator('#iskraText').count()
        page.evaluate("dispatchEvent(new Event('pulse-talk'))")
        page.wait_for_selector('#iskraTalk')
        assert not page.evaluate('waiting')
        page.click('#tab-home')
        dictation('Read article Paris' if is_en else 'Читай статью Париж')
        page.click('#prepare')
        page.click('#allow')
        page.click('#read-voice')
        assert page.evaluate('calls.at(-1)[0]')=='reader'
        page.click('#tab-home')
        dictation('Wake me up at seven AM' if is_en else 'Разбуди меня в семь утра')
        assert page.input_value('#alarm-time')=='07:00'
        snap('alarm')
        dictation('Send to Clock' if is_en else 'Передай в часы')
        assert page.evaluate('calls.at(-1)')==['alarm',7,0]
        page.click('#tab-home')
        page.click('#prefs')
        page.select_option('#language', 'ru' if is_en else 'en')
        page.click('#prefsSave')
        eventually('tag=>document.documentElement.lang===tag',arg='ru' if is_en else 'en')
        assert name in page.inner_text('#companion')
        print('PASS',language,width)
        page.close()
    assert not errors,errors
    browser.close()
