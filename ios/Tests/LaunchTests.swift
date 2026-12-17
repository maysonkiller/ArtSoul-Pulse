import Foundation
import XCTest
@testable import Pulse

/// Exercise only validation. No applications are opened by these tests.
final class LaunchTests: XCTestCase {
    func testOnlyFixedEmptyLaunches() throws {
        let expected = [
            "telegram": "tg://", "sms": "sms:", "youtube": "vnd.youtube://www.youtube.com/",
            "music": "vnd.youtube.music://music.youtube.com/", "apple": "music://music.apple.com/"
        ]
        XCTAssertEqual(Set(PulseLaunch.allCases.map(\.rawValue)), Set(expected.keys))
        for (kind, url) in expected {
            let target = try XCTUnwrap(PulseLaunch(body: ["kind": kind]))
            XCTAssertEqual(target, PulseLaunch(body: ["kind": kind, "value": ""]))
            XCTAssertEqual(target.url.absoluteString, url)
            XCTAssertNil(target.url.query)
            XCTAssertNil(Handoff(target.url))
            for key in ["url", "recipient", "text", "username", "body", "auto"] {
                XCTAssertNil(PulseLaunch(body: ["kind": kind, key: ""]))
            }
            for value in [" ", "@example", "example", "tel:", "?body=test", "https://example.org"] {
                XCTAssertNil(PulseLaunch(body: ["kind": kind, "value": value]))
            }
        }
    }

    func testMalformedRequestsAndSensitiveActionsAreRejected() {
        for kind in ["", "call", "tel", "camera", "email", "contact", "Telegram", "sms:", "tg://", "web"] {
            XCTAssertNil(PulseLaunch(body: ["kind": kind]))
        }
        for body: Any in [NSNull(), true, "sms", ["telegram"], ["kind": 1],
                          ["kind": "sms", "value": NSNull()] as [String: Any]] as [Any] {
            XCTAssertNil(PulseLaunch(body: body))
        }
    }

    func testAppAndWebsiteAreSeparateChoices() throws {
        XCTAssertNil(PulseLaunch.sms.website)
        let sites: [PulseLaunch: String] = [
            .telegram: "https://web.telegram.org/", .youtube: "https://www.youtube.com/",
            .music: "https://music.youtube.com/", .apple: "https://music.apple.com/"
        ]
        for (target, url) in sites {
            XCTAssertEqual(target.website?.absoluteString, url)
            let link = try XCTUnwrap(target.website.flatMap(Handoff.init))
            XCTAssertEqual(link.websiteButton, target)
            XCTAssertFalse(link.playerSearch)
        }
        for text in ["https://www.youtube.com.example.org/", "https://www.youtube.com/other",
                     "https://t.me/Example_News", "https://web.telegram.org/other", "https://www.google.com/search?q=weather%20test"] {
            let link = try XCTUnwrap(URL(string: text).flatMap(Handoff.init))
            XCTAssertNil(link.websiteButton)
            XCTAssertFalse(link.playerSearch)
        }
    }

    func testSearchUsesOnlyValidatedAssociatedDomains() throws {
        for text in ["https://www.youtube.com/results?search_query=test",
                     "https://music.youtube.com/search?q=test", "https://music.apple.com/search?term=test"] {
            let link = try XCTUnwrap(URL(string: text).flatMap(Handoff.init))
            XCTAssertNil(link.websiteButton)
            XCTAssertTrue(link.playerSearch)
        }
        for text in ["https://www.youtube.com.evil.example/results?search_query=test",
                     "vnd.youtube.music://music.youtube.com/search?q=test",
                     "https://music.apple.com/search?term=test&other=x"] {
            XCTAssertNil(URL(string: text).flatMap(Handoff.init))
        }
    }

    func testDictationProgressCarriesOnlyPhaseAndTurn() throws {
        let turn = try XCTUnwrap(VoiceTurn(body: ["id": "test", "locale": "en-US"]))
        let legacy = try XCTUnwrap(VoiceTurn(body: "en-US"))
        for phase in VoiceTurn.Phase.allCases {
            let result = try XCTUnwrap(turn.progress(phase))
            XCTAssertEqual(Set(result.keys), ["id", "phase"])
            XCTAssertEqual(result["id"] as? String, "test")
            XCTAssertEqual(result["phase"] as? String, phase.rawValue)
            XCTAssertNil(legacy.progress(phase))
        }
    }
}
