import Foundation
import XCTest
@testable import Pulse

final class CapabilityTests: XCTestCase {
    func testOnlyEmptyObjectsAcceptedForStatusAndSettings() {
        let empty: [String: Any] = [:]
        XCTAssertEqual(CapabilityRequest(name: "pulseCapabilities", body: empty), .status)
        XCTAssertEqual(CapabilityRequest(name: "pulseSettings", body: empty), .settings)
        XCTAssertNil(CapabilityRequest(name: "pulseListen", body: empty))
        for request in CapabilityRequest.allCases {
            for body: Any in [NSNull(), "", true, [String](), ["url": "tel:123"], ["ask": true]] as [Any] {
                XCTAssertNil(CapabilityRequest(name: request.rawValue, body: body))
            }
        }
    }

    func testStatusContainsOnlyPermissionsAndFeatureFlags() {
        let snapshot = PulseCapabilities(
            voice: VoiceAccess(mic: .prompt, speech: .denied), alarm: .unavailable, call: false
        ).detail
        XCTAssertEqual(Set(snapshot.keys), ["platform", "mic", "speech", "alarm", "call", "contacts", "settings"])
        XCTAssertEqual(snapshot["platform"] as? String, "ios")
        XCTAssertEqual(snapshot["mic"] as? String, "prompt")
        XCTAssertEqual(snapshot["speech"] as? String, "denied")
        XCTAssertEqual(snapshot["alarm"] as? String, "unavailable")
        XCTAssertEqual(snapshot["call"] as? Bool, false)
        XCTAssertEqual(snapshot["contacts"] as? Bool, true)
        XCTAssertEqual(snapshot["settings"] as? Bool, true)
        XCTAssertTrue(JSONSerialization.isValidJSONObject(snapshot))
    }

    @MainActor
    func testReadingCurrentCapabilitiesLeavesPermissionsUnchanged() {
        let before = VoiceAccess.current
        let alarm = PulsePermission.alarm
        let snapshot = PulseCapabilities.current
        XCTAssertEqual(snapshot.voice.mic, before.mic)
        XCTAssertEqual(snapshot.voice.speech, before.speech)
        XCTAssertEqual(snapshot.alarm, alarm)
        XCTAssertEqual(PulsePermission.microphone, before.mic)
        XCTAssertEqual(PulsePermission.speech, before.speech)
        XCTAssertEqual(PulsePermission.alarm, alarm)
        if pulseAlarmStore() == nil { XCTAssertEqual(alarm, .unavailable) }
        XCTAssertNil(Bundle.main.object(forInfoDictionaryKey: "NSContactsUsageDescription"))
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "LSApplicationQueriesSchemes") as? [String], ["tel"])
    }

    func testAskOnlyForMissingVoiceAccess() {
        XCTAssertEqual(VoiceAccess(mic: .prompt, speech: .prompt).nextStep, .askSpeech)
        XCTAssertEqual(VoiceAccess(mic: .granted, speech: .prompt).nextStep, .askSpeech)
        XCTAssertEqual(VoiceAccess(mic: .prompt, speech: .granted).nextStep, .askMicrophone)
        XCTAssertEqual(VoiceAccess(mic: .granted, speech: .granted).nextStep, .record)
        let states: [PulsePermission] = [.granted, .prompt, .denied, .unknown, .unavailable]
        for other in states {
            XCTAssertEqual(VoiceAccess(mic: .denied, speech: other).nextStep, .blocked(.denied))
            XCTAssertEqual(VoiceAccess(mic: other, speech: .denied).nextStep, .blocked(.denied))
            for blocked in [PulsePermission.unknown, .unavailable] where other != .denied {
                XCTAssertEqual(VoiceAccess(mic: blocked, speech: other).nextStep, .blocked(.unavailable))
                XCTAssertEqual(VoiceAccess(mic: other, speech: blocked).nextStep, .blocked(.unavailable))
            }
        }
    }

    func testPermissionErrorsAreScopedToOneVoiceTurn() throws {
        let turn = try XCTUnwrap(VoiceTurn(body: ["id": "turn", "locale": "ru-RU"]))
        let legacy = try XCTUnwrap(VoiceTurn(body: "ru-RU"))
        for failure in [VoiceTurn.Failure.denied, .unavailable] {
            let detail = try XCTUnwrap(turn.detail("discard", error: failure) as? [String: Any])
            XCTAssertEqual(detail["id"] as? String, "turn")
            XCTAssertEqual(detail["text"] as? String, "")
            XCTAssertEqual(detail["error"] as? String, failure.rawValue)
            XCTAssertEqual(legacy.detail("", error: failure) as? String, "")
        }
        let silence = try XCTUnwrap(turn.detail("") as? [String: Any])
        XCTAssertNil(silence["error"])
    }
}
