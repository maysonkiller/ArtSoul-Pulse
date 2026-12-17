"""Offline responsive check in Chromium. No network, microphone or system alarm calls."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import mimetypes,shutil
root=Path(__file__).resolve().parents[1]/'www'
def local(route):
    key=urlparse(route.request.url).path.strip('/') or 'index.html'
    target=root/key
    if not route.request.url.startswith('https://pulse.test/') or target.parent!=root or not target.is_file():
        route.abort()
        return
    route.fulfill(body=target.read_bytes(),content_type=mimetypes.guess_type(key)[0] or 'application/octet-stream')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    errors=[]
    for locale,hh,width in [('ru-RU',740,430),('ru-RU',700,320),('en-GB',932,430)]:
        en=locale.startswith('en')
        page=browser.new_page(locale=locale,reduced_motion='reduce',is_mobile=True,has_touch=True,viewport={'width':width,'height':hh},timezone_id='Europe/Warsaw')
        page.route('**/*',local)
        page.set_default_timeout(3700)
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.clock.install(time='2026-12-17T22:58:00Z')
        page.clock.pause_at('2026-12-17T22:59:58Z')
        page.goto('https://pulse.test/?open=companion')
        page.wait_for_selector('#iskraText')
        page.fill('#iskraText','Wake me up tomorrow at 5 am' if en else 'Поставь будильник на 5 утра на завтра')
        page.click('#iskraSend')
        page.wait_for_selector('#iskraReview')
        assert page.evaluate("document.getElementById('iskraLog').lastElementChild.offsetHeight <= document.getElementById('iskraLog').clientHeight")
        assert '2026' in page.inner_text('#iskraLog')
        page.clock.fast_forward(2500)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        assert '05:00:00' in page.inner_text('#iskraReview')
        page.click('#iskraReview')
        page.wait_for_selector('#sleep-time')
        assert '05:00:00' in page.inner_text('#sleep-time')
        assert '18' in page.inner_text('#sleep-date')
        assert page.input_value('#alarm-time')=='05:00'
        print('PASS',locale,width,hh,'chat, countdown, review after midnight',page.inner_text('#sleep-date'))
        page.close()
    # Simulate the Chrome/iPhone API surface without using an actual device,
    # opening a microphone, navigating to another service or playing audio.
    page=browser.new_page(locale='ru-RU',reduced_motion='reduce',is_mobile=True,has_touch=True,
                          viewport={'width':320,'height':660}, user_agent='iPhone CriOS/123.0')
    page.route('**/*',local)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(3700)
    page.add_init_script("""
      window.confirm=()=>true
      window.attempts=0
      window.SpeechRecognition=class {
        start(){window.attempts++;window.rec=this;this.onstart()}
        abort(){}
      }
      window.replies=[]
      Object.defineProperty(window,'speechSynthesis',{value:{
        speak(utterance){
          replies.push(utterance.text)
          if(replies.length===1)utterance.onerror()
          else utterance.onend()
        },
        cancel(){}
      }})
    """)
    page.goto('https://pulse.test/?open=companion')
    page.wait_for_selector('#iskraTalk')
    assert page.is_visible('#iskraLive')
    page.click('#iskraTalk')
    page.evaluate("rec.onresult({results:[{0:{transcript:'Открой камеру'},isFinal:false}]})")
    assert page.inner_text('#iskraPartial')=='Открой камеру'
    assert not page.is_visible('#iskraLog')
    page.evaluate("rec.onend()")
    page.wait_for_selector('#iskraVoiceNote')
    assert page.is_visible('#iskraRetry')
    assert 'клавиатуры' in page.inner_text('#iskraVoiceNote')
    assert not page.input_value('#iskraText')
    page.click('#iskraTalk')
    assert page.evaluate('attempts')==1
    assert page.evaluate("document.activeElement.id")== 'iskraText'
    page.fill('#iskraText','Алло, Галя!')
    page.click('#iskraSend')
    page.wait_for_selector('#iskraVoiceNote')
    assert 'Озвучить' in page.inner_text('#iskraVoiceNote')
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    assert page.locator('#iskraVoiceNote').bounding_box()['y'] < page.locator('nav').bounding_box()['y']
    page.click('#iskraReplay')
    assert page.evaluate("replies.length===2 && replies[0]===replies[1] && replies[0].includes('на связи')")
    assert not page.is_visible('#iskraVoiceNote')
    print('PASS simulated iPhone browser, partial result, keyboard dictation, voice replay')
    # A final result can arrive well after transient browser activation expires.
    # Intercept the only HTTPS destination locally. Never invoke an OS picker.
    page.add_init_script("Object.defineProperty(navigator,'userActivation',{value:{isActive:false}})")
    page.add_init_script("""
      navigation.addEventListener('navigate', event => {
        if (event.destination.url.startsWith('vnd.youtube.music:')) {
          event.preventDefault()
          window.appLaunch=event.destination.url
        }
      })
    """)
    page.route('https://music.youtube.com/',lambda route:route.fulfill(body='Offline test',content_type='text/plain'))
    for text,selector in [
        ('Открой мне камеру', '.pm-media[data-mode=camera]'),
        ('Открой мне звук', '.pm-media[data-mode=audio]'),
        ('Открой сообщения', '#launch-go[href="sms:"]'),
        ('Алло, Галя, открой мне YouTube Music', '#launch-go[href="vnd.youtube.music://music.youtube.com/"]')
    ]:
        page.goto('https://pulse.test/?open=companion')
        page.click('#iskraTalk')
        page.evaluate("text=>rec.onresult({results:[{0:{transcript:text},isFinal:true}]})",text)
        page.wait_for_selector(selector)
        if 'YouTube Music' in text:
            assert page.evaluate('window.appLaunch') == 'vnd.youtube.music://music.youtube.com/'
            page.click('#launch-web')
            page.wait_for_url('https://music.youtube.com/')
        print('PASS',text)
    page.close()
    assert not errors,errors
    browser.close()
