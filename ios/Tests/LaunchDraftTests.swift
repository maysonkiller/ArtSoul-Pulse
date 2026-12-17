import Foundation
import XCTest
@testable import Pulse

final class LaunchDraftTests: XCTestCase {
    func testOnlyPreviewRoutes() throws {
        for (link, result) in [
            ("artsoulpulse://talk", LaunchDraft.talk),
            ("artsoulpulse://alarm?time=05%3A00&day=tomorrow", .alarm(time: "05:00", day: "tomorrow")),
            ("artsoulpulse://alarm?day=today&time=23%3a59", .alarm(time: "23:59", day: "today")),
            ("artsoulpulse://alarm?time=00:00&day=next", .alarm(time: "00:00", day: "next"))
        ] {
            let url = try XCTUnwrap(URL(string: link))
            XCTAssertEqual(LaunchDraft(url: url), result)
            #if canImport(UIKit)
            XCTAssertNil(Handoff(url))
            #endif
        }
    }

    func testRejectsNoncanonicalReferencesAndAdditionalInstructions() {
        let path = "artsoulpulse://alarm?time=05:00&day=tomorrow"
        let bad = [
            "https://alarm?time=05:00&day=tomorrow", "artsoulpulse://talk?", "artsoulpulse://talk#",
            "artsoulpulse://talk/", "artsoulpulse://talk?start=true", "artsoulpulse://talk@evil.invalid",
            "artsoulpulse://talk:1", "artsoulpulse://alarm", "artsoulpulse://alarm?time=05:00",
            path + "&auto=1", path + "#", path + "#launch", path + "&", path + "&day=tomorrow",
            path + "&time=06:00", path + "&%74ime=05:00", path + "%00", path + "%0a",
            path + "@other.site", path.replacingOccurrences(of: "alarm?", with: "alarm/?"),
            path.replacingOccurrences(of: "alarm?", with: "user@alarm?"),
            path.replacingOccurrences(of: "alarm?", with: "alarm:443?"),
            path.replacingOccurrences(of: "alarm?", with: "ALARM?"),
            path.replacingOccurrences(of: "alarm?", with: "other?"),
            path.replacingOccurrences(of: "tomorrow", with: "yesterday")
        ] + ["24:00", "05:60", "5:00", "05%253A00", "05:00:00", "０５:００", "-5:00", "05:00%00", "05:00&execute=1"]
            .map { "artsoulpulse://alarm?day=tomorrow&time=" + $0 }
        for item in bad {
            XCTAssertNil(URL(string: item).flatMap(LaunchDraft.init(url:)), item)
        }
    }

    func testSiriUsesLocalDateAndDeclinesRollover() throws {
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-12-17T22:40:00+02:00"))
        let zone = try XCTUnwrap(TimeZone(secondsFromGMT: 7200))
        func draft(_ seconds: TimeInterval) -> LaunchDraft? {
            LaunchDraft(wake: now.addingTimeInterval(seconds), now: now, zone: zone)
        }
        XCTAssertEqual(draft(60), .alarm(time:"22:41", day:"today"))
        XCTAssertEqual(draft(6 * 3600 + 20 * 60), .alarm(time:"05:00", day:"tomorrow"))
        for seconds: TimeInterval in [-60, 0, 59, 2 * 86400] { XCTAssertNil(draft(seconds)) }
    }

    func testRetainsOnlyTimeAndReviewDayUntilExpiry() throws {
        let today = Calendar.current.startOfDay(for: Date()).addingTimeInterval(3600)
        let request = LaunchDraft.alarm(time:"08:22", day:"today")
        let detail = try XCTUnwrap(request.detail(received: today, now: today.addingTimeInterval(85)))
        XCTAssertEqual(Set(detail.keys), ["time","day","received"])
        XCTAssertNil(request.detail(received: today, now: today.addingTimeInterval(90)))
        XCTAssertNil(request.detail(received: today, now: today.addingTimeInterval(-1)))
        let midnight = Calendar.current.startOfDay(for: today)
        XCTAssertNil(request.detail(received: midnight.addingTimeInterval(-1), now: midnight))
    }

    func testAlarmStatusExcludesPrivateFieldsAndPastDates() throws {
        let id = "017fd534-3540-7da0-8312-9bbcceb9e831"
        XCTAssertEqual(PulseAlarmCheck(body: ["id":id])?.id, id)
        XCTAssertNil(PulseAlarmCheck(body: ["id":id, "start":"true"]))
        XCTAssertNil(PulseAlarmCheck(body: ["id":"1234"]))
        let times = [90, 0, -60, 30].map { delta in
            PulseAlarmRecord(id: UUID(), date: Date(timeIntervalSince1970: TimeInterval(delta)))
        }
        let status = PulseAlarmCheck.detail(id:id, records: times, now: Date(timeIntervalSince1970:0))
        XCTAssertEqual(Set(status.keys), ["id","status","alarms"])
        XCTAssertEqual(status["alarms"] as? [NSNumber], [30_000, 90_000])
        XCTAssertNil(PulseAlarmCheck.detail(id:id, records:nil)["alarms"])
    }

    #if canImport(UIKit)
    func testInboundSchemeIsRegistered() throws {
        let types = try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String:Any]])
        XCTAssertEqual(types.first?["CFBundleURLSchemes"] as? [String], ["artsoulpulse"])
    }
    #endif
}
