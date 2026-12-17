import WebKit
import XCTest
@testable import Pulse

/// Run in an iOS simulator with Pulse as the test host. No private data is used.
final class BundleTests: XCTestCase {
    @MainActor
    func testBundledOriginCanLoadModulesEncryptAndOpenDatabase() async throws {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(Assets(), forURLScheme: Assets.scheme)
        config.websiteDataStore = .nonPersistent()
        let delegate = PageLoad()
        for name in ["pickPhone", "pulseListen", "pulseStopListening", "pulseSetAlarm", "pulseShowAlarms",
                     "pulseCapabilities", "pulseSettings", "pulseLaunch"] {
            config.userContentController.add(delegate, name: name)
        }
        let browser = WKWebView(frame: .zero, configuration: config)
        browser.navigationDelegate = delegate
        // WebKit starts several processes on the first simulator launch.
        // Never probe about:blank if startup is delayed or navigation fails.
        _ = try XCTUnwrap(browser.load(URLRequest(url: Assets.entry)))
        await fulfillment(of: [delegate.finished], timeout: 60)
        guard delegate.loaded else { return }
        guard browser.url == Assets.entry else {
            return XCTFail("The bundled page did not finish at the local origin.")
        }
        let script = """
            if (!window.isSecureContext) throw Error('The local WebKit origin is not a secure context');
            if (!window.crypto?.subtle) throw Error('Web Crypto is unavailable on the local origin');
            const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256}, false, ['encrypt']);
            await crypto.subtle.encrypt({name:'AES-GCM',iv:crypto.getRandomValues(new Uint8Array(12))}, key, new Uint8Array(4));
            await new Promise((resolve, reject) => {
              const request = indexedDB.open('pulse-wk-probe');
              request.onsuccess = () => { request.result.close(); resolve(); };
              request.onerror = () => reject(request.error);
            });
            const core = await import(new URL('./core.js', document.baseURI).href);
            if (core.validate('camera', '').kind !== 'camera') throw Error('Core camera proposal failed');
            const { appLinks } = await import(new URL('./app-link.js', document.baseURI).href);
            const { mountLauncher } = await import(new URL('./launcher.js', document.baseURI).href);
            const root = document.createElement('section');
            for (const kind of ['music','apple','youtube','telegram','sms']) {
              const task = {kind, value:''};
              const links = appLinks(task, 'ios');
              if (!links.primary || links.primary.startsWith('https:')) throw Error('App link missing for ' + kind);
              const cleanup = mountLauncher(root, task, {native:true});
              if (!root.querySelector('button#launch-go')) throw Error('Native launch action missing for ' + kind);
              const web = root.querySelector('#launch-web');
              if (kind === 'sms' ? web !== null : !web || web.target !== '_blank' || web.href !== links.web) {
                throw Error('Expected separate website choice for ' + kind);
              }
              cleanup();
            }
            const companion = await import(new URL('./companion.js', document.baseURI).href);
            const alarm = await import(new URL('./alarm.js', document.baseURI).href);
            const dialogue = companion.createDialogue();
            const sentence = 'Поставь будильник на 5 утра на завтра';
            const early = new Date(2026, 11, 17, 4, 55);
            const proposal = dialogue(sentence, { now: early }).task;
            if (proposal?.alarm?.value !== '2026-12-18 05:00') throw Error('Wrong local day for tomorrow');
            if (alarm.sleepDuration(proposal.alarm.at - early).digits !== '24:05:00') throw Error('Sleep time did not include a full day');
            const reviewed = alarm.resolveAlarm(proposal.alarm.value, new Date(2026, 11, 18, 0, 0));
            if (reviewed.target.getTime() !== proposal.alarm.at) throw Error('Wake date moved across midnight');
            return [
              ['music','Jazz'], ['apple','Jazz'], ['youtube','Jazz'], ['x','Тест'],
              ['maps','Краков'], ['maps','маршрут до Варшавы'], ['translate','Добро & мир'],
              ['wiki','Подкаст'], ['podcast','Jazz'], ['telegram','@Example_News'], ['weather','Краков'],
              ['call','+12025550123'], ['sms','+12025550123'], ['email','person@example.org'],
              ['web','https://example.org/form']
            ].map(([kind, value]) => core.href({kind, value}));
            """
        // With the "in:in:" labels Swift selects WebKit's callback overload.
        // Consume its result explicitly, otherwise the call returns Void.
        let links: [String] = try await withCheckedThrowingContinuation { continuation in
            browser.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { outcome in
                do {
                    let value = try outcome.get()
                    let rows = try XCTUnwrap(value as? [String])
                    continuation.resume(returning: rows)
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
        XCTAssertEqual(links.count, 15)
        for link in links {
            XCTAssertNotNil(URL(string: link).flatMap(Handoff.init), link)
        }
    }

    @MainActor
    func testInactiveVoiceRequestEndsEmptyAndDoesNotResume() {
        let input = VoiceInput()
        var delivered: [String] = []
        input.resignActive()
        input.start(progress: { _ in XCTFail("Inactive dictation cannot report progress.") }) { text, error in
            XCTAssertNil(error)
            delivered.append(text)
        }
        XCTAssertEqual(delivered, [""])
        input.becameActive()
        input.cancel()
        XCTAssertEqual(delivered, [""])
    }

    @MainActor
    func testOnlyLatestProposalIsReadOnce() {
        let inbox = Inbox()
        inbox.offer(.review("First note"))
        inbox.offer(.review("Заметка вторая"))
        XCTAssertEqual(inbox.take(), .review("Заметка вторая"))
        XCTAssertNil(inbox.take())
        inbox.offer(.companion)
        XCTAssertEqual(inbox.take(), .companion)
        XCTAssertNil(inbox.take())
        inbox.offer(.review("Expired"))
        XCTAssertNil(inbox.take(at: .now + .seconds(91)))
        XCTAssertNil(inbox.take())
    }
}

@MainActor
private final class PageLoad: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        XCTFail("No native action should run on page load.")
    }

    let finished = XCTestExpectation(description: "Local shell loaded")
    private(set) var loaded = false
    private var settled = false

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !settled else { return }
        settled = true
        loaded = true
        finished.fulfill()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail("Navigation failed", error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail("Could not start local navigation", error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("WebKit terminated while loading the local app", nil)
    }

    private func fail(_ message: String, _ error: Error?) {
        guard !settled else { return }
        settled = true
        let code = error.map { " (code \(($0 as NSError).code))" } ?? ""
        XCTFail(message + code)
        finished.fulfill()
    }
}
