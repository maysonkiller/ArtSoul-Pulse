#if PULSE_CONNECTED
import Foundation

/// A redirect must never forward a bearer credential or replay a POST.
private final class ChatRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

final class ChatService {
    private let network: URLSession
    private let token = URL(string: "https://auth.openai.com/api/accounts/oauth/token")!
    private let resource = "https://api.openai.com/v1"
    private let discovery = URL(string: "https://auth.openai.com/.well-known/openid-configuration")!
    private let jwks = URL(string: "https://auth.openai.com/.well-known/jwks.json")!

    init() {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForResource = 90
        network = URLSession(configuration: config, delegate: ChatRedirects(), delegateQueue: nil)
    }

    deinit { network.invalidateAndCancel() }

    /// Dedicated, uncredentialed transport for the optional network check.
    /// No account, registration, challenge ID, language or prompt travels with it.
    static func publicAddress() async throws -> String {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForResource = 5
        let client = URLSession(configuration: config, delegate: ChatRedirects(), delegateQueue: nil)
        defer { client.invalidateAndCancel() }
        let url = URL(string: "https://api64.ipify.org/?format=json")!
        var request = URLRequest(url: url, timeoutInterval: 5)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        request.setValue("", forHTTPHeaderField: "User-Agent")
        request.setValue("*", forHTTPHeaderField: "Accept-Language")
        try Task.checkCancellation()
        let (bytes, result) = try await client.bytes(for: request)
        guard let http = result as? HTTPURLResponse, http.statusCode == 200,
              http.url == url, http.mimeType == "application/json",
              http.expectedContentLength <= 256 else { throw ChatFailure.invalid }
        var data = Data()
        for try await byte in bytes {
            try Task.checkCancellation()
            guard data.count < 256 else { throw ChatFailure.invalid }
            data.append(byte)
        }
        return try ChatNetwork.parse(data)
    }

    func exchange(_ attempt: ChatAuthorization, code: String, client: String) async throws
        -> (subject: String, credential: ChatCredential?) {
        let data = try await request(token, post: ChatPayload.form([
            "grant_type": "authorization_code", "client_id": client, "code": code,
            "code_verifier": attempt.verifier, "redirect_uri": attempt.redirectURI, "resource": resource
        ]))
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        // A valid identity can exist without a grant to spend a plan. Never
        // treat an access token alone or an omitted scope as permission.
        let scopes = Set((json?["scope"] as? String ?? "").split(separator: " ").map(String.init))
        let allowed = scopes.isSuperset(of: ["chatgpt.tokens.use.direct", "resource.invoke"])
        let credential = allowed ? try ChatCredential(data) : nil
        do {
            guard let identity = json?["id_token"] as? String else { throw ChatFailure.identity }
            let keys = try await request(jwks)
            let subject = try attempt.subject(idToken: identity, client: client, jwks: keys)
            return (subject, credential)
        } catch {
            if let credential, !(await revoke(client: client, credential: credential)) { throw ChatFailure.revocation }
            throw error
        }
    }

    func refresh(client: String, credential: ChatCredential, binding: ChatAuthorization.Binding) async throws -> ChatCredential {
        let data: Data
        do {
            data = try await request(token, post: ChatPayload.form([
                "grant_type": "refresh_token", "client_id": client,
                "refresh_token": credential.refresh, "resource": resource
            ]))
        } catch ChatFailure.http(let status, let code) {
            if [400, 401, 403].contains(status),
               ["invalid_grant", "invalid_refresh_token", "refresh_token_expired", "token_expired",
                "refresh_token_invalidated", "refresh_token_reused"].contains(code) { throw ChatFailure.expired }
            throw ChatFailure.http(status, code)
        }
        let next = try ChatCredential(data, previous: credential.scopes)
        do {
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            if let value = json?["id_token"] {
                guard let identity = value as? String else { throw ChatFailure.identity }
                let keys = try await request(jwks)
                try binding.check(idToken: identity, client: client, jwks: keys)
            }
            return next
        } catch {
            guard await revoke(client: client, credential: next) else { throw ChatFailure.revocation }
            throw ChatFailure.expired
        }
    }

    func revoke(client: String, credential: ChatCredential) async -> Bool {
        for attempt in 0...1 {
            do {
                let metadata = try await request(discovery)
                let url = try ChatPayload.revocationURL(metadata)
                _ = try await request(url, post: ChatPayload.form([
                    "client_id": client, "token": credential.refresh, "token_type_hint": "refresh_token"
                ]))
                return true
            } catch ChatFailure.http(let status, _) where status < 500 { return false }
            catch {
                if attempt == 0 { try? await Task.sleep(for: .milliseconds(800)) }
            }
        }
        return false
    }

    func models(_ credential: ChatCredential) async throws -> [ChatPayload.Model] {
        let url = URL(string: resource + "/models")!
        let data = try await request(url, credential: credential)
        return try ChatPayload.catalog(data)
    }

    func answer(_ body: Data, credential: ChatCredential) async throws -> String {
        let url = URL(string: resource + "/responses")!
        let data = try await request(url, post: body, credential: credential, stream: true)
        return String(decoding: data, as: UTF8.self)
    }

    private func request(_ url: URL, post: Data? = nil, credential: ChatCredential? = nil,
                         stream: Bool = false) async throws -> Data {
        try Task.checkCancellation()
        var request = URLRequest(url: url, timeoutInterval: stream ? 75 : 15)
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        request.setValue(stream ? "text/event-stream" : "application/json", forHTTPHeaderField: "Accept")
        if let credential {
            guard credential.permitted, credential.expires > .now,
                  [resource + "/models", resource + "/responses"].contains(url.absoluteString)
            else { throw ChatFailure.permission }
            request.setValue("Bearer " + credential.access, forHTTPHeaderField: "Authorization")
        }
        if let post {
            request.httpMethod = "POST"
            request.httpBody = post
            request.setValue(stream ? "application/json" : "application/x-www-form-urlencoded",
                             forHTTPHeaderField: "Content-Type")
        }
        let (bytes, result) = try await network.bytes(for: request)
        defer { bytes.task.cancel() }
        guard let response = result as? HTTPURLResponse, response.url == url else { throw ChatFailure.invalid }
        if response.statusCode == 200 && stream {
            guard response.mimeType == "text/event-stream" else { throw ChatFailure.invalid }
            var events = ChatStream()
            for try await byte in bytes {
                try Task.checkCancellation()
                if let answer = try events.consume(byte) { return Data(answer.utf8) }
            }
            throw ChatFailure.invalid
        }
        var body = Data()
        let limit = response.statusCode == 200 ? 2_000_000 : 65_536
        for try await byte in bytes {
            try Task.checkCancellation()
            guard body.count < limit else { throw ChatFailure.invalid }
            body.append(byte)
        }
        guard response.statusCode == 200 else {
            let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            let error = json?["error"]
            let code = (error as? [String: Any])?["code"] as? String ?? error as? String ?? ""
            throw ChatFailure.http(response.statusCode, code)
        }
        return body
    }
}
#endif
