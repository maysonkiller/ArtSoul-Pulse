import Contacts
import ContactsUI
import LocalAuthentication
import UIKit
import WebKit

final class Gate: UIViewController {
    static let background = UIColor(red: 0.06, green: 0.07, blue: 0.10, alpha: 1)
    private let button = UIButton(configuration: .filled())
    private let status = UILabel()
    private var context: LAContext?
    private var web: WKWebView?
    private var ready = false
    private let handlers = ["pickPhone", "pulseListen", "pulseStopListening"]
    private let speech = VoiceInput()
    private var pendingVoiceReset = false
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
        status.text = "Подтвердите доступ на этом устройстве."
        status.numberOfLines = 0
        status.textAlignment = .center
        status.textColor = .secondaryLabel
        button.setTitle("Разблокировать", for: .normal)
        button.addTarget(self, action: #selector(unlock), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [title, status, button])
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

    @objc private func unlock() {
        guard active, web == nil, context == nil else { return }
        let auth = LAContext()
        guard auth.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            status.text = "Для входа нужен системный код блокировки устройства."
            return
        }
        context = auth
        button.isEnabled = false
        auth.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Открыть задачи ArtSoul Pulse") {
            [weak self] success, _ in
            DispatchQueue.main.async {
                guard let self, self.context === auth else { return }
                self.context = nil
                self.button.isEnabled = true
                guard success else {
                    self.status.text = "Вход отменён. Попробуйте ещё раз."
                    return
                }
                // During dismissal of the system prompt the scene may still be inactive.
                guard self.view.window?.windowScene?.activationState != .background else { return }
                self.showApp()
            }
        }
    }

    func resignActive() {
        speech.resignActive()
    }

    func becameActive() {
        speech.becameActive()
        if pendingVoiceReset {
            pendingVoiceReset = false
            send("pulse-voice", value: "")
        }
        deliverSuggestion()
    }

    func lock(_ message: String = "Подтвердите доступ на этом устройстве.") {
        context?.invalidate()
        context = nil
        ready = false
        speech.cancel()
        pendingVoiceReset = false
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

    private func showApp() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(Assets(), forURLScheme: Assets.scheme)
        for name in handlers { config.userContentController.add(self, name: name) }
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
        view.addSubview(browser)
        web = browser
        button.isEnabled = false
        status.text = "Открываю локальное хранилище…"
        browser.load(URLRequest(url: Assets.entry))
    }

    func deliverSuggestion() {
        guard active, ready, let text = Inbox.shared.take() else { return }
        send("gala-input", value: text)
    }

    private func send(_ event: String, value: String) {
        guard ready, active, let web, web.url == Assets.entry else { return }
        web.callAsyncJavaScript(
            "window.dispatchEvent(new CustomEvent(eventName, {detail: value}));",
            arguments: ["eventName": event, "value": value], in: nil, in: .page,
            completionHandler: nil
        )
    }
}

extension Gate: WKNavigationDelegate {
    func webView(_ browser: WKWebView, didFinish navigation: WKNavigation!) {
        guard web === browser, browser.url == Assets.entry else { return }
        browser.evaluateJavaScript("Boolean(window.isSecureContext && window.crypto?.subtle && window.indexedDB)") {
            [weak self, weak browser] value, _ in
            guard let self, let browser, self.web === browser else { return }
            guard value as? Bool == true else {
                self.lock("Недоступно защищённое хранилище WebKit.")
                return
            }
            self.ready = true
            browser.isHidden = false
            self.deliverSuggestion()
        }
    }

    func webViewWebContentProcessDidTerminate(_ browser: WKWebView) {
        if web === browser { lock("Сеанс прерван. Войдите снова.") }
    }

    func webView(_ browser: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if web === browser { lock("Ошибка загрузки. Войдите снова.") }
    }

    func webView(_ browser: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if web === browser { lock("Не удалось открыть интерфейс приложения.") }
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

        // Even a synthetic click on a real link cannot confirm this native alert.
        let prompt = UIAlertController(title: link.title, message: link.recipient, preferredStyle: .alert)
        prompt.addAction(UIAlertAction(title: "Отмена", style: .cancel))
        prompt.addAction(UIAlertAction(title: "Открыть", style: .default) { [weak self, weak browser] _ in
            guard let self, let browser, self.web === browser, self.ready, self.active else { return }
            self.lock()
            UIApplication.shared.open(link.url, options: [:]) { [weak self] opened in
                guard !opened, let self, self.web == nil else { return }
                self.status.text = "iOS не смогла открыть ссылку. Проверьте доступность приложения."
            }
        })
        present(prompt, animated: true)
    }
}

extension Gate: WKScriptMessageHandler, CNContactPickerDelegate {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard ready, message.frameInfo.isMainFrame, let browser = web,
              message.webView === browser, browser.url == Assets.entry else { return }
        if message.name == "pulseStopListening" {
            speech.cancel()
            pendingVoiceReset = false
            return
        }
        guard active, presentedViewController == nil else {
            if message.name == "pulseListen" {
                if active { send("pulse-voice", value: "") }
                else { pendingVoiceReset = true }
            }
            return
        }
        if message.name == "pulseListen" {
            pendingVoiceReset = false
            speech.start { [weak self, weak browser] text in
                guard let self, let browser, self.web === browser, self.ready else { return }
                if self.active { self.send("pulse-voice", value: text) }
                else { self.pendingVoiceReset = true }
            }
            return
        }
        guard message.name == "pickPhone" else { return }
        speech.cancel()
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
    // The local UI asks for microphone consent once per session, and separately
    // for conversation mode. Unhandled JS confirm() would always resolve false.
    func webView(_ browser: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard ready, active, frame.isMainFrame, browser === web, browser.url == Assets.entry,
              presentedViewController == nil, confirm == nil, message.count <= 1000 else {
            completionHandler(false)
            return
        }
        confirm = completionHandler
        let alert = UIAlertController(title: "ArtSoul Pulse", message: message, preferredStyle: .alert)
        for (label, accepted) in [("Отмена", false), ("Продолжить", true)] {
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
