#if PULSE_CONNECTED
import Foundation

enum ChatFailure: Error {
    case invalid, denied, identity, permission, storage, retry, expired, revocation
    case http(Int, String)
}

struct ChatRegistry: Codable {
    struct Account: Codable {
        let client: String
        let subject: String
        var needsConsent: Bool
        // Optional for compatibility with registrations created before 0.9.
        var welcomed: Bool?
    }

    let host: String
    private(set) var accounts: [Account] = []

    init() { host = "urn:uuid:" + UUID().uuidString.lowercased() }

    /// The verified subject is a digest specific to this installation and issued client.
    mutating func record(client: String, subject: String, permitted: Bool) throws -> Int {
        if let index = accounts.firstIndex(where: { $0.client == client }) {
            guard accounts[index].subject == subject else { throw ChatFailure.identity }
            accounts[index].needsConsent = !permitted
            return index
        }
        accounts.append(Account(client: client, subject: subject, needsConsent: !permitted))
        return accounts.count - 1
    }

    mutating func forget() { accounts.removeAll() }

    mutating func acknowledgePlan(at index: Int) {
        accounts[index].welcomed = true
    }
}

struct ChatCredential {
    let access: String
    let refresh: String
    let scopes: Set<String>
    let expires: ContinuousClock.Instant

    var permitted: Bool {
        scopes.isSuperset(of: ["chatgpt.tokens.use.direct", "resource.invoke"])
    }

    init(_ data: Data, previous: Set<String>? = nil, now: ContinuousClock.Instant = .now) throws {
        struct Grant: Decodable {
            let token_type: String
            let access_token: String
            let refresh_token: String
            let expires_in: Int
            let scope: String?
        }
        let grant = try JSONDecoder().decode(Grant.self, from: data)
        guard grant.token_type.lowercased() == "bearer", (1...86_400).contains(grant.expires_in),
              (1...65_536).contains(grant.access_token.utf8.count),
              grant.access_token.range(of: "[^a-zA-Z0-9._~+/=-]", options: .regularExpression) == nil,
              (1...65_536).contains(grant.refresh_token.utf8.count) else { throw ChatFailure.invalid }
        access = grant.access_token
        refresh = grant.refresh_token
        scopes = grant.scope.map { Set($0.split(separator: " ").map(String.init)) } ?? previous ?? []
        expires = now + .seconds(grant.expires_in)
    }
}

struct ChatTurn {
    let id: String
    let session: String
    let conversation: String
    let text: String

    init?(_ body: [String: Any], session: String) {
        guard body["sessionId"] as? String == session, UUID(uuidString: session) != nil,
              let id = body["id"] as? String, UUID(uuidString: id) != nil,
              let conversation = body["conversationId"] as? String, UUID(uuidString: conversation) != nil,
              let text = body["text"] as? String, text.utf16.count <= 8192,
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              text.range(of: #"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u202A-\u202E\u2066-\u2069]"#,
                         options: .regularExpression) == nil else { return nil }
        self.id = id
        self.session = session
        self.conversation = conversation
        self.text = text
    }
}

/// A grant is bound to one foreground conversation, one login and one selected model.
struct ChatConversation {
    let session: String
    let id: String
    let model: String
    let deadline: ContinuousClock.Instant
    private var seen = Set<String>()
    private var waiting: String?
    var sent: Int { seen.count }
    private(set) var history: [(question: String, answer: String)] = []

    init(_ turn: ChatTurn, model: String, now: ContinuousClock.Instant = .now) {
        session = turn.session
        id = turn.conversation
        self.model = model
        deadline = now + .seconds(600)
    }

    func permits(_ turn: ChatTurn, now: ContinuousClock.Instant = .now) -> Bool {
        session == turn.session && id == turn.conversation && now < deadline && sent < 20
    }

    mutating func take(_ turn: ChatTurn, now: ContinuousClock.Instant = .now) throws -> Data {
        guard permits(turn, now: now), !seen.contains(turn.id) else { throw ChatFailure.denied }
        let result = try ChatPayload.request(model: model, text: turn.text, history: history)
        seen.insert(turn.id)
        waiting = turn.id
        return result
    }

    mutating func remember(_ turn: ChatTurn, answer: String) {
        guard permits(turn), waiting == turn.id else { return }
        waiting = nil
        history.append((turn.text, answer))
        while history.count > 3 || history.reduce(0, { $0 + $1.question.utf16.count + $1.answer.utf16.count }) > 16_384 {
            history.removeFirst()
        }
    }
}

enum ChatPayload {
    struct Model {
        let slug: String
        let display_name: String
    }

    static func catalog(_ data: Data) throws -> [Model] {
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard let rows = json?["models"] as? [[String: Any]] else { throw ChatFailure.invalid }
        var result: [Model] = []
        for row in rows where row["visibility"] as? String == "list" {
            guard let slug = row["slug"] as? String, (1...128).contains(slug.utf8.count),
                  slug.range(of: "[^a-zA-Z0-9._:-]", options: .regularExpression) == nil,
                  let name = row["display_name"] as? String, (1...150).contains(name.utf16.count),
                  name.rangeOfCharacter(from: .controlCharacters) == nil else { throw ChatFailure.invalid }
            if !result.contains(where: { $0.slug == slug }) {
                result.append(Model(slug: slug, display_name: name))
            }
        }
        guard !result.isEmpty else { throw ChatFailure.invalid }
        return result
    }

    static func request(model: String, text: String, history: [(question: String, answer: String)] = []) throws -> Data {
        var input: [[String: String]] = []
        for pair in history {
            input.append(["role": "user", "content": pair.question])
            input.append(["role": "assistant", "content": pair.answer])
        }
        input.append(["role": "user", "content": text])
        return try JSONSerialization.data(withJSONObject: [
            "model": model, "input": input, "store": false, "stream": true
        ])
    }

    static func form(_ fields: [String: String]) throws -> Data {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        let parts = try fields.map { key, value -> String in
            guard let encoded = value.addingPercentEncoding(withAllowedCharacters: allowed) else {
                throw ChatFailure.invalid
            }
            return key + "=" + encoded
        }
        return Data(parts.joined(separator: "&").utf8)
    }

    static func revocationURL(_ data: Data) throws -> URL {
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard json?["issuer"] as? String == "https://auth.openai.com",
              let raw = json?["revocation_endpoint"] as? String,
              raw.hasPrefix("https://auth.openai.com/"), let url = URL(string: raw),
              url.host == "auth.openai.com", url.user == nil, url.password == nil, url.port == nil,
              url.query == nil, url.fragment == nil, url.path.count > 1 else { throw ChatFailure.invalid }
        return url
    }
}

/// Preserve blank lines in the SSE stream. A transport EOF never commits partial text.
struct ChatStream {
    private var line = Data()
    private var data = Data()
    private var answer = ""
    private var count = 0

    mutating func consume(_ byte: UInt8) throws -> String? {
        count += 1
        guard count <= 4_000_000 else { throw ChatFailure.invalid }
        if byte != 10 { line.append(byte); return nil }
        if line.last == 13 { line.removeLast() }
        defer { line.removeAll(keepingCapacity: true) }
        if !line.isEmpty {
            if line.starts(with: "data:".utf8) {
                data.append(contentsOf: line.dropFirst(5))
                data.append(10)
            }
            return nil
        }
        guard !data.isEmpty else { return nil }
        defer { data.removeAll(keepingCapacity: true) }
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = json["type"] as? String else { throw ChatFailure.invalid }
        switch type {
        case "response.output_text.delta":
            guard let delta = json["delta"] as? String else { throw ChatFailure.invalid }
            answer += delta
            guard answer.utf16.count <= 65_536 else { throw ChatFailure.invalid }
        case "response.completed":
            guard !answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw ChatFailure.invalid }
            return answer
        case "response.failed", "response.incomplete", "error":
            let response = json["response"] as? [String: Any] ?? json
            let error = response["error"] as? [String: Any] ?? response
            throw ChatFailure.http(200, error["code"] as? String ?? "")
        default: break
        }
        return nil
    }
}
#endif
