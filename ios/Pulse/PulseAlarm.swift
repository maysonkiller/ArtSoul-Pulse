import CoreFoundation
import Foundation
#if canImport(AlarmKit)
import AlarmKit
import SwiftUI
#endif

/// A read-only local lookup. Never expose an AlarmKit ID or user content.
struct PulseAlarmCheck {
    let id: String

    init?(body: Any) {
        guard let fields = body as? [String: Any], fields.count == 1,
              let id = fields["id"] as? String, id.utf8.count == 36,
              let uuid = UUID(uuidString: id), uuid.uuidString.lowercased() == id.lowercased()
        else { return nil }
        self.id = id
    }

    static func detail(id: String, records: [PulseAlarmRecord]?, now: Date = Date()) -> [String: Any] {
        guard let records else { return ["id": id, "status": "unavailable"] }
        let times = records.filter { $0.date > now }.sorted { $0.date < $1.date }.map(\.milliseconds)
        return ["id": id, "status": "ok", "alarms": times]
    }
}

/// The web page proposes one absolute instant. Only the native alert can approve it.
/// The request ID correlates answers and is never used as an AlarmKit identifier.
struct PulseAlarmRequest: Equatable {
    let id: String
    let at: Int64
    let ticket: String?
    let zone: TimeZone
    // Native approval must precede the page's 90-second response deadline.
    let expires: ContinuousClock.Instant = .now + .seconds(85)
    var date: Date { Date(timeIntervalSince1970: Double(at) / 1000) }

    init?(body: Any, zone: TimeZone = .current) {
        guard let fields = body as? [String: Any] else { return nil }
        if fields.count == 3, let ticket = fields["ticket"] as? String, AlarmTicket.canonical(ticket) {
            self.ticket = ticket
        } else if fields.count == 2 {
            self.ticket = nil
        } else { return nil }
        guard let id = fields["id"] as? String, id.utf8.count == 36,
              let uuid = UUID(uuidString: id), uuid.uuidString.lowercased() == id.lowercased(),
              let number = fields["at"] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID()
        else { return nil }
        let value = number.doubleValue
        guard value.isFinite, value > 0, value <= 253_402_300_799_000,
              value.truncatingRemainder(dividingBy: 60_000) == 0 else { return nil }
        self.id = id
        self.at = Int64(value)
        self.zone = zone
    }

    func current(now: Date = Date(), in zone: TimeZone = .current,
                 instant: ContinuousClock.Instant = .now) -> Bool {
        date > now && self.zone == zone && instant < expires
    }

    enum Result: String {
        case scheduled, denied, cancelled, failed, stale
    }

    func detail(_ result: Result) -> [String: Any] {
        ["id": id, "at": NSNumber(value: at), "status": result.rawValue]
    }

    static func label(_ date: Date, zone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: PulseLanguage.current.rawValue)
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = zone
        formatter.dateFormat = "EEEE, d MMMM yyyy\nHH:mm  ·  ZZZZ"
        return formatter.string(from: date)
    }
}

/// Only future, scheduled, fixed alarms owned by this application appear here.
struct PulseAlarmRecord: Equatable {
    let id: UUID
    let date: Date
    var milliseconds: NSNumber { NSNumber(value: Int64((date.timeIntervalSince1970 * 1000).rounded())) }
}

@MainActor
protocol PulseAlarmStore {
    func authorize() async throws -> Bool
    func pending() throws -> [PulseAlarmRecord]
    func create(_ date: Date) async throws -> PulseAlarmRecord?
    func remove(_ id: UUID) throws
}

extension PulseAlarmStore {
    /// A retry after a WebKit interruption must never create a second alarm for
    /// the same instant. Re-read the daemon after scheduling before reporting success.
    func scheduleOnce(_ request: PulseAlarmRequest,
                      valid: () -> Bool) async throws -> PulseAlarmRequest.Result {
        guard valid() else { return .stale }
        let alarms = try pending()
        guard valid() else { return .stale }
        if alarms.contains(where: { $0.date == request.date }) { return .scheduled }
        guard let saved = try await create(request.date), saved.date == request.date,
              try pending().contains(saved) else { return .failed }
        return .scheduled
    }

    func cancelIfPending(_ selection: PulseAlarmRecord) throws -> Bool {
        guard try pending().contains(selection) else { return false }
        try remove(selection.id)
        return try !pending().contains(where: { $0.id == selection.id })
    }
}

@MainActor
func pulseAlarmStore() -> (any PulseAlarmStore)? {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) { return SystemPulseAlarms() }
    #endif
    return nil
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
private struct WakeMetadata: AlarmMetadata {}

@available(iOS 26.0, *)
@MainActor
private struct SystemPulseAlarms: PulseAlarmStore {
    private let manager = AlarmManager.shared
    // A previous page may have closed while its system request is still in flight.
    private static var writing: Set<Date> = []

    func authorize() async throws -> Bool {
        if manager.authorizationState == .notDetermined {
            return try await manager.requestAuthorization() == .authorized
        }
        return manager.authorizationState == .authorized
    }

    private func record(_ alarm: Alarm) -> PulseAlarmRecord? {
        guard case .scheduled = alarm.state, case let .fixed(date)? = alarm.schedule,
              date > Date() else { return nil }
        return PulseAlarmRecord(id: alarm.id, date: date)
    }

    func pending() throws -> [PulseAlarmRecord] {
        guard manager.authorizationState == .authorized else { throw CocoaError(.fileReadNoPermission) }
        return try manager.alarms.compactMap(record).sorted { $0.date < $1.date }
    }

    func create(_ date: Date) async throws -> PulseAlarmRecord? {
        guard Self.writing.insert(date).inserted else { return nil }
        defer { Self.writing.remove(date) }
        let title = LocalizedStringResource("Pulse alarm")
        // The original initializer is required on iOS 26.0. On 26.1+ the OS
        // provides the stop button and ignores the legacy button appearance.
        let stop = AlarmButton(text: LocalizedStringResource("Stop"), textColor: .white,
                               systemImageName: "stop.circle.fill")
        let alert = AlarmPresentation.Alert(title: title, stopButton: stop,
                                            secondaryButton: nil, secondaryButtonBehavior: nil)
        let attributes = AlarmAttributes(presentation: AlarmPresentation(alert: alert),
                                         metadata: WakeMetadata(), tintColor: .mint)
        // The visual sleep countdown lives in Pulse. No AlarmKit countdown
        // presentation, widget or automatic rescheduling is used.
        let configuration = AlarmManager.AlarmConfiguration<WakeMetadata>.alarm(
            schedule: .fixed(date), attributes: attributes
        )
        let nativeID = UUID()
        let alarm = try await manager.schedule(id: nativeID, configuration: configuration)
        guard alarm.id == nativeID else { return nil }
        return record(alarm)
    }

    func remove(_ id: UUID) throws {
        try manager.cancel(id: id)
    }
}
#endif
