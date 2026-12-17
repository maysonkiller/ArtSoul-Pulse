import CoreFoundation
import Foundation

/// IDs correlate JS promises only. They are never credentials or authorization.
struct VoiceTurn: Equatable {
    enum Failure: String { case denied, unavailable }
    enum Phase: String, CaseIterable { case starting, listening, hearing, processing }

    func progress(_ phase: Phase) -> [String: Any]? {
        guard let id else { return nil }
        return ["id": id.wireValue, "phase": phase.rawValue]
    }

    enum ID: Equatable {
        case string(String)
        case integer(Int64)

        init?(_ raw: Any?) {
            if let value = raw as? String {
                guard !value.isEmpty, value.utf8.count <= 128 else { return nil }
                self = .string(value)
            } else if let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() {
                let value = number.doubleValue
                guard value.isFinite, value >= 0, value <= 9_007_199_254_740_991,
                      value.rounded() == value else { return nil }
                self = .integer(Int64(value))
            } else {
                return nil
            }
        }

        var wireValue: Any {
            switch self {
            case .string(let value): return value
            case .integer(let value): return NSNumber(value: value)
            }
        }
    }

    let id: ID?
    let locale: String?

    init?(body: Any) {
        if let message = body as? [String: Any] {
            guard let id = ID(message["id"]), let locale = message["locale"] as? String,
                  locale.utf8.count <= 35 else { return nil }
            self.id = id
            self.locale = locale
        } else {
            guard body is NSNull || body is String else { return nil }
            self.id = nil
            self.locale = body as? String
        }
    }

    /// Retain the old string reply only for callers using the original API.
    func detail(_ text: String, error: Failure? = nil) -> Any {
        let phrase = error == nil ? text : ""
        guard let id else { return phrase }
        var fields: [String: Any] = ["id": id.wireValue, "text": phrase]
        if let error { fields["error"] = error.rawValue }
        return fields
    }

    func acceptsStop(_ body: Any) -> Bool {
        if body is NSNull { return true }
        guard let id else { return false }
        if let message = body as? [String: Any] { return ID(message["id"]) == id }
        return ID(body) == id
    }
}
