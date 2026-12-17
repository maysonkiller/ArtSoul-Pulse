import Foundation
import XCTest
@testable import Pulse

final class LanguageTests: XCTestCase {
    func testSupportedSpeechTagsAndSafeFallback() {
        for (request, expected) in [
            ("en-US", "en-US"), ("en_GB", "en-GB"), ("EN-au", "en-AU"),
            ("en-CA", "en-CA"), ("en", "en-US"), ("en-DE", "en-US")
        ] {
            XCTAssertEqual(PulseLanguage.speechTag(request, fallback: .russian), expected)
        }
        for request in ["ru", "ru-RU", "ru_RU", "ru-KZ"] {
            XCTAssertEqual(PulseLanguage.speechTag(request, fallback: .english), "ru-RU")
        }
        for request in [nil, "", "auto", "fr-FR", "en/x", "ru#en", "ru-RU;run"] {
            XCTAssertEqual(PulseLanguage.speechTag(request, fallback: .english), "en-US")
            XCTAssertEqual(PulseLanguage.speechTag(request, fallback: .russian), "ru-RU")
        }
        XCTAssertTrue(PulseLanguage.context(for: "en-US").contains("Iskra"))
        XCTAssertTrue(PulseLanguage.context(for: "ru-RU").contains("Искра"))
    }

    func testDeviceSpeechUsesFirstLanguageOrDeclines() {
        let polish = Locale(identifier: "pl_PL")
        let french = Locale(identifier: "fr-FR")
        let canadian = Locale(identifier: "fr_CA")
        let supported: Set<Locale> = [polish, french, canadian, Locale(identifier: "en_US")]
        XCTAssertEqual(PulseLanguage.deviceSpeechLocale(first: "pl-PL", supported: supported), polish)
        XCTAssertEqual(PulseLanguage.deviceSpeechLocale(first: "pl-US", supported: supported), polish)
        XCTAssertEqual(PulseLanguage.deviceSpeechLocale(first: "fr-CA", supported: supported), canadian)
        XCTAssertEqual(PulseLanguage.deviceSpeechLocale(first: "fr", supported: supported), french)
        XCTAssertNil(PulseLanguage.deviceSpeechLocale(first: "uk-UA", supported: supported))
        XCTAssertNil(PulseLanguage.deviceSpeechLocale(first: nil, supported: supported))
        XCTAssertNil(PulseLanguage.deviceSpeechLocale(first: "", supported: supported))
        XCTAssertNil(PulseLanguage.deviceSpeechLocale(first: "pl-PL", supported: []))
        XCTAssertNil(PulseLanguage.deviceSpeechLocale(first: "zh-Hant-TW",
                                                      supported: [Locale(identifier: "zh-Hans-CN")]))
        XCTAssertTrue(PulseLanguage.context(for: "pl-PL").isEmpty)
        // Explicit web locale strings still cannot choose an arbitrary language.
        XCTAssertEqual(PulseLanguage.speechTag("pl-PL", fallback: .russian), "ru-RU")
    }

    func testVoiceTurnKeepsIdentifierTypeAndRejectsLateStop() throws {
        let first = try XCTUnwrap(VoiceTurn(body: ["id": "turn-1", "locale": "device"]))
        let second = try XCTUnwrap(VoiceTurn(body: ["id": 2, "locale": "en-GB"] as [String: Any]))
        XCTAssertEqual(first.locale, "device")
        let detail = try XCTUnwrap(first.detail("Cześć") as? [String: Any])
        XCTAssertEqual(detail["id"] as? String, "turn-1")
        XCTAssertEqual(detail["text"] as? String, "Cześć")
        XCTAssertFalse(second.acceptsStop(["id": "turn-1"]))
        XCTAssertFalse(second.acceptsStop(["id": "2"]))
        XCTAssertTrue(second.acceptsStop(["id": 2]))
        XCTAssertTrue(second.acceptsStop(NSNull()))
        let empty = try XCTUnwrap(second.detail("") as? [String: Any])
        XCTAssertEqual((empty["id"] as? NSNumber)?.int64Value, 2)
        XCTAssertEqual(empty["text"] as? String, "")
    }

    func testLegacyAndMalformedVoiceRequests() throws {
        for body: Any in ["en-US", "ru-RU", "device", NSNull()] as [Any] {
            let turn = try XCTUnwrap(VoiceTurn(body: body))
            XCTAssertEqual(turn.detail("Hello") as? String, "Hello")
            XCTAssertNil(turn.id)
            XCTAssertTrue(turn.acceptsStop(NSNull()))
        }
        for badID: Any in ["", String(repeating: "a", count: 129), true, -1, 0.1, NSNull()] as [Any] {
            XCTAssertNil(VoiceTurn(body: ["id": badID, "locale": "device"] as [String: Any]))
        }
        XCTAssertNil(VoiceTurn(body: ["locale": "device"]))
        XCTAssertNil(VoiceTurn(body: ["id": "abc"]))
    }

    func testShortcutInputsAreUntrustedReviewTextOnly() {
        XCTAssertNil(Suggestion.command("  "))
        XCTAssertNil(Suggestion.command("example\u{202e}txt"))
        XCTAssertNil(Suggestion.command(String(repeating: "я", count: 2049)))
        XCTAssertEqual(Suggestion.command("  Open YouTube  "), .review("Open YouTube"))
        XCTAssertEqual(Suggestion.command("Давай поговорим"), .review("Давай поговорим"))
        XCTAssertEqual(Suggestion.command("pulse-talk"), .review("pulse-talk"))
    }

    func testLocalizedResourcesAreBundled() throws {
        for tag in ["en", "ru"] {
            let folder = try XCTUnwrap(Bundle.main.url(forResource: tag, withExtension: "lproj"))
            let bundle = try XCTUnwrap(Bundle(url: folder))
            let unlock = bundle.localizedString(forKey: "Unlock", value: nil, table: "Localizable")
            XCTAssertEqual(unlock, tag == "ru" ? "Разблокировать" : "Unlock")
            for table in ["Localizable", "InfoPlist", "AppShortcuts"] {
                XCTAssertNotNil(bundle.url(forResource: table, withExtension: "strings"))
            }
        }
    }
}
