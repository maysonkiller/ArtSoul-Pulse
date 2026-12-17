import Foundation
import XCTest
@testable import Pulse

final class PulseAlarmTests: XCTestCase {
    private let token = "5c3c82ed-0852-4e51-95a8-88e8823a69ac"

    private func request(for value: String = "2026-12-18T05:00:00+02:00") throws -> PulseAlarmRequest {
        let instant = try XCTUnwrap(ISO8601DateFormatter().date(from: value))
        let zone = try XCTUnwrap(TimeZone(secondsFromGMT: 7200))
        return try XCTUnwrap(PulseAlarmRequest(body: [
            "id": token, "at": instant.timeIntervalSince1970 * 1000
        ] as [String: Any], zone: zone))
    }

    func testExactLocalDayAndTimeRoundTrip() throws {
        let proposal = try request()
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-12-17T22:40:00+02:00"))
        XCTAssertEqual(proposal.date.timeIntervalSince(now), 6 * 3600 + 20 * 60)
        XCTAssertTrue(proposal.current(now: now, in: proposal.zone))
        XCTAssertFalse(proposal.current(now: now, in: proposal.zone, instant: proposal.expires))
        XCTAssertFalse(proposal.current(now: proposal.date, in: proposal.zone))
        XCTAssertFalse(proposal.current(now: now, in: try XCTUnwrap(TimeZone(secondsFromGMT: 0))))
        let label = PulseAlarmRequest.label(proposal.date, zone: proposal.zone)
        for part in ["18", "2026", "05:00"] { XCTAssertTrue(label.contains(part), label) }
        let answer = proposal.detail(.scheduled)
        XCTAssertEqual(answer["id"] as? String, token)
        XCTAssertEqual((answer["at"] as? NSNumber)?.int64Value, proposal.at)
        XCTAssertEqual(answer["status"] as? String, "scheduled")
    }

    func testImpossibleOrAmbiguousRequests() {
        for value: Any in [NSNull(), true, false, "1800000000000", -60_000, 0,
                           1, 1800000000000.5, Double.infinity, Double.nan] as [Any] {
            XCTAssertNil(PulseAlarmRequest(body: ["id": token, "at": value]))
        }
        let at = 1_800_000_000_000
        XCTAssertNil(PulseAlarmRequest(body: ["at": at]))
        XCTAssertNil(PulseAlarmRequest(body: ["id": "abc", "at": at] as [String: Any]))
        XCTAssertNil(PulseAlarmRequest(body: ["id": token, "at": at, "auto": true] as [String: Any]))
        XCTAssertNil(PulseAlarmRequest(body: ["id": token, "at": at + 1000] as [String: Any]))
    }

    @MainActor
    func testScheduleRecheckRetryAndRemoval() async throws {
        let store = FakePulseAlarmStore()
        let proposal = try request()
        let stale = try await store.scheduleOnce(proposal) { false }
        XCTAssertEqual(stale, .stale)
        XCTAssertTrue(store.entries.isEmpty)
        let first = try await store.scheduleOnce(proposal) { true }
        XCTAssertEqual(first, .scheduled)
        let retry = try await store.scheduleOnce(proposal) { true }
        XCTAssertEqual(retry, .scheduled)
        XCTAssertEqual(store.writes, 1)
        let otherDate = try request(for: "2026-12-19T05:00:00+02:00")
        let next = try await store.scheduleOnce(otherDate) { true }
        XCTAssertEqual(next, .scheduled)
        XCTAssertEqual(store.entries.count, 2)
        let selection = try XCTUnwrap(store.entries.first)
        XCTAssertTrue(try store.cancelIfPending(selection))
        XCTAssertFalse(try store.cancelIfPending(selection))
        XCTAssertEqual(store.entries.map(\.date), [otherDate.date])
    }

    @MainActor
    func testNeverClaimSuccessWithoutMatchingSystemRecord() async throws {
        let store = FakePulseAlarmStore()
        let proposal = try request()
        store.persist = false
        let absent = try await store.scheduleOnce(proposal) { true }
        XCTAssertEqual(absent, .failed)
        store.persist = true
        store.shift = 24 * 3600
        let shifted = try await store.scheduleOnce(proposal) { true }
        XCTAssertEqual(shifted, .failed)
        let record = try XCTUnwrap(store.entries.first)
        store.ignoreDeletes = true
        XCTAssertFalse(try store.cancelIfPending(record))
    }

    @MainActor
    func testCapabilityAndPurposeString() {
        let purpose = Bundle.main.object(forInfoDictionaryKey: "NSAlarmKitUsageDescription") as? String
        XCTAssertFalse(purpose?.isEmpty ?? true)
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            XCTAssertNotNil(pulseAlarmStore())
            return
        }
        #endif
        XCTAssertNil(pulseAlarmStore())
    }
}

@MainActor
private final class FakePulseAlarmStore: PulseAlarmStore {
    var entries: [PulseAlarmRecord] = []
    var persist = true
    var ignoreDeletes = false
    var shift: TimeInterval = 0
    var writes = 0

    func authorize() async throws -> Bool { true }
    func pending() throws -> [PulseAlarmRecord] { entries }

    func create(_ date: Date) async throws -> PulseAlarmRecord? {
        let created = PulseAlarmRecord(id: UUID(), date: date.addingTimeInterval(shift))
        writes += 1
        if persist { entries.append(created) }
        return created
    }

    func remove(_ id: UUID) throws {
        if !ignoreDeletes { entries.removeAll { $0.id == id } }
    }
}
