#if PULSE_CONNECTED
import CryptoKit
import SafariServices
import WebKit

/// The only payloads crossing into WebKit are public state, randomized correlation IDs
/// and a completed answer. Browser authorization and credentials stay outside WebKit.
@MainActor
final class ChatBridge: NSObject, SFSafariViewControllerDelegate {
    static let script = """
    (() => {
        let snapshot = '{"state":"offline","registered":false,"signedIn":false,"conversationApproved":false}';
        const post = (action, data = {}) => window.webkit.messageHandlers.pulsePlan.postMessage({action, ...data});
        window.addEventListener('pulse-plan', ({detail}) => {
            if (!detail) return;
            const {state, registered, signedIn, planEnabled, sessionId, account, profileId, error, limit,
                   conversationApproved, conversationId} = detail;
            snapshot = JSON.stringify({state, registered, signedIn, planEnabled, sessionId: signedIn ? sessionId : undefined, account, profileId,
                                       error, limit, conversationApproved, conversationId});
        }, true);
        Object.defineProperty(window, 'PulseChatPlan', {value: Object.freeze({
            status: () => snapshot,
            signIn: lang => post('signIn', {lang}),
            signOut: () => post('signOut'),
            forget: () => post('forget'),
            usage: () => post('usage'),
            checkNetwork: id => post('checkNetwork', {id}),
            cancel: () => post('cancel'),
            send: (id, text, lang, sessionId, conversationId) =>
                post('send', {id, text, lang, sessionId, conversationId}),
            cancelTurn: (id, sessionId) => post('cancelTurn', {id, sessionId}),
            endConversation: (sessionId, conversationId) => post('endConversation', {sessionId, conversationId})
        })});
    })();
    """

    /// Once the local page starts, it may immediately open the selected journal.
    /// Seed only the current opaque handles, before importing the page's modules.
    var pageScript: WKUserScript {
        var source = Self.script
        if let login {
            let state: [String: Any] = [
                "state": "ready", "registered": true, "signedIn": true, "planEnabled": login.planEnabled, "account": login.label,
                "sessionId": login.id, "profileId": login.profile, "conversationApproved": false
            ]
            if let data = try? JSONSerialization.data(withJSONObject: state) {
                let json = String(decoding: data, as: UTF8.self)
                source += "\nwindow.dispatchEvent(new CustomEvent('pulse-plan',{detail:\(json)}));"
            }
        }
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }

    private struct Login {
        let id = UUID().uuidString.lowercased()
        let client: String
        let label: String
        let profile: String
        let binding: ChatAuthorization.Binding
        var credential: ChatCredential?
        var planEnabled: Bool { credential?.permitted == true }
        var uncertain = false
    }

    private weak var host: UIViewController?
    private var emit: (([String: Any]) -> Void)?
    private var visible: Bool { host?.view.window?.windowScene?.activationState == .foregroundActive }
    private let network = ChatService()
    private let callback = ChatLoopback()
    private var registry: ChatRegistry?
    private var login: Login?
    private var retry: (client: String, deadline: ContinuousClock.Instant)?
    private var operation: Task<Void, Never>?
    private var disconnecting = false
    private var turn: ChatTurn?
    private var consent: ChatConversation?
    private var expiry: Task<Void, Never>?
    private var problem: String?
    private var limit = false
    private var english = PulseLanguage.current == .english
    private weak var dialog: UIViewController?
    private var choice: CheckedContinuation<Int, Error>?
    private var interrupted: ChatTurn?

    private func tr(_ ru: String, _ en: String) -> String { english ? en : ru }

    func attach(to host: UIViewController, emit: @escaping ([String: Any]) -> Void) {
        self.host = host
        self.emit = emit
        if registry == nil {
            do { registry = try ChatKeychain.load(create: false) }
            catch { problem = message(error) }
        }
        resume()
    }

    func resume() {
        guard visible else { return }
        publish(turn: interrupted, cancelled: interrupted != nil)
        interrupted = nil
    }

    func pause() {
        if turn != nil { cancel() }
        clearConsent()
    }

    func detach() {
        emit = nil
        host = nil
        interrupted = nil
        retry = nil
        cancel()
    }

    private func publish(turn result: ChatTurn? = nil, answer: String? = nil, cancelled: Bool = false) {
        guard visible else {
            if host != nil, let result { interrupted = result }
            return
        }
        let busy = operation != nil
        let state = busy ? (turn == nil ? "authorizing" : "sending") :
            (problem != nil ? "error" : (login == nil ? "offline" : "ready"))
        var info: [String: Any] = [
            "registered": registry?.accounts.isEmpty == false, "signedIn": login != nil, "planEnabled": login?.planEnabled == true,
            "state": state, "conversationApproved": consent != nil, "limit": limit
        ]
        info["account"] = login?.label
        info["profileId"] = login?.profile
        info["sessionId"] = login?.id
        info["error"] = problem
        if let result {
            info["id"] = result.id
            info["sessionId"] = result.session
            info["conversationId"] = result.conversation
            info["text"] = answer
        } else { info["conversationId"] = consent?.id }
        if cancelled { info["cancelled"] = true }
        emit?(info)
    }

    func receive(_ body: [String: Any]) {
        guard visible, let action = body["action"] as? String else { return }
        let sameLogin = login != nil && body["sessionId"] as? String == login?.id
        switch action {
        case "cancel":
            if turn == nil { cancel() }
            return
        case "cancelTurn":
            if sameLogin, let turn, body["id"] as? String == turn.id { cancel() }
            return
        case "endConversation":
            guard sameLogin, let id = body["conversationId"] as? String else { return }
            if turn?.conversation == id { cancel() }
            if consent?.id == id { clearConsent(); publish() }
            return
        default: break
        }
        guard operation == nil, host?.presentedViewController == nil else {
            if action == "send", sameLogin { reject(body) }
            return
        }
        switch action {
        case "signIn" where login?.planEnabled != true:
            english = body["lang"] as? String == "en"
        case "signOut" where login != nil, "forget" where registry?.accounts.isEmpty == false:
            clearConsent()
        case "send":
            guard let login, login.planEnabled, let next = ChatTurn(body, session: login.id) else {
                if sameLogin { clearConsent(); reject(body) }
                return
            }
            english = body["lang"] as? String == "en"
            if consent?.permits(next) != true { clearConsent() }
            turn = next
        default: return
        }
        problem = nil
        limit = false
        operation = Task { [weak self] in
            guard let self else { return }
            var answer: String?
            var cancelled = false
            do {
                try self.checkActive()
                if let turn = self.turn { answer = try await self.send(turn) }
                else if action == "signIn" { try await self.signIn() }
                else { try await self.disconnect(forget: action == "forget") }
            } catch {
                self.choose(nil)
                self.clearConsent()
                cancelled = error is CancellationError || Task.isCancelled
                if !cancelled || (error as? ChatFailure).map(Self.unconfirmed) == true {
                    self.problem = self.message(error)
                }
            }
            let finished = self.turn
            self.turn = nil
            self.operation = nil
            self.disconnecting = false
            self.publish(turn: finished, answer: answer, cancelled: cancelled)
        }
        publish(turn: turn)
    }

    private func reject(_ body: [String: Any]) {
        guard let id = body["id"] as? String, UUID(uuidString: id) != nil,
              let login, id != turn?.id else { return }
        let state = turn != nil ? "sending" : operation != nil ? "authorizing" : "ready"
        emit?(["id": id, "cancelled": true, "signedIn": true, "registered": true, "planEnabled": login.planEnabled,
               "account": login.label, "profileId": login.profile, "sessionId": login.id,
               "state": state, "conversationApproved": consent != nil])
    }

    private static func unconfirmed(_ failure: ChatFailure) -> Bool {
        if case .revocation = failure { return true }
        return false
    }

    private func checkActive() throws {
        try Task.checkCancellation()
        guard visible else { throw CancellationError() }
    }

    private func cancel() {
        clearConsent()
        guard !disconnecting else { return }
        operation?.cancel()
        callback.cancel()
        retry = nil
        choose(nil)
    }

    private func clearConsent() {
        consent = nil
        expiry?.cancel()
        expiry = nil
    }

    private func approve(_ request: ChatTurn, model: String) {
        clearConsent()
        let permission = ChatConversation(request, model: model)
        consent = permission
        expiry = Task { [weak self] in
            do { try await Task.sleep(until: permission.deadline, clock: .continuous) }
            catch { return }
            self?.clearConsent()
            self?.publish()
        }
        publish(turn: request)
    }

    private func ask(_ title: String, _ message: String?, options: [String], destructive: Bool = false,
                     allowCancel: Bool = true) async throws -> Int {
        try checkActive()
        guard let host, host.presentedViewController == nil, choice == nil else { throw CancellationError() }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        for (index, label) in options.enumerated() {
            alert.addAction(UIAlertAction(title: label, style: destructive ? .destructive : .default) {
                [weak self] _ in self?.choose(index)
            })
        }
        if allowCancel {
            alert.addAction(UIAlertAction(title: tr("Отмена", "Cancel"), style: .cancel) {
                [weak self] _ in self?.choose(nil)
            })
        }
        let index = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Int, Error>) in
            choice = continuation
            dialog = alert
            host.present(alert, animated: true)
        }
        try checkActive()
        return index
    }

    private func choose(_ index: Int?) {
        let continuation = choice
        choice = nil
        let current = dialog
        dialog = nil
        let finish: () -> Void = {
            if let index { continuation?.resume(returning: index) }
            else { continuation?.resume(throwing: CancellationError()) }
        }
        if let current, current.presentingViewController != nil {
            current.dismiss(animated: false, completion: finish)
        } else { finish() }
    }

    nonisolated func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
        Task { @MainActor [weak self] in
            guard let self, self.dialog === controller else { return }
            self.cancel()
        }
    }

    private func signIn() async throws {
        var records = try ChatKeychain.load(create: true)
        registry = records
        let saved = records.accounts
        let pending = retry
        retry = nil
        var labels = saved.indices.map {
            let suffix = saved[$0].needsConsent ? tr(" · Разрешить тариф", " · Enable plan use") : ""
            return "ChatGPT \($0 + 1)" + suffix
        }
        labels.append(saved.isEmpty ? tr("Продолжить с ChatGPT", "Continue with ChatGPT")
                      : tr("Другой аккаунт", "Another account"))
        if let pending, .now < pending.deadline { labels.append(tr("Повторить последний вход", "Retry last sign-in")) }
        let index: Int
        if let login {
            // A scope upgrade must remain on the same verified registration.
            guard let existing = saved.firstIndex(where: { $0.client == login.client }),
                  !login.planEnabled, saved[existing].needsConsent else { throw ChatFailure.identity }
            index = existing
        } else {
            index = try await ask("ArtSoul Pulse",
                tr("Вход в Safari на сайте OpenAI. Номер подключения и проверочная запись сохранятся на iPhone. Разработчики Pulse не получают вашу почту, имя или сообщения.",
                   "Sign in with OpenAI in Safari. A connection number and verification record stay on this iPhone. Pulse developers do not receive your name, email or messages."),
                options: labels)
        }
        let selected = index < saved.count ? saved[index] : nil
        let client = index > saved.count ? pending?.client : selected?.client
        if index > saved.count, let pending, .now >= pending.deadline { throw ChatFailure.invalid }
        let grant = try await callback.receive(host: records.host, client: client,
                                               reconsent: selected?.needsConsent == true) { [weak self] url in
            guard let self, self.visible, let presenter = self.host, presenter.presentedViewController == nil else {
                self?.callback.cancel()
                return
            }
            let safari = SFSafariViewController(url: url)
            safari.delegate = self
            safari.isModalInPresentation = true
            self.dialog = safari
            presenter.present(safari, animated: true)
        }
        choose(nil)
        try checkActive()
        // Once the exchange has left the phone, await validation even if the UI is cancelled.
        // This permits revocation of a late result without ever installing it as a new login.
        let result: (subject: String, credential: ChatCredential?)
        do {
            result = try await Task { [network] in
                try await network.exchange(grant.attempt, code: grant.code, client: grant.client)
            }.value
        } catch ChatFailure.http(let status, "invalid_grant") {
            try checkActive()
            guard client == nil, [400, 401].contains(status),
                  !saved.contains(where: { $0.client == grant.client }) else { throw ChatFailure.invalid }
            retry = (grant.client, .now + .seconds(600))
            throw ChatFailure.retry
        }
        do {
            try checkActive()
            let number = try records.record(client: grant.client, subject: result.subject,
                                            permitted: result.credential?.permitted == true)
            try ChatKeychain.save(records)
            registry = records
            let credential = result.credential
            if credential?.permitted == true && records.accounts[number].welcomed != true {
                _ = try await ask(tr("Вы используете свой тариф ChatGPT", "You’re using your ChatGPT plan"),
                    tr("Лимиты и кредиты можно проверить в настройках ChatGPT.",
                       "Check usage limits and credits in ChatGPT settings."),
                    options: [tr("Понятно", "Got it")], allowCancel: false)
                try checkActive()
                records.acknowledgePlan(at: number)
                try ChatKeychain.save(records)
                registry = records
            }
            // subject is already a digest bound to this installation, issued client and verified sub.
            let profile = SHA256.hash(data: Data(("pulse-local-profile-v1\n" + result.subject).utf8))
                .map { String(format: "%02x", $0) }.joined()
            login = Login(client: grant.client, label: "ChatGPT \(number + 1)",
                          profile: profile, binding: grant.attempt.binding(subject: result.subject), credential: credential)
        } catch {
            if let credential = result.credential {
                let revoked = await Task { [network] in
                    await network.revoke(client: grant.client, credential: credential)
                }.value
                if !revoked { throw ChatFailure.revocation }
            }
            throw error
        }
    }

    private func disconnect(forget: Bool) async throws {
        let label = forget ? tr("Забыть все подключения", "Forget all connections") : tr("Выйти", "Sign out")
        _ = try await ask(login?.label ?? "ChatGPT",
            forget ? tr("Удалить все регистрации с телефона? При новой регистрации прежний журнал может быть недоступен. Проверьте доступ к тарифу в настройках ChatGPT.",
                        "Remove all registrations from this phone? A new registration may lose access to your previous journal. Review plan access in ChatGPT settings.")
                   : tr("Завершить сеанс на этом телефоне?", "End this session on this phone?"),
            options: [label], destructive: true)
        disconnecting = true
        retry = nil
        let prior = login
        login = nil
        publish()
        var revoked = true
        if let prior, let credential = prior.credential {
            let confirmed = await network.revoke(client: prior.client, credential: credential)
            revoked = confirmed && !prior.uncertain
        }
        if forget, var records = registry {
            records.forget()
            try ChatKeychain.save(records)
            registry = records
        }
        if !revoked { throw ChatFailure.revocation }
    }

    private func credential(_ request: ChatTurn) async throws -> ChatCredential {
        try checkActive()
        guard var current = login, current.id == request.session else { throw CancellationError() }
        guard let original = current.credential, original.permitted else { throw ChatFailure.permission }
        if original.expires <= .now + .seconds(60) {
            // Serialize rotation with subsequent turns and sign-out. Do not lose the
            // replacement credential when a cancellation races an in-flight refresh.
            login?.uncertain = true
            let refreshed: ChatCredential
            do {
                refreshed = try await Task { [network, current] in
                    try await network.refresh(client: current.client, credential: original, binding: current.binding)
                }.value
            } catch ChatFailure.expired {
                login = nil
                throw ChatFailure.expired
            } catch ChatFailure.revocation {
                login = nil
                throw ChatFailure.revocation
            }
            current.credential = refreshed
            current.uncertain = false
            login = current
            if !refreshed.permitted {
                if var records = registry,
                   let saved = records.accounts.first(where: { $0.client == current.client }) {
                    _ = try records.record(client: current.client, subject: saved.subject, permitted: false)
                    try ChatKeychain.save(records)
                    registry = records
                }
                throw ChatFailure.permission
            }
        }
        try checkActive()
        guard let credential = current.credential, credential.permitted else { throw ChatFailure.permission }
        return credential
    }

    private func send(_ request: ChatTurn) async throws -> String {
        if consent?.permits(request) != true {
            clearConsent()
            let current = try await credential(request)
            let models = try await network.models(current)
            let index = try await ask(login?.label ?? "ChatGPT", tr("Выберите модель", "Choose a model"),
                                      options: models.map(\.display_name))
            let model = models[index]
            let note = tr("Один раз — только этот текст. На время беседы — следующие вопросы, включая диктовку, и до трёх последних пар реплик без повторного подтверждения. До 10 минут или 20 вопросов, включая первый. Расходуются лимит или кредиты. Закройте беседу, чтобы остановить передачу.",
                          "Send once shares only this text. Conversation consent also shares subsequent questions, including dictation, and up to three prior exchanges without asking again. Up to 10 minutes or 20 questions including this one. Uses plan allowance or credits. Close the conversation to stop sharing.")
            let mode = try await ask("\(login?.label ?? "ChatGPT") · \(model.display_name)",
                note + "\n\n" + request.text,
                options: [tr("Отправить один раз", "Send once"), tr("На время этой беседы", "Allow for this conversation")])
            if mode == 1 { approve(request, model: model.slug) }
            else {
                let credential = try await credential(request)
                let data = try ChatPayload.request(model: model.slug, text: request.text)
                let answer = try await network.answer(data, credential: credential)
                try checkActive()
                return answer
            }
        }
        let current = try await credential(request)
        guard let body = try consent?.take(request) else { throw CancellationError() }
        let answer = try await network.answer(body, credential: current)
        try checkActive()
        consent?.remember(request, answer: answer)
        if consent?.permits(request) != true { clearConsent() }
        return answer
    }

    private func message(_ error: Error) -> String {
        switch error {
        case ChatFailure.storage:
            return tr("Недоступна связка ключей iPhone. Проверьте код-пароль.", "Check your passcode and iPhone Keychain.")
        case ChatFailure.revocation:
            return tr("Сеанс удалён. Отзыв не подтверждён. Проверьте доступ в настройках ChatGPT.",
                      "Signed out locally. Revocation was not confirmed. Check access in ChatGPT settings.")
        case ChatFailure.retry:
            return tr("Код не принят. Выберите «Продолжить с ChatGPT», затем «Повторить последний вход».",
                      "Code rejected. Choose Continue with ChatGPT and then Retry last sign-in.")
        case ChatFailure.denied:
            return tr("Вход отклонён.", "Sign-in declined.")
        case ChatFailure.expired, ChatFailure.identity:
            return tr("Проверьте аккаунт и войдите в ChatGPT заново.", "Check the account and sign in to ChatGPT again.")
        case ChatFailure.permission:
            return tr("Использование тарифа недоступно. Проверьте разрешения при следующем входе.",
                      "Plan use is unavailable. Check permissions at your next sign-in.")
        case ChatFailure.http(let status, let code):
            if status == 429 || code == "subscription_sharing_usage_limit_exceeded" {
                limit = true
                return tr("Проверьте лимиты в настройках ChatGPT.", "Check your limits in ChatGPT settings.")
            }
            if status == 401 || status == 403 {
                return tr("Проверьте доступ к тарифу для этого аккаунта и региона.",
                          "Check plan availability for this account and region.")
            }
            if status >= 500 || code == "subscription_sharing_usage_unavailable" {
                return tr("ChatGPT временно недоступен. Повторите позже.", "ChatGPT is temporarily unavailable. Try later.")
            }
            fallthrough
        default:
            return tr("Запрос ChatGPT не завершён. Проверьте подключение.", "ChatGPT request failed. Check your connection.")
        }
    }
}
#endif
