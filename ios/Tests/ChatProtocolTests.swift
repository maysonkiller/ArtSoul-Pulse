#if PULSE_CONNECTED
import Foundation
import XCTest
@testable import Pulse

/// Pure protocol checks. No account, Keychain access, microphone or network.
final class ChatProtocolTests: XCTestCase {
    private let session = UUID().uuidString
    private let conversation = UUID().uuidString

    private func turn(_ text: String = "Question", login: String? = nil, chat: String? = nil) throws -> ChatTurn {
        let current = login ?? session
        return try XCTUnwrap(ChatTurn(["id": UUID().uuidString, "text": text,
                                      "sessionId": current, "conversationId": chat ?? conversation], session: current))
    }

    private func json(_ data: Data) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    func testRegistrationKeepsClientAndVerifiedIdentityTogether() throws {
        var registry = ChatRegistry()
        let host = registry.host
        XCTAssertNotEqual(host, ChatRegistry().host)
        XCTAssertEqual(try registry.record(client: "first", subject: "one", permitted: false), 0)
        XCTAssertEqual(try registry.record(client: "second", subject: "two", permitted: true), 1)
        XCTAssertThrowsError(try registry.record(client: "first", subject: "two", permitted: true))
        XCTAssertEqual(registry.accounts.map(\.needsConsent), [true, false])
        XCTAssertEqual(try registry.record(client: "first", subject: "one", permitted: true), 0)
        let data = try JSONEncoder().encode(registry)
        let stored = try XCTUnwrap(json(data)["accounts"] as? [[String: Any]])
        for account in stored { XCTAssertEqual(Set(account.keys), ["client", "subject", "needsConsent"]) }
        registry = try JSONDecoder().decode(ChatRegistry.self, from: data)
        XCTAssertEqual(registry.accounts.map(\.client), ["first", "second"])
        XCTAssertEqual(registry.accounts.map(\.subject), ["one", "two"])
        XCTAssertEqual(registry.accounts.map(\.needsConsent), [false, false])
        registry.acknowledgePlan(at: 0)
        registry = try JSONDecoder().decode(ChatRegistry.self, from: JSONEncoder().encode(registry))
        XCTAssertEqual(registry.accounts[0].welcomed, true)
        XCTAssertNil(registry.accounts[1].welcomed)
        registry.forget()
        XCTAssertTrue(registry.accounts.isEmpty)
        XCTAssertEqual(registry.host, host)
    }

    func testExactPlanPermissionsAndExpiry() throws {
        let now = ContinuousClock.Instant.now
        func grant(_ changes: [String: Any], prior: Set<String>? = nil) throws -> ChatCredential {
            let base: [String: Any] = ["token_type": "Bearer", "access_token": "fixture",
                                       "refresh_token": "fixture", "expires_in": 600]
            let data = try JSONSerialization.data(withJSONObject: base.merging(changes) { _, value in value })
            return try ChatCredential(data, previous: prior, now: now)
        }
        let full = try grant(["scope": "openid resource.invoke chatgpt.tokens.use.direct"])
        XCTAssertTrue(full.permitted)
        XCTAssertEqual(full.expires, now + .seconds(600))
        XCTAssertFalse(try grant([:]).permitted)
        XCTAssertTrue(try grant([:], prior: full.scopes).permitted)
        for scope in ["", "openid", "resource.invoke", "chatgpt.tokens.use.direct",
                      "resource.invoke chatgpt.tokens.use.direct.extra", "other.resource.invoke chatgpt.tokens.use.direct"] {
            XCTAssertFalse(try grant(["scope": scope], prior: full.scopes).permitted)
        }
        let invalid: [[String: Any]] = [
            ["token_type": "Basic"], ["expires_in": 0], ["expires_in": true], ["expires_in": 86_401],
            ["access_token": ""], ["access_token": "fixture\r\nExtra: value"], ["refresh_token": ""]
        ]
        for fields in invalid { XCTAssertThrowsError(try grant(fields)) }
    }

    func testTurnRequiresCurrentSessionAndBoundedText() throws {
        let text = String(repeating: "🌊", count: 4096)
        let body: [String: Any] = ["id": UUID().uuidString, "conversationId": conversation,
                                   "sessionId": session, "text": text]
        XCTAssertEqual(ChatTurn(body, session: session)?.text, text)
        XCTAssertNil(ChatTurn(body, session: UUID().uuidString))
        for field in ["id", "conversationId", "sessionId"] {
            var invalid = body
            invalid[field] = "invalid"
            XCTAssertNil(ChatTurn(invalid, session: field == "sessionId" ? "invalid" : session))
        }
        for bad in [" \r\n", "a\u{0000}b", "a\u{202E}b", "a\u{2069}b", text + "x"] {
            XCTAssertNil(ChatTurn(body.merging(["text": bad]) { _, new in new }, session: session))
        }
    }

    func testConversationCannotBeExtendedBySending() throws {
        let start = ContinuousClock.Instant.now
        let first = try turn()
        var fresh = ChatConversation(first, model: "test", now: start)
        XCTAssertTrue(fresh.permits(first, now: start + .seconds(599)))
        XCTAssertThrowsError(try fresh.take(first, now: start + .seconds(600)))
        XCTAssertEqual(fresh.sent, 0)
        var expired = ChatConversation(first, model: "test", now: start - .seconds(601))
        expired.remember(first, answer: "late")
        XCTAssertTrue(expired.history.isEmpty)
        var chat = ChatConversation(first, model: "test", now: start)
        for i in 1...20 { _ = try chat.take(turn(), now: start + .seconds(i)) }
        XCTAssertThrowsError(try chat.take(turn(), now: start + .seconds(21)))
        XCTAssertEqual(chat.sent, 20)
    }

    func testCancelledTurnAndLateResponsesStayOutOfAnotherConversation() throws {
        let previous = try turn("Previous")
        var old = ChatConversation(previous, model: "test")
        _ = try old.take(previous)
        // A cancelled stream has no completed answer to remember.
        XCTAssertNil(try read(delta("uncommitted")))
        XCTAssertTrue(old.history.isEmpty)
        for next in [try turn("New", login: UUID().uuidString), try turn("New", chat: UUID().uuidString)] {
            XCTAssertThrowsError(try old.take(next))
            var fresh = ChatConversation(next, model: "new")
            fresh.remember(previous, answer: "late")
            XCTAssertTrue(fresh.history.isEmpty)
            let body = try json(fresh.take(next))
            XCTAssertEqual(body["input"] as? [[String: String]], [["role": "user", "content": "New"]])
        }
        XCTAssertEqual(old.sent, 1)
    }

    func testOneTransmissionPerQuestionAndNoUnsolicitedHistory() throws {
        let next = try turn("Next")
        var chat = ChatConversation(next, model: "test")
        _ = try chat.take(next)
        XCTAssertThrowsError(try chat.take(next))
        chat.remember(try turn("Other"), answer: "unrequested")
        chat.remember(next, answer: "committed")
        chat.remember(next, answer: "replayed")
        XCTAssertEqual(chat.history.map(\.answer), ["committed"])
        XCTAssertEqual(chat.sent, 1)
    }

    func testHistoryHasOnlyLastThreePairsAndCurrentQuestion() throws {
        var chat = ChatConversation(try turn(), model: "selected")
        for i in 1...4 {
            let question = try turn("Q\(i)")
            _ = try chat.take(question)
            chat.remember(question, answer: "A\(i)")
        }
        let body = try json(chat.take(turn("Q5")))
        XCTAssertEqual(Set(body.keys), ["model", "store", "stream", "input"])
        XCTAssertEqual(body["model"] as? String, "selected")
        XCTAssertEqual(body["stream"] as? Bool, true)
        XCTAssertEqual(body["store"] as? Bool, false)
        let input = try XCTUnwrap(body["input"] as? [[String: String]])
        XCTAssertEqual(input.compactMap { $0["role"] }, ["user", "assistant", "user", "assistant", "user", "assistant", "user"])
        XCTAssertEqual(input.compactMap { $0["content"] }, ["Q2", "A2", "Q3", "A3", "Q4", "A4", "Q5"])
    }

    func testHistoryEvictsWholePairsAtUTF16Boundary() throws {
        let half = String(repeating: "🌊", count: 4096)
        let large = try turn(half)
        let small = try turn("new")
        var chat = ChatConversation(large, model: "test")
        _ = try chat.take(large)
        chat.remember(large, answer: half)
        XCTAssertEqual(chat.history.count, 1)
        _ = try chat.take(small)
        chat.remember(small, answer: "ok")
        XCTAssertEqual(chat.history.map(\.question), ["new"])
        let oversized = try turn(half)
        _ = try chat.take(oversized)
        chat.remember(oversized, answer: half + "x")
        XCTAssertTrue(chat.history.isEmpty)
    }

    func testFormEncodingAndTrustedRevocationEndpoint() throws {
        let form = try ChatPayload.form(["code": "a+b =%&/Я", "client_id": "test-._~"])
        XCTAssertEqual(Set(String(decoding: form, as: UTF8.self).components(separatedBy: "&")),
                       ["code=a%2Bb%20%3D%25%26%2F%D0%AF", "client_id=test-._~"])
        let origin = "https://auth.openai.com"
        let expected = origin + "/revocation"
        func endpoint(_ address: String, issuer: String? = nil) throws -> URL {
            let data = try JSONSerialization.data(withJSONObject: ["issuer": issuer ?? origin, "revocation_endpoint": address])
            return try ChatPayload.revocationURL(data)
        }
        XCTAssertEqual(try endpoint(expected).absoluteString, expected)
        XCTAssertThrowsError(try endpoint(expected, issuer: "https://other.invalid"))
        for url in [origin, origin + "/", origin + ".invalid/revoke", "http://auth.openai.com/revoke",
                    "https://user@auth.openai.com/revoke", origin + ":8080/revoke", expected + "?x", expected + "#x"] {
            XCTAssertThrowsError(try endpoint(url))
        }
    }

    func testVisibleCatalogPreservesOrderAndRejectsBadLabels() throws {
        func models(_ rows: [[String: String]]) throws -> [ChatPayload.Model] {
            try ChatPayload.catalog(JSONSerialization.data(withJSONObject: ["models": rows]))
        }
        let first = ["visibility": "list", "slug": "z-1", "display_name": "Z"]
        let next = ["visibility": "list", "slug": "a:2", "display_name": "A"]
        let hidden = ["visibility": "hidden", "slug": "hidden"]
        let result = try models([hidden, first, next, first])
        XCTAssertEqual(result.map(\.slug), ["z-1", "a:2"])
        XCTAssertEqual(result.map(\.display_name), ["Z", "A"])
        XCTAssertThrowsError(try models([hidden]))
        for bad in [["slug": "not/valid"], ["slug": ""], ["display_name": "new\nline"],
                    ["display_name": String(repeating: "x", count: 151)]] {
            XCTAssertThrowsError(try models([first.merging(bad) { _, new in new }]))
        }
    }

    private func read(_ events: String) throws -> String? {
        var stream = ChatStream()
        for byte in events.utf8 {
            if let answer = try stream.consume(byte) { return answer }
        }
        return nil
    }

    private func delta(_ value: String) -> String {
        "data: {\"type\":\"response.output_text.delta\",\"delta\":\"\(value)\"}\n\n"
    }

    private let done = "data: {\"type\":\"response.completed\"}\n\n"

    func testStreamCommitsOnlyOnCompleteEvent() throws {
        let first = ": hello\r\n\r\nevent: update\r\ndata: {\"type\":\"response.output_text.delta\",\r\ndata: \"delta\":\"Привет\"}\r\n\r\n"
        let partial = first + "data: {\"type\":\"response.in_progress\"}\n\n" + delta(" 🌊")
        XCTAssertNil(try read(partial))
        XCTAssertNil(try read(partial + done.dropLast()))
        XCTAssertEqual(try read(partial + done), "Привет 🌊")
        XCTAssertThrowsError(try read(done))
        XCTAssertThrowsError(try read(delta(" ") + done))
    }

    func testStreamErrorsDoNotReleasePartialText() throws {
        let partial = delta("unfinished")
        for type in ["response.failed", "response.incomplete", "error"] {
            let fields = type == "error" ? "\"code\":\"example\"" : "\"response\":{\"error\":{\"code\":\"example\"}}"
            let event = "data: {\"type\":\"\(type)\",\(fields)}\n\n"
            XCTAssertThrowsError(try read(partial + event + done)) { error in
                guard case ChatFailure.http(200, "example") = error else { return XCTFail("Missing error code") }
            }
        }
        for invalid in ["{", "[]", "{}", "[DONE]", "{\"type\":\"response.output_text.delta\",\"delta\":1}"] {
            XCTAssertThrowsError(try read(partial + "data: " + invalid + "\n\n" + done))
        }
        var malformed = ChatStream()
        let bytes = Array("data: {\"type\":\"response.output_text.delta\",\"delta\":\"".utf8)
            + [0xFF] + Array("\"}\n".utf8)
        for byte in bytes { _ = try malformed.consume(byte) }
        XCTAssertThrowsError(try malformed.consume(10))
    }

    func testStreamLimits() throws {
        let limit = String(repeating: "🌊", count: 32_768)
        XCTAssertEqual(try read(delta(limit) + done)?.utf16.count, 65_536)
        XCTAssertThrowsError(try read(delta(limit) + delta("x") + done))
        XCTAssertThrowsError(try read(String(repeating: "a", count: 4_000_001)))
    }
}
#endif
