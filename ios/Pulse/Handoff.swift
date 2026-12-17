import Foundation

/// Only outbound destinations. Validation never opens a link or approves an action.
struct Handoff {
    let title: String
    let recipient: String
    let url: URL

    init?(_ candidate: URL) {
        let raw = candidate.absoluteString
        guard raw.utf8.count <= 8192, let scheme = candidate.scheme else { return nil }
        switch scheme {
        case "tel", "sms":
            let number = String(raw.dropFirst(4))
            guard Self.matches(number, #"^\+?[0-9]{7,15}$"#) else { return nil }
            title = scheme == "tel" ? String(localized: "Open this number in Phone?") : String(localized: "Open Messages?")
            recipient = number
            url = candidate
        case "mailto":
            guard let address = String(raw.dropFirst(7)).removingPercentEncoding, address.count <= 254,
                  let at = address.firstIndex(of: "@") else { return nil }
            let local = String(address[..<at])
            let domain = String(address[address.index(after: at)...])
            guard Self.matches(local, #"^[A-Za-z0-9_+.-]{1,64}$"#),
                  !local.hasPrefix("."), !local.hasSuffix("."), !local.contains(".."),
                  Self.domainAllowed(domain), let mail = URL(string: "mailto:" + address) else { return nil }
            title = String(localized: "Open an email draft?")
            recipient = address
            url = mail
        case "https":
            guard raw.hasPrefix("https://"), candidate.user == nil, candidate.password == nil,
                  candidate.port == nil, let host = candidate.host?.lowercased(), Self.domainAllowed(host),
                  raw.dropFirst(8).prefix(while: { !"/?#".contains($0) }).lowercased() == host,
                  Self.pathAllowed(candidate, host: host)
            else { return nil }
            title = String(localized: "Open this app or website?")
            recipient = host
            url = candidate
        default:
            return nil
        }
    }

    /// Keep the approved destinations, paths and parameters in sync with www/core.js.
    private static func pathAllowed(_ candidate: URL, host: String) -> Bool {
        guard let parts = URLComponents(url: candidate, resolvingAgainstBaseURL: false),
              parts.fragment == nil else { return false }
        let path = parts.percentEncodedPath
        if host == "t.me" {
            guard parts.percentEncodedQuery == nil, path.hasPrefix("/") else { return false }
            let name = String(path.dropFirst()).lowercased()
            let reserved = [
                "share", "login", "confirmphone", "joinchat", "addstickers", "addemoji", "addtheme",
                "addlist", "proxy", "socks", "setlanguage", "settings", "invoice", "wallet", "boost",
                "giftcode", "contact", "auth", "resolve", "iv", "privatepost", "passport", "msg_url",
                "webapp", "business", "premium", "stars"
            ]
            return matches(name, "^[a-z][a-z0-9_]{3,30}[a-z0-9]$") && !reserved.contains(name)
        }
        if parts.percentEncodedQuery == nil {
            return candidate.absoluteString.utf8.count <= 512
                && path.range(of: "%(2f|5c|25|3f|23)", options: [.regularExpression, .caseInsensitive]) == nil
                && parts.path.rangeOfCharacter(from: .controlCharacters) == nil
                && parts.path.split(separator: "/").allSatisfy { $0 != ".." && $0 != "." }
        }
        guard let items = parts.queryItems else { return false }
        if host == "translate.google.com" {
            guard path == "/", items.map({ $0.name }) == ["sl", "tl", "text", "op"],
                  items[0].value == "auto", items[1].value == "en", items[3].value == "translate",
                  let text = items[2].value else { return false }
            return searchAllowed(text)
        }
        guard items.count == 1, let item = items.first,
              let value = item.value, !value.isEmpty else { return false }
        switch (host, path, item.name) {
        case ("x.com", "/intent/post", "text"):
            return value.unicodeScalars.count <= 280
        case ("www.google.com", "/search", "q"):
            return ["погода ", "weather "].contains { prefix in
                value.hasPrefix(prefix) && searchAllowed(String(value.dropFirst(prefix.count)))
            }
        case ("maps.apple.com", "/", "q"),
             ("maps.apple.com", "/", "daddr"),
             ("podcasts.apple.com", "/search", "term"),
             ("ru.wikipedia.org", "/w/index.php", "search"),
             ("en.wikipedia.org", "/w/index.php", "search"),
             ("music.apple.com", "/search", "term"),
             ("music.youtube.com", "/search", "q"),
             ("www.youtube.com", "/results", "search_query"):
            return searchAllowed(value)
        default:
            return false
        }
    }

    private static func searchAllowed(_ value: String) -> Bool {
        !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && value.unicodeScalars.count <= 200
            && value.rangeOfCharacter(from: .controlCharacters) == nil
    }

    private static func domainAllowed(_ domain: String) -> Bool {
        let labels = domain.lowercased().components(separatedBy: ".")
        guard domain.count <= 253, labels.count > 1, let tld = labels.last,
              matches(tld, "^[a-z]{2,63}$"),
              !["localhost","local","home","internal","lan","onion","test","invalid"].contains(tld)
        else { return false }
        return labels.allSatisfy {
            !$0.hasPrefix("xn--") && matches($0, "^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
        }
    }

    private static func matches(_ text: String, _ pattern: String) -> Bool {
        guard let range = text.range(of: pattern, options: .regularExpression) else { return false }
        return range == (text.startIndex..<text.endIndex)
    }
}
