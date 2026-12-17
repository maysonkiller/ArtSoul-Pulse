import Foundation

/// A deep link can show a preview. It has no execution, model or microphone fields.
/// A custom URL scheme is public and does not authenticate the sending app.
enum LaunchDraft: Equatable {
    case alarm(time: String, day: String)
    case talk

    init?(url: URL) {
        let raw = url.absoluteString
        guard url.baseURL == nil, raw.utf8.count <= 96 else { return nil }
        if raw == "artsoulpulse://talk" { self = .talk; return }
        let prefix = "artsoulpulse://alarm?"
        guard raw.hasPrefix(prefix) else { return nil }
        let fields = raw.dropFirst(prefix.count).split(separator: "&", omittingEmptySubsequences: false)
        guard fields.count == 2,
              let hour = fields.first(where: { $0.hasPrefix("time=") }),
              let day = fields.first(where: { $0.hasPrefix("day=") })?.dropFirst(4),
              ["today", "tomorrow", "next"].contains(String(day)) else { return nil }
        // Exactly ASCII HH:mm with a literal colon or its single URL encoding.
        let clock = hour.dropFirst(5)
            .replacingOccurrences(of: "%3A", with: ":")
            .replacingOccurrences(of: "%3a", with: ":")
        guard clock.utf8.count == 5,
              clock.range(of: #"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"#, options: .regularExpression) != nil
        else { return nil }
        self = .alarm(time: clock, day: String(day))
    }

    /// Siri resolves the local date. Do not silently roll a past or distant
    /// request to a different day. Pulse reconfirms the displayed local time.
    init?(wake: Date, now: Date = Date(), zone: TimeZone = .current) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        guard let minute = calendar.dateInterval(of: .minute, for: wake)?.start,
              minute > now, let tomorrow = calendar.date(byAdding: .day, value: 1, to: now)
        else { return nil }
        let day: String
        if calendar.isDate(now, inSameDayAs: minute) { day = "today" }
        else if calendar.isDate(tomorrow, inSameDayAs: minute) { day = "tomorrow" }
        else { return nil }
        let time = String(format: "%02d:%02d", calendar.component(.hour, from: minute),
                          calendar.component(.minute, from: minute))
        self = .alarm(time: time, day: day)
    }

    func detail(received: Date, now: Date = Date()) -> [String: Any]? {
        let age = now.timeIntervalSince(received)
        guard age >= 0, age < 90, Calendar.current.isDate(now, inSameDayAs: received) else { return nil }
        var result: [String: Any] = ["received": Int64(received.timeIntervalSince1970 * 1000)]
        switch self {
        case .talk: result["talk"] = true
        case let .alarm(time, day):
            result["time"] = time
            result["day"] = day
        }
        return result
    }

    // WebKit can finish loading while the user is still entering a local PIN.
    // Keep only the newest draft in memory, for at most 90 seconds from receipt.
    static let script = """
    (() => {
        let pending;
        const clear = () => { pending = undefined };
        const valid = value => {
            const now = Date.now(), age = now - value.received;
            return age >= 0 && age < 90000 &&
                new Date(now).toDateString() === new Date(value.received).toDateString();
        };
        Object.defineProperty(window, 'PulseHandoff', {value: Object.freeze({
            take() {
                const value = pending;
                clear();
                if (!value || !valid(value)) return '';
                return JSON.stringify(value.talk === true
                    ? {talk:true} : {time:value.time, day:value.day});
            }
        })});
        window.addEventListener('pulse-preview', event => {
            const value = event.detail;
            if (!value || !valid(value)) return;
            pending = value;
            setTimeout(() => { if (pending === value) clear() }, 90000);
            window.dispatchEvent(new Event('pulse-handoff'));
        });
        window.addEventListener('gala-lock', clear);
        window.addEventListener('pagehide', clear);
    })();
    """
}
