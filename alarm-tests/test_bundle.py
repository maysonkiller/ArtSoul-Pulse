"""Packaged Android UI smoke tests using Chromium with mock intents and permission prompts."""
import mimetypes
import re
import shutil
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://appassets.androidplatform.net"
MOCK = """
window.shared = "Будильник на 07:10";
window.utterances = [];
window.intents = [];
window.launchable = true;
window.dictation = "Разбуди меня в семь утра";
window.bg = {available:true, active:false, until:0, reason:'idle'};
window.PulseAndroid = {
  deviceLocale(){ return navigator.language; },
  setLanguage(value){ window.nativeLanguage=value; },
  media(command){ intents.push(['media',command]); return true; },
  launchKnown(kind){ intents.push(['launch',kind]); return window.launchable; },
  launchSearch(kind,query){ intents.push(['search',kind,query]); return window.launchable; },
  openMusic(kind,query){ intents.push(['legacy-search',kind,query]); },
  openApp(label){ intents.push(['app',label]); },
  backgroundState(){ return JSON.stringify(window.bg); },
  startBackground(name,minutes){
    intents.push(['background',name,minutes]);
    window.bg={available:true,active:true,until:Date.now()+minutes*60000,reason:'listening'};
    window.dispatchEvent(new CustomEvent("pulse-background",{detail:bg}));
  },
  stopBackground(){
    window.bg={available:true,active:false,until:0,reason:'stopped'};
    window.dispatchEvent(new CustomEvent("pulse-background",{detail:bg}));
  },
  takeSharedText(){ const text = window.shared; window.shared = ""; return text; },
  listen() { window.dispatchEvent(new CustomEvent("pulse-voice", {detail:window.dictation})); },
  stopListening() {},
  speak(text, id) {
    utterances.push(text);
    window.dispatchEvent(new CustomEvent("pulse-spoken", {detail: {id,ok:true}}));
  },
  stopSpeaking() {},
  pickPhone() { window.dispatchEvent(new CustomEvent("gala-phone", {detail:"+12025550123"})); },
  setAlarm(hour,minute,target){ intents.push([hour,minute,new Date(target).toISOString()]); },
  showAlarms(){ intents.push("manual"); }
}
"""


def run(path, www):
    java = (ROOT / 'android/MainActivity.java').read_text()
    policy = java.split('String POLICY = ', 1)[1].split('";', 1)[0] + '"'
    csp = ''.join(re.findall('"(.*?)"', policy))
    errors = []
    with zipfile.ZipFile(path) as apk, sync_playwright() as pw:
        if www:
            for file in www.iterdir():
                if file.is_file() and file.name != "sw.js" and file.suffix in (
                  ".js", ".css", ".html", ".svg", ".png", ".webmanifest", ".woff2", ".json"
                ):
                    assert file.read_bytes() == apk.read("assets/" + file.name), file
        assert 'assets/sw.js' not in apk.namelist()
        assert apk.getinfo('assets/gguf.js').file_size > 100000
        assert not any(name.lower().endswith(('.gguf','.p12','.jks','.pem')) for name in apk.namelist())

        def reply(route):
            url = route.request.url
            name = "assets" + urlparse(url).path
            if not url.startswith(ORIGIN + "/") or name not in apk.namelist():
                errors.append(url)
                route.abort()
                return
            mime = mimetypes.guess_type(name)[0] or 'application/octet-stream'
            route.fulfill(body=apk.read(name), content_type=mime, headers={"Content-Security-Policy":csp})

        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        for native in [True,False]:
            page = browser.new_page(viewport={"width":360,"height":740}, is_mobile=True,
                                    timezone_id='Europe/Warsaw', locale='ru-RU')
            page.set_default_timeout(4000)
            page.route("**/*", reply)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.on("dialog", lambda dialog: dialog.accept())
            page.clock.install(time="2026-03-28T22:29:00Z")
            page.clock.pause_at("2026-03-28T22:30:00Z")
            if native:
                page.add_init_script(MOCK)
            page.goto(ORIGIN + "/index.html")
            page.wait_for_selector("#command")
            if native:
                assert page.input_value("#command") == "Будильник на 07:10"
                assert not page.locator('#alarm-time').count()
                page.click("#speak")
                page.wait_for_selector('#alarm-time')
                assert page.input_value("#alarm-time") == "07:00"
                assert page.text_content("#sleep-time") == "06:30:00"
                assert 'На сон' in page.evaluate('utterances.at(-1)')
                # The explicit request opens the native review exactly once.
                # Android only hands it to Clock after a separate confirmation.
                assert page.evaluate('intents') == [[7,0,"2026-03-29T05:00:00.000Z"]]
                page.clock.fast_forward(5100)
                assert page.text_content('#sleep-time') == '06:29:55'
                assert page.evaluate('intents') == [[7,0,"2026-03-29T05:00:00.000Z"]]
                page.evaluate('window.dictation="На семь тридцать утра"')
                page.click('#say')
                assert page.input_value("#alarm-time") == "07:30"
                assert page.text_content("#sleep-time") == "06:59:55"
                page.evaluate('window.dictation="Сколько спать"')
                page.click('#say')
                assert 'До 07:30' in page.evaluate('utterances.at(-1)')
                assert len(page.evaluate('intents')) == 1
                page.evaluate('window.dictation="Передай в часы"')
                page.click('#say')
                assert page.evaluate('intents.at(-1)') == [7,30,"2026-03-29T05:30:00.000Z"]
                page.fill('#alarm-time','02:30')
                assert page.is_visible('#sleep-error')
                assert page.is_disabled('#alarm-set')
                page.fill('#alarm-time','23:45')
                page.select_option('#alarm-day', 'tomorrow ')
                page.click('#alarm-set')
                assert page.evaluate('intents.at(-1)') == "manual"
                page.click('[data-hours="8"]')
                assert page.input_value('#alarm-time') == '08:31'
                assert page.text_content('#sleep-time') == '08:00:55'
                page.evaluate("window.dispatchEvent(new Event('gala-lock'))")
                page.wait_for_selector("#command")
                assert not page.locator('#alarm-time').count()
                page.evaluate('window.shared="Будильник через час"; window.dispatchEvent(new Event("gala-shared"))')
                assert page.input_value("#command") == "Будильник через час"
                assert len(page.evaluate('intents')) == 3
                page.fill('#command','')
                page.click('#contact')
                page.click('#nativePick')
                assert page.input_value('#value') == '+12025550123'
                page.click('#prepare')
                page.click('#allow')
                assert page.get_attribute('#open','href') == 'tel:+12025550123'
                page.evaluate("window.dispatchEvent(new Event('gala-lock'))")
                assert not page.locator('#open').count()
            else:
                page.fill('#command','Будильник через восемь часов')
                page.click('#go')
                assert page.input_value('#alarm-time') == '08:30'
                assert page.text_content('#sleep-time') == "08:00:00"
                assert not page.is_visible('#alarm-set')
                assert 'только расчёт' in page.text_content('#alarm-help')
                page.fill('#alarm-time','23:31')
                page.clock.fast_forward(61000)
                assert page.is_visible('#sleep-error')
                page.click('#alarm-back')
                page.wait_for_selector('#command')
            page.close()
        page = browser.new_page(viewport={"width":360,"height":740}, is_mobile=True, locale="en-GB",
                                user_agent="Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 Mobile Safari/537.36",
                                timezone_id="Europe/Warsaw")
        page.clock.install(time="2026-03-28T22:29:00Z")
        page.clock.pause_at("2026-03-28T22:30:00Z")
        page.route("**/*", reply)
        page.set_default_timeout(4000)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.add_init_script(MOCK + """
           window.shared = "";
           window.dictation = "Wake me up at 7 AM";
        """)
        connected = b"PulseChatPlan" in apk.read("classes.dex")
        if connected:
            page.add_init_script("""
                window.PulseChatPlan = {
                  status(){ return JSON.stringify({state:"offline",registered:false,signedIn:false}) }
                };
                window.PulseReader = {openReader(url){ intents.push(["reader",url]) }};
            """)
        page.goto(ORIGIN + "/index.html")
        page.wait_for_selector("#command")
        assert page.evaluate("window.nativeLanguage") == "en"
        page.click("#speak")
        assert page.input_value("#alarm-time") == "07:00"
        assert page.evaluate("intents.splice(0)") == [[7,0,"2026-03-29T05:00:00.000Z"]]
        page.click("#alarm-back")
        page.click("#tab-shield")
        assert page.is_visible("#planPanel") == connected
        page.fill("#assistantName", "Jarvis")
        page.click("#prefsSave")
        assert page.evaluate("intents") == []
        page.click("#bgStart")
        assert page.evaluate("intents.at(-1)") == ["background","Jarvis",15]
        assert page.is_visible("#bgStop")
        page.click("#bgStop")
        assert not page.evaluate("window.bg.active")
        page.click("#tab-home")
        page.evaluate('window.dictation="Jarvis, next track"')
        page.click("#speak")
        assert page.evaluate("intents.at(-1)") == ["media","next"]
        # "Gallery" is a built-in photo picker command, so choose a label
        # outside the built-in actions to exercise the exact app lookup.
        page.evaluate('window.dictation="Open app Calculator"')
        page.click("#speak")
        assert page.evaluate("intents.at(-1)") == ["app","Calculator"]
        # A missing native app must leave the page in Pulse until the user
        # explicitly chooses the separate website link. Also test a manual retry.
        page.evaluate("window.launchable=false; intents.length=0")
        for app, kind in [("YouTube Music","music"), ("YouTube","youtube"), ("Apple Music","apple"),
                          ("Telegram","telegram"), ("Messages","sms")]:
            page.evaluate("command => window.dictation=command", "Open " + app)
            page.click("#speak")
            assert page.evaluate("intents.splice(0)") == [["launch",kind]]
            assert page.is_visible("#launch-web") == (kind != "sms")
            if kind == "music":
                assert "Could not open" in page.text_content("#launch-info")
                page.evaluate("window.launchable=true")
            page.click("#launch-go")
            assert page.evaluate("intents.splice(0)") == [["launch",kind]]
            assert page.url == ORIGIN + "/index.html"
            page.click("#back")
        for app, kind in [("YouTube Music","music"), ("YouTube","youtube"), ("Apple Music","apple")]:
            page.evaluate("command => window.dictation=command", "Find jazz on " + app)
            page.click("#speak")
            assert page.evaluate("intents.splice(0)") == [["search",kind,"jazz"]]
            assert page.url == ORIGIN + "/index.html"
        page.fill("#command","Open Telegram @example")
        page.click("#go")
        page.click("#prepare")
        page.click("#allow")
        assert page.evaluate("intents") == []
        assert page.get_attribute("#open-web","href") == "https://t.me/example"
        page.evaluate("window.launchable=false")
        page.click("#open")
        assert page.evaluate("intents.splice(0)") == [["search","telegram","example"]]
        assert page.is_visible("#open-web")
        page.evaluate("window.launchable=true")
        page.click("#open")
        assert page.evaluate("intents.splice(0)") == [["search","telegram","example"]]
        assert page.url == ORIGIN + "/index.html"
        page.click("#back")
        page.evaluate('window.dictation="Jarvis, play song Aurora"')
        page.click("#standby")
        page.wait_for_function('intents.at(-1)[0] === "search"')
        assert page.evaluate("intents.at(-1)") == ["search","music","Aurora"]
        page.fill("#command", "https://en.wikipedia.org/wiki/Paris")
        page.click("#go")
        page.click("#prepare")
        assert not page.locator("#read-voice").count()
        page.click("#allow")
        assert page.is_visible("#read-voice") == connected
        assert page.evaluate("intents.at(-1)") == ["search","music","Aurora"]
        if connected:
            page.click("#read-voice")
            assert page.evaluate("intents.at(-1)") == ["reader","https://en.wikipedia.org/wiki/Paris"]
            assert page.is_disabled("#read-voice")
        page.close()
        browser.close()
        assert not errors, errors
        print("PASS: packaged web UI, shared text, mocked voice and contact events, countdown, DST, dates, expiry, browser preview, lock, RU/EN, background controls, app and music handoffs")


if __name__ == '__main__':
    run(sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else None)
