#if PULSE_CONNECTED
import CryptoKit
import Foundation
import Security

/// One local public-client attempt. None of its fields are exposed to WebKit.
struct ChatAuthorization {
    static let initialClient = "dynamic_agent_client"
    private static let issuer = "https://auth.openai.com"
    private static let callbackPath = "/auth/callback"
    private let host: String
    private let savedClient: String?
    private let nonce: String
    private let attempt = Attempt()
    let redirectURI: String
    let verifier: String
    let state: String
    let url: URL

    // Copies held by the browser and listener must share the same one-shot check.
    private final class Attempt {
        private let lock = NSLock()
        private let deadline = ContinuousClock.Instant.now + .seconds(600)
        private var consumed = false

        func consume() throws {
            lock.lock()
            defer { lock.unlock() }
            guard !consumed, ContinuousClock.Instant.now < deadline else { throw ChatFailure.invalid }
            consumed = true
        }
    }

    init(host: String, client: String?, port: UInt16, reconsent: Bool = false) throws {
        let prefix = "urn:uuid:"
        guard port > 0, host.hasPrefix(prefix),
              UUID(uuidString: String(host.dropFirst(prefix.count))) != nil,
              client.map(Self.issued) ?? true else { throw ChatFailure.invalid }
        self.host = host
        savedClient = client
        state = try Self.random()
        nonce = try Self.random()
        verifier = try Self.random()
        redirectURI = "http://127.0.0.1:\(port)\(Self.callbackPath)"
        var items: [URLQueryItem] = [
            .init(name: "client_id", value: client ?? Self.initialClient),
            .init(name: "ext_agent_host_id", value: host),
            .init(name: "response_type", value: "code"),
            .init(name: "redirect_uri", value: redirectURI),
            .init(name: "scope", value: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"),
            .init(name: "resource", value: "https://api.openai.com/v1"),
            .init(name: "state", value: state),
            .init(name: "nonce", value: nonce),
            .init(name: "code_challenge_method", value: "S256"),
            .init(name: "code_challenge", value: Self.digest(verifier))
        ]
        if client == nil { items.append(.init(name: "agent_name_hint", value: "ArtSoul Pulse")) }
        else if reconsent { items.append(.init(name: "prompt", value: "consent")) }
        var components = URLComponents(string: Self.issuer + "/api/accounts/authorize")
        components?.queryItems = items
        guard let address = components?.url else { throw ChatFailure.invalid }
        url = address
    }

    private static func issued(_ client: String) -> Bool {
        client != initialClient && (1...256).contains(client.utf8.count)
            && client.range(of: "[^a-zA-Z0-9._~-]", options: .regularExpression) == nil
    }

    private static func random() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw ChatFailure.invalid
        }
        return Data(bytes).base64URL
    }

    private static func digest(_ text: String) -> String {
        Data(SHA256.hash(data: Data(text.utf8))).base64URL
    }

    /// The listener checks the local Host header. Parse only an origin-form request target.
    func callback(_ target: String) throws -> (code: String, client: String) {
        let prefix = Self.callbackPath + "?"
        guard target.utf8.count <= 8192, target.hasPrefix(prefix), !target.contains("#"),
              target.utf8.allSatisfy({ (33...126).contains($0) }) else { throw ChatFailure.invalid }
        var fields = [String: String]()
        for field in target.dropFirst(prefix.count).split(separator: "&", omittingEmptySubsequences: false) {
            let pair = field.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            guard pair.count == 2, let key = String(pair[0]).removingPercentEncoding,
                  !key.isEmpty, fields[key] == nil,
                  let value = pair[1].replacingOccurrences(of: "+", with: " ").removingPercentEncoding
            else { throw ChatFailure.invalid }
            fields[key] = value
        }
        guard fields["state"] == state else { throw ChatFailure.invalid }
        try attempt.consume()
        if fields["error"] == "access_denied" { throw ChatFailure.denied }
        guard fields["error"] == nil, let client = fields["client_id"] ?? savedClient,
              Self.issued(client), savedClient == nil || savedClient == client,
              let code = fields["code"], (1...4096).contains(code.utf8.count),
              code.utf8.allSatisfy({ (33...126).contains($0) }) else { throw ChatFailure.identity }
        return (code, client)
    }

    /// Verify the signed assertion before using its subject. Persist only a host/client-bound digest.
    func subject(idToken: String, client: String, jwks: Data, now: Date = Date()) throws -> String {
        guard savedClient == nil || savedClient == client else { throw ChatFailure.identity }
        return try Self.subject(idToken: idToken, client: client, jwks: jwks, host: host, nonce: nonce, refresh: false, now: now)
    }

    /// Keep a binding to the original nonce in memory without retaining PKCE material.
    struct Binding {
        fileprivate let host: String
        fileprivate let nonce: String
        fileprivate let digest: String

        func check(idToken: String, client: String, jwks: Data, now: Date = Date()) throws {
            let value = try ChatAuthorization.subject(idToken: idToken, client: client, jwks: jwks,
                                                     host: host, nonce: nonce, refresh: true, now: now)
            guard value == digest else { throw ChatFailure.identity }
        }
    }

    func binding(subject: String) -> Binding { Binding(host: host, nonce: nonce, digest: subject) }

    private static func subject(idToken: String, client: String, jwks: Data, host: String,
                                nonce: String, refresh: Bool, now: Date) throws -> String {
        guard Self.issued(client),
              idToken.utf8.count <= 65536, jwks.count <= 1_048_576 else { throw ChatFailure.identity }
        let parts = idToken.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3,
              let header = try? JSONSerialization.jsonObject(with: Data(base64URL: parts[0])) as? [String: Any],
              header["alg"] as? String == "RS256", header["crit"] == nil, header["b64"] == nil,
              let kid = header["kid"] as? String, !kid.isEmpty else { throw ChatFailure.identity }
        let key = try Self.signingKey(kid, from: jwks)
        let signed = Data(parts[0...1].joined(separator: ".").utf8)
        let signature = try Data(base64URL: parts[2])
        guard SecKeyVerifySignature(key, .rsaSignatureMessagePKCS1v15SHA256, signed as CFData, signature as CFData, nil),
              let claims = try? JSONDecoder().decode(Claims.self, from: Data(base64URL: parts[1])),
              claims.iss == Self.issuer, claims.nonce == nonce || (refresh && claims.nonce == nil),
              claims.aud.values.contains(client), claims.aud.values.count == 1 || claims.azp != nil,
              claims.azp == nil || claims.azp == client, claims.exp > now.timeIntervalSince1970,
              claims.iat <= now.timeIntervalSince1970 + 60, claims.iat < claims.exp,
              (claims.nbf ?? 0) <= now.timeIntervalSince1970,
              !claims.sub.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { throw ChatFailure.identity }
        return Self.digest(host + "\n" + client + "\n" + claims.sub)
    }

    private struct Claims: Decodable {
        let iss, sub: String
        let nonce: String?
        let exp, iat: Double
        let nbf: Double?
        let aud: Audience
        let azp: String?

        struct Audience: Decodable {
            let values: [String]
            init(from decoder: Decoder) throws {
                let value = try decoder.singleValueContainer()
                if let single = try? value.decode(String.self) { values = [single] }
                else { values = try value.decode([String].self) }
            }
        }
    }

    private static func signingKey(_ kid: String, from jwks: Data) throws -> SecKey {
        guard let document = try? JSONSerialization.jsonObject(with: jwks) as? [String: Any],
              let keys = document["keys"] as? [[String: Any]] else { throw ChatFailure.identity }
        let matches = keys.filter { $0["kid"] as? String == kid }
        guard matches.count == 1, let jwk = matches.first, jwk["kty"] as? String == "RSA",
              jwk["use"] == nil || jwk["use"] as? String == "sig",
              jwk["alg"] == nil || jwk["alg"] as? String == "RS256",
              jwk["key_ops"] == nil || (jwk["key_ops"] as? [String])?.contains("verify") == true,
              let n = jwk["n"] as? String, let e = jwk["e"] as? String else { throw ChatFailure.identity }
        let modulus = try Data(base64URL: n[...])
        let exponent = try Data(base64URL: e[...])
        guard (256...1024).contains(modulus.count), modulus.first != 0,
              modulus.count > 256 || modulus[0] >= 128, exponent.count <= 4, exponent.first != 0,
              exponent.count > 1 || exponent[0] >= 3, exponent[exponent.count - 1] & 1 == 1
        else { throw ChatFailure.identity }
        // Security accepts an RSA public key in PKCS #1 DER form, SEQUENCE { INTEGER n, INTEGER e }.
        let der = Self.der(0x30, Self.der(0x02, modulus) + Self.der(0x02, exponent))
        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
            kSecAttrKeyClass as String: kSecAttrKeyClassPublic
        ]
        guard let key = SecKeyCreateWithData(der as CFData, attributes as CFDictionary, nil)
        else { throw ChatFailure.identity }
        return key
    }

    // Only called with bounded, non-empty values above.
    private static func der(_ tag: UInt8, _ bytes: Data) -> Data {
        let content = tag == 0x02 && bytes[0] >= 128 ? Data([0]) + bytes : bytes
        let count = content.count
        if count < 128 { return Data([tag, UInt8(count)]) + content }
        if count < 256 { return Data([tag, 0x81, UInt8(count)]) + content }
        return Data([tag, 0x82, UInt8(count >> 8), UInt8(count & 0xff)]) + content
    }
}

private extension Data {
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    init(base64URL part: Substring) throws {
        let base64 = part.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let padding = String(repeating: "=", count: (4 - base64.utf8.count % 4) % 4)
        guard let data = Data(base64Encoded: base64 + padding), !data.isEmpty, data.base64URL == part
        else { throw ChatFailure.identity }
        self = data
    }
}
#endif
