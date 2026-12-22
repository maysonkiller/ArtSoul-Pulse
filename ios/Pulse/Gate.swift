import Contacts
import ContactsUI
import LocalAuthentication
import SafariServices
import UIKit
import WebKit

final class Gate: UIViewController {
    static let background = UIColor(red: 0.06, green: 0.07, blue: 0.10, alpha: 1)
    private let button = UIButton(configuration: .filled())
    private let status = UILabel()
    private var context: LAContext?
    private var web: WKWebView?
    private var ready = false
    private let alarmStore = pulseAlarmStore()
    private var alarmChecks = Set<String>()
    private var labAlarm: (id:String, polish:Bool)?
    private var alarmReview: PulseAlarmRequest?
    private var afterAlarmPrompt: (() -> Void)?
    private var alarmDelivery: AlarmDelivery?
    private var alarmReceipt: AlarmReceipt?
    private var deliveryExpiry: Task<Void, Never>?
#if PULSE_CONNECTED
    private let chat = ChatBridge()
    private var networkCheck: Task<Void, Never>?
    private var pendingNetworkCheck: String?

    private func checkNetwork() {
        guard ready, active, let browser = web, browser.url == Assets.entry,
              networkCheck == nil, let id = pendingNetworkCheck else { return }
        pendingNetworkCheck = nil
        networkCheck = Task { [weak self, weak browser] in
            let ip = (try? await ChatService.publicAddress()) ?? ""
            guard !Task.isCancelled, let self else { return }
            self.networkCheck = nil
            guard let browser, self.web === browser else { return }
            self.send("pulse-network", value: ["id": id, "ip": ip])
        }
    }

    private func cancelNetworkCheck() {
        networkCheck?.cancel()
        networkCheck = nil
        pendingNetworkCheck = nil
    }
#endif
    private var handlers: [String] {
        let local = ["pickPhone", "pulseListen", "pulseStopListening", "pulseLaunch", "pulseNativeLab"] + CapabilityRequest.allCases.map(\.rawValue) +
            (alarmStore == nil ? [] : ["pulseSetAlarm", "pulseShowAlarms", "pulseAlarmStatus", "pulseDropReceipt"])
#if PULSE_CONNECTED
        return local + ["pulsePlan"]
#else
        return local
#endif
    }
    private let speech = VoiceInput()
    private var voiceTurn: VoiceTurn?
    private var voiceCommandUntil: ContinuousClock.Instant?
    private var pendingVoiceReset: (() -> Void)?
    private var confirm: ((Bool) -> Void)?
    private var frameDownload: WKDownload?
    private weak var framePicker: UIDocumentPickerViewController?
    private var frameFile: URL?
    private let frameFolder = FileManager.default.temporaryDirectory.appendingPathComponent("PulseFrames", isDirectory: true)

    private var active: Bool {
        view.window?.windowScene?.activationState == .foregroundActive
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // The app supports one scene. Discard exports left by an interrupted session.
        try? FileManager.default.removeItem(at: frameFolder)
        Inbox.shared.host = self
        overrideUserInterfaceStyle = .dark
        view.backgroundColor = Self.background
        let title = UILabel()
        title.text = "ArtSoul Pulse"
        title.font = .preferredFont(forTextStyle: .largeTitle)
        status.text = String(localized: "Verify your identity on this device.")
        status.numberOfLines = 0
        status.textAlignment = .center
        status.textColor = .secondaryLabel
        button.setTitle(String(localized: "Unlock"), for: .normal)
        button.addTarget(self, action: #selector(unlock), for: .touchUpInside)
        let settings = UIButton(type: .system)
        settings.setTitle(String(localized: "Language and Permissions"), for: .normal)
        settings.addTarget(self, action: #selector(openSettings), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [title, status, button, settings])
        stack.axis = .vertical
        stack.spacing = 20
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.widthAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.widthAnchor, constant: -48)
        ])
    }

    @objc private func openSettings() {
        guard active, web == nil, context == nil,
              let settings = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(settings, options: [:]) { [weak self] opened in
            if !opened {
                self?.status.text = String(localized: "Open Settings to change the language or permissions for ArtSoul Pulse.")
            }
        }
    }

    @objc private func unlock() {
        guard active, web == nil, context == nil else { return }
        let auth = LAContext()
        guard auth.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            status.text = String(localized: "Set a device passcode to unlock Pulse.")
            return
        }
        context = auth
        button.isEnabled = false
        auth.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: String(localized: "Open your ArtSoul Pulse tasks")) {
            [weak self] success, _ in
            DispatchQueue.main.async {
                guard let self, self.context === auth else { return }
                self.context = nil
                self.button.isEnabled = true
                guard success else {
                    self.status.text = String(localized: "Unlock cancelled. Try again.")
                    return
                }
                // During dismissal of the system prompt the scene may still be inactive.
                guard self.view.window?.windowScene?.activationState != .background else { return }
                self.showApp()
            }
        }
    }

    func resignActive() {
#if PULSE_CONNECTED
        cancelNetworkCheck()
        chat.pause()
#endif
        voiceCommandUntil = nil
        speech.resignActive()
    }

    func becameActive() {
#if PULSE_CONNECTED
        chat.resume()
        checkNetwork()
#endif
        speech.becameActive()
        let resumeAlarm = afterAlarmPrompt
        afterAlarmPrompt = nil
        resumeAlarm?()
        pendingVoiceReset?()
        answerAlarmChecks()
        deliverSuggestion()
    }

    func lock(_ message: String = String(localized: "Verify your identity on this device.")) {
#if PULSE_CONNECTED
        cancelNetworkCheck()
        chat.detach()
#endif
        context?.invalidate()
        context = nil
        ready = false
        dropReceipt()
        Inbox.shared.discardVerification()
        alarmChecks.removeAll()
        labAlarm=nil
        alarmReview = nil
        afterAlarmPrompt = nil
        cancelVoice()
        let cancelDialog = confirm
        confirm = nil
        cancelDialog?(false)
        clearExport()
        dismiss(animated: false)
        for name in handlers {
            web?.configuration.userContentController.removeScriptMessageHandler(forName: name)
        }
        web?.evaluateJavaScript("window.speechSynthesis?.cancel(); window.dispatchEvent(new Event('gala-lock'))", completionHandler: nil)
        web?.stopLoading()
        web?.removeFromSuperview()
        web = nil
        status.text = message
        button.isEnabled = true
    }

    private func installScripts(_ controller: WKUserContentController) {
        controller.removeAllUserScripts()
        // Only a two-value enum reaches JS. Leave navigator.language untouched.
        let language = PulseLanguage.current.rawValue
        let script = """
        Object.defineProperties(window, {
            PulseIOSLanguage: { value: '\(language)' },
            PulseIOSVoiceTurns: { value: true },
            PulseIOSAlarmKit: { value: \(alarmStore != nil) }
        });
        """
        controller.addUserScript(WKUserScript(
            source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true
        ))
        controller.addUserScript(WKUserScript(
            source: LaunchDraft.script, injectionTime: .atDocumentStart, forMainFrameOnly: true
        ))
#if PULSE_CONNECTED
        controller.addUserScript(chat.pageScript)
#endif
    }

    private func showApp() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(Assets(), forURLScheme: Assets.scheme)
        for name in handlers { config.userContentController.add(self, name: name) }
        installScripts(config.userContentController)
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = .all
        let browser = WKWebView(frame: view.bounds, configuration: config)
        browser.navigationDelegate = self
        browser.uiDelegate = self
        browser.allowsLinkPreview = false
        browser.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        browser.scrollView.contentInsetAdjustmentBehavior = .never
        browser.isHidden = true
        browser.accessibilityViewIsModal = true
        view.addSubview(browser)
        web = browser
        button.isEnabled = false
        status.text = String(localized: "Opening local storage…")
        browser.load(URLRequest(url: Assets.entry))
    }

    func deliverSuggestion() {
        guard alarmReview == nil, active, ready, let web, web.url == Assets.entry,
              let received = Inbox.shared.received, let item = Inbox.shared.take() else { return }
        dropReceipt()
        switch item {
        case .launch(let draft):
            guard let detail = draft.detail(received: received) else { return }
            if case .verify(let offer) = draft {
                let delivery = AlarmDelivery(offer, received: received)
                alarmDelivery = delivery
                deliveryExpiry = Task { [weak self] in
                    do { try await Task.sleep(for: .seconds(600)) } catch { return }
                    if !Task.isCancelled { self?.dropReceipt() }
                }
            }
            send("pulse-preview", value: detail)
        case .review(let text):
            send("gala-input", value: text)
        case .labCamera:
            guard presentedViewController == nil, confirm == nil else{return}
            send("pulse-lab-shortcut",value:"camera")
        case .companion:
            // Navigation only. Starting the microphone always requires local consent.
            web.evaluateJavaScript("window.dispatchEvent(new Event('pulse-talk'))", completionHandler: nil)
        }
    }

    /// Neither a web message nor a previous account can create a signing destination.
    func dropReceipt() {
        deliveryExpiry?.cancel()
        deliveryExpiry = nil
        alarmDelivery = nil
        alarmReceipt = nil
    }

    private func cancelVoice() {
        speech.cancel()
        voiceTurn = nil
        voiceCommandUntil = nil
        pendingVoiceReset = nil
    }

    private func finishVoice(_ text: String, error: VoiceTurn.Failure? = nil) {
        guard let turn = voiceTurn else { return }
        guard active else {
            // Permission dialogs can deactivate the scene. Retain the reason
            // to stop the pending turn, never a transcript from an inactive app.
            pendingVoiceReset = { [weak self] in self?.finishVoice("", error: error) }
            return
        }
        pendingVoiceReset = nil
        voiceTurn = nil
        if error == nil, !text.isEmpty { voiceCommandUntil = .now + .seconds(4) }
        // Capture the ID in the payload before crossing the asynchronous JS boundary.
        send("pulse-voice", value: turn.detail(text, error: error))
    }

    private func send(_ event: String, value: Any) {
        guard ready, active, let web, web.url == Assets.entry else { return }
        web.callAsyncJavaScript(
            "window.dispatchEvent(new CustomEvent(eventName, {detail: value}));",
            arguments: ["eventName": event, "value": value], in: nil, in: .page,
            completionHandler: nil
        )
    }

    private func launch(_ target: PulseLaunch, from browser: WKWebView) {
        guard active, ready, web === browser, browser.url == Assets.entry,
              presentedViewController == nil, confirm == nil, alarmReview == nil else { return }
        // A final dictation result arrives after the original tap expires. Give
        // that local turn a single short window to open a fixed destination.
        let dictated = voiceCommandUntil.map { ContinuousClock.Instant.now < $0 } ?? false
        voiceCommandUntil = nil
        if dictated {
            leavePulse(for: target.url, website: target.website)
            return
        }
        // Use WebKit's isolated world so page scripts cannot replace this check.
        browser.evaluateJavaScript("navigator.userActivation?.isActive === true",
                                   in: nil, in: .defaultClient) { [weak self, weak browser] result in
            guard let self, let browser, self.web === browser, self.ready, self.active,
                  browser.url == Assets.entry, self.presentedViewController == nil,
                  self.confirm == nil, self.alarmReview == nil else { return }
            guard case .success(let value) = result, value as? Bool == true else {
                self.send("pulse-launch", value: ["kind": target.rawValue, "status": "blocked"])
                return
            }
            self.leavePulse(for: target.url, website: target.website)
        }
    }

    // Display web content outside the privileged WebKit view. A regular
    // UIApplication.open(httpsURL) might open the app again instead.
    private func showWebsite(_ url: URL) {
        guard active, url.scheme == "https" else { return }
        lock()
        present(SFSafariViewController(url: url), animated: true)
    }

    private func leavePulse(for url: URL, website: URL? = nil, alarmReturn: Bool = false) {
        // A search may go only to its associated app. Empty launch commands
        // have a fixed app scheme with no data. Never follow a web fallback.
        let appOnly = website != nil && url.scheme == "https"
        lock()
        UIApplication.shared.open(url, options: appOnly ? [.universalLinksOnly: true] : [:]) { [weak self] opened in
            guard !opened, let self, self.web == nil, self.context == nil else { return }
            if alarmReturn {
                self.status.text = String(localized: "The alarm was saved. To retry reporting, open the same task in your browser.")
            } else {
                self.status.text = String(localized: "iOS could not open this link. Check that the app is available.")
                guard let website, self.active, self.presentedViewController == nil else { return }
                let prompt = UIAlertController(title: self.status.text, message: website.host, preferredStyle: .alert)
                prompt.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel))
                prompt.addAction(UIAlertAction(title: String(localized: "Open website"), style: .default) { [weak self] _ in
                    guard let self, self.web == nil, self.context == nil else { return }
                    self.showWebsite(website)
                })
                self.present(prompt, animated: true)
            }
        }
    }
}

extension Gate: WKNavigationDelegate {
    func webView(_ browser: WKWebView, didFinish navigation: WKNavigation!) {
        guard web === browser, browser.url == Assets.entry else { return }
        browser.evaluateJavaScript("Boolean(window.isSecureContext && window.crypto?.subtle && window.indexedDB)") {
            [weak self, weak browser] value, _ in
            guard let self, let browser, self.web === browser else { return }
            guard value as? Bool == true else {
                self.lock(String(localized: "Secure WebKit storage is unavailable."))
                return
            }
            self.ready = true
            browser.isHidden = false
#if PULSE_CONNECTED
            self.chat.attach(to: self) { [weak self, weak browser] state in
                guard let self, let browser, self.web === browser else { return }
                self.send("pulse-plan", value: state)
            }
            self.checkNetwork()
#endif
            self.answerAlarmChecks()
            self.deliverSuggestion()
        }
    }

    func webViewWebContentProcessDidTerminate(_ browser: WKWebView) {
        if web === browser { lock(String(localized: "Session interrupted. Unlock again.")) }
    }

    func webView(_ browser: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if web === browser { lock(String(localized: "Loading failed. Unlock again.")) }
    }

    func webView(_ browser: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if web === browser { lock(String(localized: "Could not load the app interface.")) }
    }

    func webView(_ browser: WKWebView, navigationAction action: WKNavigationAction, didBecome download: WKDownload) {
        guard web === browser, browser.url == Assets.entry, active, ready, action.request.url?.scheme == "blob",
              action.shouldPerformDownload, frameDownload == nil, frameFile == nil else {
            download.cancel(nil)
            return
        }
        frameDownload = download
        download.delegate = self
    }

    func webView(_ browser: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard web === browser, let url = action.request.url else { decisionHandler(.cancel); return }
        if url == Assets.entry, action.targetFrame?.isMainFrame == true {
            // A language change may reload the same URL. Stop the old turn first.
            guard alarmReview == nil else { decisionHandler(.cancel); return }
#if PULSE_CONNECTED
            cancelNetworkCheck()
            chat.detach()
            if ready { installScripts(browser.configuration.userContentController) }
#endif
            cancelVoice()
            dropReceipt()
            alarmChecks.removeAll()
            ready = false
            browser.isHidden = true
            decisionHandler(.allow)
            return
        }
        guard ready, active, action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
              browser.url == Assets.entry, presentedViewController == nil else {
            decisionHandler(.cancel)
            return
        }
        if action.shouldPerformDownload, url.scheme == "blob", frameDownload == nil, frameFile == nil {
            decisionHandler(.download)
            return
        }
        decisionHandler(.cancel)

        guard let link = Handoff(url) else { return }
        let home = link.websiteButton
        if home != nil, action.targetFrame == nil {
            showWebsite(link.url)
            return
        }

        // Recipients, queries and all other sites still need native approval.
        let prompt = UIAlertController(title: link.title, message: link.recipient, preferredStyle: .alert)
        prompt.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel))
        let offersWebsite = home != nil || link.playerSearch
        let openLabel = offersWebsite ? String(localized: "Open app") : String(localized: "Open")
        prompt.addAction(UIAlertAction(title: openLabel, style: .default) { [weak self, weak browser] _ in
            guard let self, let browser, self.web === browser, self.ready, self.active else { return }
            self.leavePulse(for: home?.url ?? link.url, website: offersWebsite ? link.url : nil)
        })
        if offersWebsite {
            prompt.addAction(UIAlertAction(title: String(localized: "Open website"), style: .default) { [weak self, weak browser] _ in
                guard let self, let browser, self.web === browser, self.ready else { return }
                self.showWebsite(link.url)
            })
        }
        present(prompt, animated: true)
    }
}

extension Gate: WKScriptMessageHandler, CNContactPickerDelegate {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let browser = web,
              message.webView === browser, browser.url == Assets.entry else { return }
        if message.name == "pulseDropReceipt" {
            if message.body is NSNull { dropReceipt() }
            return
        }
        if message.name == "pulseAlarmStatus" {
            guard let check = PulseAlarmCheck(body: message.body), alarmChecks.count < 8 else { return }
            alarmChecks.insert(check.id)
            answerAlarmChecks()
            return
        }
#if PULSE_CONNECTED
        if message.name == "pulsePlan" {
            guard let body = message.body as? [String: Any],
                  let action = body["action"] as? String else { return }
            if action == "checkNetwork" {
                guard let id = body["id"] as? String, UUID(uuidString: id) != nil else { return }
                guard networkCheck == nil, pendingNetworkCheck == nil else {
                    send("pulse-network", value: ["id": id, "ip": ""])
                    return
                }
                // A trusted journal can request its check during module startup.
                // Do no network work until the local page and the scene are active.
                pendingNetworkCheck = id
                checkNetwork()
                return
            }
            guard ready, active else { return }
            if ["cancel", "cancelTurn", "endConversation"].contains(action) {
                chat.receive(body)
                return
            }
            guard presentedViewController == nil, confirm == nil, alarmReview == nil else { return }
            if action == "send" {
                // A dictated question can arrive after the initial tap. Native consent
                // still gates transmission, including each new conversation.
                cancelVoice()
                chat.receive(body)
                return
            }
            guard ["signIn", "signOut", "forget", "usage"].contains(action) else { return }
            browser.evaluateJavaScript("navigator.userActivation?.isActive === true",
                                       in: nil, in: .defaultClient) { [weak self, weak browser] result in
                guard case .success(let allowed) = result, allowed as? Bool == true,
                      let self, let browser, self.web === browser, self.ready, self.active,
                      browser.url == Assets.entry, self.presentedViewController == nil,
                      self.confirm == nil, self.alarmReview == nil else { return }
                self.cancelVoice()
                if action == "usage" {
                    self.leavePulse(for: URL(string: "https://chatgpt.com/settings/usage")!)
                } else {
                    self.dropReceipt()
                    self.chat.receive(body)
                }
            }
            return
        }
#endif
        guard ready else { return }
        if message.name == "pulseNativeLab" {
            guard active, presentedViewController == nil, confirm == nil, alarmReview == nil,
                  let fields = message.body as? [String:String], fields.count == 2,
                  let kind=fields["kind"], let raw=fields["arg"], raw.utf8.count<=380 else { return }
            let pair=raw.split(separator:"|",maxSplits:1).map(String.init)
            guard let arg=pair.first else{return}
            if kind=="catalog",["pl","ru"].contains(arg){send("pulse-lab-catalog",value:["lang":arg,"items":PulseLabCatalog.snapshot(arg)]);return}
            if ["camera","stock","clock"].contains(kind) && (pair.count != 2 || PulseLabCatalog.snapshot(arg)[kind]?["k"] != pair[1]){send("pulse-lab-status",value:"missing");return}
            if kind == "listen" {
                let parts=arg.split(separator:":").map(String.init)
                guard parts.count==2, ["pl","ru"].contains(parts[0]), UUID(uuidString:parts[1]) != nil else{return}
                cancelVoice()
                speech.start(locale:parts[0],localOnly:true){[weak self] text,error in
                    self?.send("pulse-lab-transcript",value:["id":parts[1],"text":error == nil ? String(text.prefix(96)):""])
                }
                return
            }
            guard arg == "pl" || arg == "ru" else{return}
            let pl=arg == "pl"
            switch kind {
            case "camera":
                cancelVoice(); present(PulseNativeCamera(polish:pl),animated:true)
            case "clock","stock":
                // Fixed user-defined Shortcuts; not private Clock or Camera URL schemes.
                let isClock=kind=="clock", name=isClock ? "Pulse Open Clock":"Pulse Open Camera"
                let title=pl ? "Skrót użytkownika":"Команда пользователя"
                let app=isClock ? (pl ? "Zegar":"Часы") : (pl ? "Aparat":"Камера")
                let note=pl ? "iOS nie udostępnia tu bezpośredniej akcji. W aplikacji Skróty utwórz „\(name)” z akcją Otwórz aplikację → \(app). Sprawdź tę akcję przed użyciem. Nie otwiera ona konkretnej zakładki.":"Здесь нет прямой системной команды. В Командах создай «\(name)» с единственным действием Открыть приложение → \(app). Проверь содержимое перед запуском. Конкретная вкладка не гарантируется."
                let alert=UIAlertController(title:title,message:note,preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:"OK",style:.default))
                present(alert,animated:true)
            case "seven":
                if alarmStore != nil, let date=Calendar.current.nextDate(after:Date(),matching:DateComponents(hour:7,minute:0,second:0),matchingPolicy:.strict),
                   let request=PulseAlarmRequest(body:["id":UUID().uuidString,"at":NSNumber(value:Int64(date.timeIntervalSince1970.rounded())*1000)]){
                    labAlarm=(request.id,pl);reviewAlarm(request)
                }else{let a=UIAlertController(title:"AlarmKit",message:pl ? "Brak systemowej obsługi alarmów Pulse w tej wersji iOS. Alarm nie został utworzony.":"На этой версии iOS системные будильники Pulse недоступны. Будильник не создан.",preferredStyle:.alert);a.addAction(UIAlertAction(title:"OK",style:.default));present(a,animated:true)}
            default: break
            }
            return
        }

        if message.name == "pulseLaunch" {
            if let target = PulseLaunch(body: message.body) { launch(target, from: browser) }
            return
        }
        if let request = CapabilityRequest(name: message.name, body: message.body) {
            guard active else { return }
            switch request {
            case .status:
                send("pulse-capabilities", value: PulseCapabilities.current.detail)
            case .settings:
                guard presentedViewController == nil, confirm == nil, alarmReview == nil else { return }
                lock()
                openSettings()
            }
            return
        }
        if message.name == "pulseSetAlarm" {
            if let request = PulseAlarmRequest(body: message.body) { reviewAlarm(request) }
            return
        }
        if message.name == "pulseShowAlarms" {
            if message.body is NSNull { showAlarms() }
            return
        }
        if message.name == "pulseStopListening" {
            if voiceTurn?.acceptsStop(message.body) == true { cancelVoice() }
            return
        }
        if message.name == "pulseListen" {
            guard let turn = VoiceTurn(body: message.body) else { return }
            cancelVoice()
            voiceTurn = turn
            guard active, presentedViewController == nil else { finishVoice(""); return }
            speech.start(locale: turn.locale, progress: { [weak self, weak browser] phase in
                guard let self, let browser, self.web === browser, self.voiceTurn == turn,
                      let detail = turn.progress(phase) else { return }
                self.send("pulse-voice-progress", value: detail)
            }) { [weak self, weak browser] text, error in
                guard let self, let browser, self.web === browser, self.ready, self.voiceTurn == turn else { return }
                self.finishVoice(text, error: error)
            }
            return
        }
        guard message.name == "pickPhone", active, presentedViewController == nil else { return }
        cancelVoice()
        let picker = CNContactPickerViewController()
        picker.delegate = self
        picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
        picker.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
        picker.predicateForSelectionOfContact = NSPredicate(value: false)
        picker.predicateForSelectionOfProperty = NSPredicate(format: "key == %@", CNContactPhoneNumbersKey)
        present(picker, animated: true)
    }

    func contactPicker(_ picker: CNContactPickerViewController, didSelect property: CNContactProperty) {
        guard property.key == CNContactPhoneNumbersKey, let phone = property.value as? CNPhoneNumber else { return }
        send("gala-phone", value: phone.stringValue)
    }
}

extension Gate: WKUIDelegate {
    // The local UI handles dictation consent and separate standby and conversation
    // confirmations. Unhandled JS confirm() would always resolve false.
    func webView(_ browser: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard ready, active, frame.isMainFrame, browser === web, browser.url == Assets.entry,
              presentedViewController == nil, confirm == nil, message.count <= 1000 else {
            completionHandler(false)
            return
        }
        confirm = completionHandler
        let alert = UIAlertController(title: "ArtSoul Pulse", message: message, preferredStyle: .alert)
        for (label, accepted) in [(String(localized: "Cancel"), false), (String(localized: "Continue"), true)] {
            alert.addAction(UIAlertAction(title: label, style: accepted ? .default : .cancel) {
                [weak self, weak browser] _ in
                guard let self, let browser, self.web === browser else { return }
                // Finish dismissal before resuming the script. Its next line may
                // start recording and trigger a native permission prompt.
                let answer: () -> Void = { [weak self, weak browser] in
                    guard let self, let browser, self.web === browser else { return }
                    let callback = self.confirm
                    self.confirm = nil
                    callback?(accepted && self.ready && self.active)
                }
                if self.presentedViewController == nil { answer() }
                else { self.dismiss(animated: false, completion: answer) }
            })
        }
        present(alert, animated: true)
    }

    // WebKit presents the system picker for file inputs. A selected file grants
    // no standing right to a live camera or microphone stream.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
}

extension Gate: WKDownloadDelegate, UIDocumentPickerDelegate {
    private func clearExport() {
        let task = frameDownload
        frameDownload = nil
        framePicker = nil
        task?.cancel(nil)
        if let frameFile { try? FileManager.default.removeItem(at: frameFile) }
        frameFile = nil
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard download === frameDownload, ready, active, response.mimeType == "image/png",
              (1...40_000_000).contains(response.expectedContentLength) else {
            if download === frameDownload { frameDownload = nil }
            completionHandler(nil)
            return
        }
        do {
            try FileManager.default.createDirectory(at: frameFolder, withIntermediateDirectories: true,
                                                     attributes: [.protectionKey: FileProtectionType.complete])
            let file = frameFolder.appendingPathComponent("Pulse-\(UUID().uuidString).png")
            frameFile = file
            completionHandler(file)
        } catch {
            frameDownload = nil
            completionHandler(nil)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard download === frameDownload else { return }
        frameDownload = nil
        guard ready, active, presentedViewController == nil, let file = frameFile,
              let data = try? Data(contentsOf: file, options: .mappedIfSafe), data.count <= 40_000_000,
              data.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]) else {
            clearExport()
            return
        }
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        picker.delegate = self
        framePicker = picker
        present(picker, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard download === frameDownload else { return }
        frameDownload = nil
        clearExport()
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if controller === framePicker { clearExport() }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if controller === framePicker { clearExport() }
    }
}

private extension Gate {
    func answerAlarmChecks() {
        guard ready, active, web?.url == Assets.entry, let alarmStore, !alarmChecks.isEmpty else { return }
        let checks = alarmChecks
        alarmChecks.removeAll()
        // Reading existing alarms must never ask for permission or change a schedule.
        let records = try? alarmStore.pending()
        for id in checks {
            send("pulse-alarm-status", value: PulseAlarmCheck.detail(id: id, records: records))
        }
    }

    /// An AlarmKit permission sheet can make the scene inactive. Wait for
    /// sceneDidBecomeActive before saving or delivering the result. Entering the
    /// background destroys the session and drops any pending approval.
    func withAlarmSession(_ request: PulseAlarmRequest, _ perform: @escaping (Gate) -> Void) {
        guard ready, alarmReview == request, web?.url == Assets.entry else { return }
        guard active else {
            afterAlarmPrompt = { [weak self] in self?.withAlarmSession(request, perform) }
            return
        }
        perform(self)
    }

    func currentAlarm(_ request: PulseAlarmRequest) -> Bool {
        request.current() && (request.ticket == nil || alarmDelivery?.accepts(request) == true)
    }

    func finishAlarm(_ request: PulseAlarmRequest, _ result: PulseAlarmRequest.Result) {
        withAlarmSession(request) { gate in
            gate.alarmReview = nil
            gate.afterAlarmPrompt = nil
            let signed = gate.alarmReceipt
            gate.alarmReceipt = nil
            if result == .scheduled, request.ticket != nil {
                // A lock, changed account, expiry or another link revokes consent.
                gate.dropReceipt()
                guard let signed, let store = gate.alarmStore,
                      let records = try? store.pending(),
                      let callback = try? signed.callback(for: request, result: result, records: records)
                else {
                    gate.send("pulse-alarm", value: request.detail(.failed))
                    return
                }
                gate.send("pulse-alarm", value: request.detail(.scheduled))
                gate.leavePulse(for: callback, alarmReturn: true)
                return
            }
            gate.send("pulse-alarm", value: request.detail(result))
            if let lab=gate.labAlarm,lab.id==request.id{
                gate.labAlarm=nil
                let texts:[PulseAlarmRequest.Result:(String,String)]=[
                    .scheduled:("Alarm Pulse został ustawiony.","Будильник Pulse установлен."),
                    .denied:("Brak uprawnienia. Nie ustawiono alarmu.","Нет разрешения. Будильник не установлен."),
                    .cancelled:("Anulowano. Nie ustawiono alarmu.","Отменено. Будильник не установлен."),
                    .failed:("Nie udało się potwierdzić alarmu. Sprawdź listę w Pulse.","Установка не подтверждена. Проверь список в Pulse."),
                    .stale:("Polecenie wygasło.","Команда устарела.")]
                gate.afterDismissal{host in
                    guard host.active,host.presentedViewController==nil,let line=texts[result] else{return}
                    let a=UIAlertController(title:"ArtSoul Pulse",message:lab.polish ? line.0:line.1,preferredStyle:.alert)
                    a.addAction(UIAlertAction(title:"OK",style:.default));host.present(a,animated:true)
                }
                return
            }
            gate.deliverSuggestion()
        }
    }

    func reviewAlarm(_ request: PulseAlarmRequest) {
        guard let alarmStore, active, presentedViewController == nil,
              alarmReview == nil, confirm == nil else {
            if alarmReview?.id != request.id { send("pulse-alarm", value: request.detail(.failed)) }
            return
        }
        guard currentAlarm(request) else {
            send("pulse-alarm", value: request.detail(.stale))
            return
        }
        cancelVoice()
        var label = PulseAlarmRequest.label(request.date, zone: request.zone)
        let labPL=labAlarm?.id==request.id ? labAlarm?.polish:nil
        var buttonTitle = labPL.map{ $0 ? "Ustaw budzik":"Поставить будильник" } ?? String(localized: "Set alarm")
        if let pl=labPL {
            let formatter=DateFormatter();formatter.locale=Locale(identifier:pl ? "pl_PL":"ru_RU");formatter.timeZone=request.zone;formatter.dateStyle = .full;formatter.timeStyle = .short
            label=formatter.string(from:request.date)+" · "+request.zone.identifier
        }
        if let delivery = alarmDelivery, request.ticket != nil {
            guard let receipt = try? AlarmReceipt.prepare(delivery) else {
                send("pulse-alarm", value: request.detail(.failed))
                return
            }
            alarmReceipt = receipt
            buttonTitle = String(localized: "Set and report")
            label += "\n\n" + String(localized: "Return the signed alarm time and check time in your browser to")
            label += "\n" + delivery.offer.host
            label += "\n\n" + String(localized: "First connection code") + "  " + receipt.fingerprint
        } else { dropReceipt() }
        alarmReview = request
        let question = UIAlertController(
            title: labPL.map{ $0 ? "Ustawić jednorazowy budzik Pulse?":"Поставить разовый будильник Pulse?" } ?? String(localized: "Set a one-time Pulse alarm?"),
            message: label,
            preferredStyle: .alert
        )
        question.addAction(UIAlertAction(title: labPL.map{ $0 ? "Anuluj":"Отмена" } ?? String(localized: "Cancel"), style: .cancel) {
            [weak self] _ in self?.finishAlarm(request, .cancelled)
        })
        question.addAction(UIAlertAction(title: buttonTitle, style: .default) {
            [weak self] _ in
            guard let self, self.alarmReview == request else { return }
            self.afterDismissal { gate in
                guard gate.alarmReview == request else { return }
                guard gate.active, gate.currentAlarm(request) else { gate.finishAlarm(request, .stale); return }
                if request.ticket != nil {
                    guard let signer = gate.alarmReceipt else { gate.finishAlarm(request, .stale); return }
                    do { try signer.keepKey() } catch { gate.finishAlarm(request, .failed); return }
                }
                Task { @MainActor [weak gate] in
                    guard let gate, gate.active, gate.alarmReview == request, gate.currentAlarm(request) else {
                        gate?.finishAlarm(request, .cancelled)
                        return
                    }
                    do {
                        guard try await alarmStore.authorize() else {
                            gate.finishAlarm(request, .denied)
                            return
                        }
                        gate.withAlarmSession(request) { owner in
                            owner.saveAlarm(request, using: alarmStore)
                        }
                    } catch { gate.finishAlarm(request, .failed) }
                }
            }
        })
        present(question, animated: true)
    }

    func saveAlarm(_ request: PulseAlarmRequest, using store: any PulseAlarmStore) {
        Task { @MainActor [weak self] in
            guard let self, self.alarmReview == request else { return }
            do {
                let result = try await store.scheduleOnce(request) {
                    self.active && self.ready && self.alarmReview == request && self.currentAlarm(request)
                }
                self.finishAlarm(request, result)
            } catch { self.finishAlarm(request, .failed) }
        }
    }

    /// The caller is a native alert action. Finish the current dismissal before
    /// presenting another controller. An old controller may never act on a new page.
    func afterDismissal(_ next: @escaping (Gate) -> Void) {
        let resume: () -> Void = { [weak self, weak browser = web] in
            guard let self, let browser, self.ready, self.web === browser else { return }
            next(self)
        }
        if presentedViewController == nil { resume() }
        else { dismiss(animated: false, completion: resume) }
    }

    func showAlarms() {
        guard let alarmStore, active, presentedViewController == nil, alarmReview == nil else { return }
        cancelVoice()
        let sheet = UIAlertController(title: String(localized: "Pulse alarms"), message: nil, preferredStyle: .alert)
        do {
            // Merely opening the list must not request authorization.
            let records = try alarmStore.pending()
            sheet.message = records.isEmpty ? String(localized: "No upcoming Pulse alarms.")
                : String(localized: "Select an alarm to review before removing it.")
            for record in records {
                let label = PulseAlarmRequest.label(record.date).replacingOccurrences(of: "\n", with: " · ")
                sheet.addAction(UIAlertAction(title: label, style: .default) { [weak self] _ in
                    self?.afterDismissal { $0.confirmRemoval(record) }
                })
            }
        } catch { sheet.message = String(localized: "Unable to check Pulse alarms. Review access in Settings.") }
        sheet.addAction(UIAlertAction(title: String(localized: "Close"), style: .cancel))
        present(sheet, animated: true)
    }

    func confirmRemoval(_ selection: PulseAlarmRecord) {
        guard let alarmStore, active, presentedViewController == nil, alarmReview == nil else { return }
        let question = UIAlertController(title: String(localized: "Remove this Pulse alarm?"),
                                          message: PulseAlarmRequest.label(selection.date), preferredStyle: .alert)
        question.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel))
        question.addAction(UIAlertAction(title: String(localized: "Remove alarm"), style: .destructive) {
            [weak self] _ in
            self?.afterDismissal { gate in
                guard gate.active else { return }
                let removed = (try? alarmStore.cancelIfPending(selection)) == true
                if removed { gate.send("pulse-alarm-removed", value: ["at": selection.milliseconds]) }
                let message = removed ? String(localized: "Pulse alarm removed.")
                    : String(localized: "Could not verify removal. Check Pulse alarms again.")
                let outcome = UIAlertController(title: message, message: nil, preferredStyle: .alert)
                outcome.addAction(UIAlertAction(title: String(localized: "Close"), style: .cancel))
                gate.present(outcome, animated: true)
            }
        })
        present(question, animated: true)
    }
}
