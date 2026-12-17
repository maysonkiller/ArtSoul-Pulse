#if PULSE_CONNECTED
import CryptoKit
import Foundation
import Security
import XCTest
@testable import Pulse

final class ChatAuthorizationTests: XCTestCase {
    private let host = "urn:uuid:" + UUID().uuidString.lowercased()
    private let client = "local-test-client"

    private func fields(_ attempt: ChatAuthorization) throws -> [String: String] {
        let query = try XCTUnwrap(URLComponents(url: attempt.url, resolvingAgainstBaseURL: false)?.queryItems)
        return Dictionary(uniqueKeysWithValues: query.map { ($0.name, $0.value ?? "") })
    }

    func testRegistrationAndReturningClient() throws {
        XCTAssertThrowsError(try ChatAuthorization(host: host, client: nil, port: 0))
        XCTAssertThrowsError(try ChatAuthorization(host: "invalid", client: nil, port: 4321))
        XCTAssertThrowsError(try ChatAuthorization(host: host, client: ChatAuthorization.initialClient, port: 4321))
        let first = try ChatAuthorization(host: host, client: nil, port: 4321, reconsent: true)
        let params = try fields(first)
        XCTAssertEqual(first.url.scheme, "https")
        XCTAssertEqual(first.url.host, "auth.openai.com")
        XCTAssertEqual(first.url.path, "/api/accounts/authorize")
        XCTAssertEqual(params["redirect_uri"], "http://127.0.0.1:4321/auth/callback")
        XCTAssertEqual(params["client_id"], "dynamic_agent_client")
        XCTAssertEqual(params["ext_agent_host_id"], host)
        XCTAssertEqual(params["agent_name_hint"], "ArtSoul Pulse")
        XCTAssertEqual(params["resource"], "https://api.openai.com/v1")
        XCTAssertEqual(params["scope"], "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct")
        XCTAssertNil(params["prompt"])
        XCTAssertEqual(first.verifier.utf8.count, 43)
        XCTAssertFalse(first.url.absoluteString.contains(first.verifier))
        XCTAssertEqual(params["code_challenge_method"], "S256")
        XCTAssertEqual(params["code_challenge"], encode(Data(SHA256.hash(data: Data(first.verifier.utf8)))))
        let next = try ChatAuthorization(host: host, client: client, port: 4322)
        let returning = try fields(next)
        XCTAssertNil(returning["agent_name_hint"])
        XCTAssertNil(returning["prompt"])
        XCTAssertEqual(returning["client_id"], client)
        XCTAssertEqual(returning["ext_agent_host_id"], host)
        XCTAssertNotEqual(first.verifier, next.verifier)
        XCTAssertNotEqual(first.state, next.state)
        XCTAssertNotEqual(params["nonce"], returning["nonce"])
        let consent = try ChatAuthorization(host: host, client: client, port: 4323, reconsent: true)
        XCTAssertEqual(try fields(consent)["prompt"], "consent")
    }

    func testOnlyMatchingCallbackOnceEvenAcrossCopies() throws {
        let attempt = try ChatAuthorization(host: host, client: nil, port: 4321)
        let copy = attempt
        let valid = "/auth/callback?state=\(attempt.state)&client_id=\(client)&code=x%2By%3D"
        for invalid in [
            "http://127.0.0.1:4321" + valid, "/" + valid, valid + "#other", valid + "&state=extra",
            valid + "&%63ode=extra", valid + "&x=%", valid.replacingOccurrences(of: "auth", with: "%61uth"),
            valid.replacingOccurrences(of: attempt.state, with: "wrong")
        ] { XCTAssertThrowsError(try attempt.callback(invalid)) }
        let grant = try attempt.callback(valid)
        XCTAssertEqual(grant.client, client)
        XCTAssertEqual(grant.code, "x+y=")
        XCTAssertThrowsError(try copy.callback(valid))
    }

    func testDeniedConsentAndClientSubstitution() throws {
        let returning = try ChatAuthorization(host: host, client: client, port: 4321)
        let grant = try returning.callback("/auth/callback?state=\(returning.state)&code=x")
        XCTAssertEqual(grant.client, client)
        let denied = try ChatAuthorization(host: host, client: client, port: 4321)
        let start = "/auth/callback?state=\(denied.state)"
        XCTAssertThrowsError(try denied.callback(start + "&error=access_denied&code=x")) { error in
            guard case ChatFailure.denied = error else { return XCTFail("Expected consent denial") }
        }
        XCTAssertThrowsError(try denied.callback(start + "&code=x"))
        for (saved, suffix) in [(nil, ""), (nil, "&client_id=dynamic_agent_client"),
                                (client, "&client_id=different"), (client, "&client_id=")] as [(String?, String)] {
            let attempt = try ChatAuthorization(host: host, client: saved, port: 4321)
            XCTAssertThrowsError(try attempt.callback("/auth/callback?state=\(attempt.state)&code=x" + suffix))
        }
    }

    private func encode(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "=", with: "")
    }

    // Test keys are ephemeral. Read the two unsigned integers from Security's PKCS #1 public export.
    private func jwk(for key: SecKey) throws -> [String: String] {
        let publicKey = try XCTUnwrap(SecKeyCopyPublicKey(key))
        let data = try XCTUnwrap(SecKeyCopyExternalRepresentation(publicKey, nil)) as Data
        var bytes = ArraySlice(data)
        func read() throws -> UInt8 { try XCTUnwrap(bytes.popFirst()) }
        func length(_ tag: UInt8) throws -> Int {
            XCTAssertEqual(try read(), tag)
            let first = try read()
            if first < 128 { return Int(first) }
            var count = 0
            for _ in 0..<Int(first & 127) { count = count * 256 + Int(try read()) }
            return count
        }
        func integer() throws -> String {
            let size = try length(0x02)
            let value = bytes.prefix(size).drop(while: { $0 == 0 })
            bytes = bytes.dropFirst(size)
            return encode(Data(value))
        }
        _ = try length(0x30)
        let modulus = try integer()
        let exponent = try integer()
        return ["kid": "test", "kty": "RSA", "alg": "RS256", "use": "sig", "n": modulus, "e": exponent]
    }

    func testVerifiesSignatureAndBindsSubjectToHostAndClient() throws {
        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
            kSecAttrKeySizeInBits as String: 2048
        ]
        let key = try XCTUnwrap(SecKeyCreateRandomKey(attributes as CFDictionary, nil))
        let jwk = try jwk(for: key)
        let keys = try JSONSerialization.data(withJSONObject: ["keys": [jwk]])
        let attempt = try ChatAuthorization(host: host, client: client, port: 4321)
        let now = Date(timeIntervalSince1970: 1000)
        let claims: [String: Any] = [
            "iss": "https://auth.openai.com", "aud": client, "sub": "synthetic",
            "iat": 900, "exp": 1100, "nonce": try XCTUnwrap(fields(attempt)["nonce"])
        ]
        func signed(_ changes: [String: Any], alg: String = "RS256") throws -> String {
            let header = encode(try JSONSerialization.data(withJSONObject: ["alg": alg, "kid": "test"]))
            let payload = encode(try JSONSerialization.data(withJSONObject: claims.merging(changes) { _, value in value }))
            let message = header + "." + payload
            let signature = try XCTUnwrap(SecKeyCreateSignature(key, .rsaSignatureMessagePKCS1v15SHA256,
                                                                Data(message.utf8) as CFData, nil))
            return message + "." + encode(signature as Data)
        }
        func validate(_ token: String, using jwks: Data? = nil) throws -> String {
            try attempt.subject(idToken: token, client: client, jwks: jwks ?? keys, now: now)
        }
        let token = try signed([:])
        let expected = encode(Data(SHA256.hash(data: Data((host + "\n" + client + "\nsynthetic").utf8))))
        XCTAssertEqual(try validate(token), expected)
        let binding = attempt.binding(subject: expected)
        XCTAssertNoThrow(try binding.check(idToken: token, client: client, jwks: keys, now: now))
        XCTAssertThrowsError(try binding.check(idToken: signed(["sub":"another"]), client: client, jwks: keys, now: now))
        XCTAssertThrowsError(try binding.check(idToken: signed(["nonce":"wrong"]), client: client, jwks: keys, now: now))
        XCTAssertEqual(try validate(signed(["aud": [client, "other"], "azp": client])), expected)
        let invalid: [[String: Any]] = [
            ["iss": "https://example.invalid"], ["aud": "other"], ["aud": [client, "other"]],
            ["azp": "other"], ["nonce": "wrong"], ["sub": ""], ["exp": 1000], ["exp": true],
            ["iat": 1061], ["nbf": 1001]
        ]
        for change in invalid { XCTAssertThrowsError(try validate(signed(change))) }
        XCTAssertThrowsError(try validate(signed([:], alg: "none")))
        for malformed in ["", "a.b.c", token + ".extra", token + "=", String(repeating: "a", count: 65537)] {
            XCTAssertThrowsError(try validate(malformed))
        }
        for change in [["kid": "other"], ["alg": "HS256"], ["use": "enc"], ["n": ""], ["e": "AA"]] {
            let wrongKey = jwk.merging(change) { _, value in value }
            let wrongSet = try JSONSerialization.data(withJSONObject: ["keys": [wrongKey]])
            XCTAssertThrowsError(try validate(token, using: wrongSet))
        }
        let duplicate = try JSONSerialization.data(withJSONObject: ["keys": [jwk, jwk]])
        XCTAssertThrowsError(try validate(token, using: duplicate))
        var parts = token.components(separatedBy: ".")
        parts[1] = encode(try JSONSerialization.data(withJSONObject: claims.merging(["sub": "other"]) { _, v in v }))
        XCTAssertThrowsError(try validate(parts.joined(separator: ".")))
    }
}
#endif
