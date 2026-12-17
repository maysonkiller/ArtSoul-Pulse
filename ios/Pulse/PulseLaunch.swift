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
        case .youtube: return URL(string: "vnd.youtube://www.youtube.com/")!
        case .music: return URL(string: "vnd.youtube.music://music.youtube.com/")!
        case .apple: return URL(string: "music://music.apple.com/")!
        }
    }

    // HTTPS is available only as an explicit user choice.
    var website: URL? {
        switch self {
        case .telegram: return URL(string: "https://web.telegram.org/")
        case .sms: return nil
        case .youtube: return URL(string: "https://www.youtube.com/")
        case .music: return URL(string: "https://music.youtube.com/")
        case .apple: return URL(string: "https://music.apple.com/")
        }
    }
}

extension Handoff {
    /// Only exact homepages qualify for the explicit website button.
    var websiteButton: PulseLaunch? {
        guard url.scheme == "https" else { return nil }
        return PulseLaunch.allCases.first { $0.website?.absoluteString == url.absoluteString }
    }

    /// Handoff has already checked the exact search path, key and length.
    /// Keep user-entered text on a verified universal link.
    var playerSearch: Bool {
        guard url.scheme == "https", url.query != nil, let host = url.host else { return false }
        return [PulseLaunch.youtube, .music, .apple].contains { $0.website?.host == host }
    }
}
