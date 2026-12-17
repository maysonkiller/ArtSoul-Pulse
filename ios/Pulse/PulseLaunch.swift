import Foundation

/// A local command can open an app's home screen. URLs, search terms,
/// usernames, recipients and message bodies are never accepted here.
enum PulseLaunch: String, CaseIterable {
    case telegram, sms, youtube, music, apple

    init?(body: Any) {
        guard let fields = body as? [String: String], let kind = fields["kind"],
              fields.count == 1 || (fields.count == 2 && fields["value"] == "") else { return nil }
        self.init(rawValue: kind)
    }

    var url: URL {
        switch self {
        case .telegram: return URL(string: "tg://")!
        case .sms: return URL(string: "sms:")!
        case .youtube: return URL(string: "https://www.youtube.com/")!
        case .music: return URL(string: "https://music.youtube.com/")!
        case .apple: return URL(string: "https://music.apple.com/")!
        }
    }

    var fallback: URL? {
        self == .telegram ? URL(string: "https://web.telegram.org/") : nil
    }
}

extension Handoff {
    /// Keep the native recipient / destination alert on every other link.
    var homeScreen: PulseLaunch? {
        guard url.scheme == "https" else { return nil }
        return PulseLaunch.allCases.first { $0.url.absoluteString == url.absoluteString }
    }
}
