import AppIntents
import Foundation

/// One ephemeral, untrusted suggestion. Never use an intent as proof of approval.
@MainActor
final class Inbox {
    static let shared = Inbox()
    weak var host: Gate?
    private var draft: (text: String, expires: ContinuousClock.Instant)?

    func offer(_ text: String) {
        draft = (text, .now + .seconds(90))
        host?.deliverSuggestion()
    }

    func take() -> String? {
        defer { draft = nil }
        guard let draft, draft.expires > .now else { return nil }
        return draft.text
    }
}

struct ReviewIntent: AppIntent {
    static let title: LocalizedStringResource = "Подготовить задачу в ArtSoul Pulse"
    static let description = IntentDescription("Передать текст на проверку. Никаких действий без подтверждения.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresAuthentication }
    static var openAppWhenRun: Bool { true }

    @Parameter(title: "Текст задачи", requestValueDialog: "Что подготовить?")
    var text: String

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let input = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !input.isEmpty, input.utf8.count <= 4096 else {
            return .result(dialog: "Нужна короткая непустая задача.")
        }
        Inbox.shared.offer(input)
        return .result(dialog: "Откройте ArtSoul Pulse и проверьте задачу.")
    }
}

struct PulseShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ReviewIntent(),
            phrases: ["Подготовь задачу в \(.applicationName)"],
            shortTitle: "Подготовить задачу",
            systemImageName: "checklist"
        )
    }
}
