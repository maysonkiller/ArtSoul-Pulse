import Foundation

enum PulseLanguage: String {
    case english = "en"
    case russian = "ru"

    /// The per-app iOS language takes precedence over the device language.
    static var current: Self {
        let tag = Bundle.main.preferredLocalizations.first ?? Locale.preferredLanguages.first ?? "en"
        return tag.lowercased().hasPrefix("ru") ? .russian : .english
    }

    /// The web setting affects the next speech request only. An absent value
    /// (including older JS clients), auto, or invalid input uses the iOS app language.
    static func speechTag(_ requested: String?, fallback: Self = .current) -> String {
        let tag = requested?.lowercased().replacingOccurrences(of: "_", with: "-") ?? ""
        let automatic = fallback == .russian ? "ru-RU" : "en-US"
        guard tag.utf8.count <= 35,
              tag.range(of: "^[a-z]{2}(-[a-z0-9]{2,8})*$", options: .regularExpression) != nil
        else { return automatic }
        guard tag == "en" || tag.hasPrefix("en-") else {
            return tag == "ru" || tag.hasPrefix("ru-") ? "ru-RU" : automatic
        }
        let regions = ["gb", "au", "ca", "ie", "in", "nz", "za"]
        let subtags = tag.split(separator: "-").dropFirst()
        if let region = subtags.first(where: { regions.contains(String($0)) }) {
            return "en-" + region.uppercased()
        }
        return "en-US"
    }

    /// The caller supplies only the first language iOS reports. A regional
    /// variation may be usable, but never switch languages or writing systems.
    static func deviceSpeechLocale(first: String?, supported: Set<Locale>) -> Locale? {
        guard let first, !first.isEmpty else { return nil }
        let preferred = Locale(identifier: first).language
        guard let code = preferred.languageCode?.identifier, code != "und" else { return nil }
        let full = preferred.maximalIdentifier
        let languageAndScript = full.split(whereSeparator: { $0 == "-" || $0 == "_" }).prefix(2)
        let candidates = supported.filter { locale in
            let parts = locale.language.maximalIdentifier.split(whereSeparator: { $0 == "-" || $0 == "_" })
            return parts.prefix(2).elementsEqual(languageAndScript)
        }.sorted { $0.identifier < $1.identifier }
        if let match = candidates.first(where: { $0.language.maximalIdentifier == full }) {
            return match
        }
        let standard = Locale(identifier: code).language.maximalIdentifier
        return candidates.first(where: { $0.language.maximalIdentifier == standard }) ?? candidates.first
    }

    static func context(for tag: String) -> [String] {
        switch Locale(identifier: tag).language.languageCode?.identifier {
        case "ru": return ["Искра", "Пульс", "ArtSoul Pulse"]
        case "en": return ["Iskra", "Pulse", "ArtSoul Pulse"]
        default: return []
        }
    }
}
