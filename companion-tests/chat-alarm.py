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
    assert not errors,errors
    browser.close()
