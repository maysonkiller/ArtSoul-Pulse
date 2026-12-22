import AppIntents
import Foundation

/// A Siri invocation can only open a screen or supply text for review.
enum Suggestion: Equatable {
    case review(String)
    case companion
    case labCamera
    case launch(LaunchDraft)

    static func command(_ raw: String) -> Self? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.utf8.count <= 4096,
              text.range(of: #"[\x00-\x08\x0B-\x1F\x7F\u202A-\u202E\u2066-\u2069]"#,
                         options: .regularExpression) == nil else { return nil }
        return .review(text)
    }
}

/// One in-memory slot, cleared on consumption or expiry. No audio or intent log.
@MainActor
final class Inbox {
    static let shared = Inbox()
    weak var host: Gate?
    private var draft: (value: Suggestion, expires: ContinuousClock.Instant)?
    private(set) var received: Date?
    private var expiry: Task<Void, Never>?

    func discardVerification() {
        if let draft, case .launch(.verify(_)) = draft.value { _ = take() }
    }

    func offer(_ value: Suggestion) {
        host?.dropReceipt()
        expiry?.cancel()
        received = Date()
        draft = (value, .now + .seconds(90))
        expiry = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(90)) } catch { return }
            if !Task.isCancelled { self?.draft = nil; self?.received = nil }
        }
        host?.deliverSuggestion()
    }

    func take(at now: ContinuousClock.Instant = .now) -> Suggestion? {
        expiry?.cancel()
        expiry = nil
        defer { draft = nil; received = nil }
        guard let draft, draft.expires > now else { return nil }
        return draft.value
    }
}

struct ReviewIntent: AppIntent {
    static let title: LocalizedStringResource = "Prepare a task in ArtSoul Pulse"
    static let description = IntentDescription("Send text for review. You decide what to do next.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    static var openAppWhenRun: Bool { true }
    #if compiler(>=6.2)
    @available(iOS 26, *)
    static var supportedModes: IntentModes { .foreground }
    #endif

    @Parameter(title: "Task description", requestValueDialog: "What would you like to prepare?")
    var text: String

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let suggestion = Suggestion.command(text) else {
            return .result(dialog: "Please enter a short task in plain text.")
        }
        Inbox.shared.offer(suggestion)
        return .result(dialog: "Review your task in ArtSoul Pulse.")
    }
}

struct OpenCompanionIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Iskra in ArtSoul Pulse"
    static let description = IntentDescription("Open the conversation screen. Tap the microphone to speak.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    static var openAppWhenRun: Bool { true }
    #if compiler(>=6.2)
    @available(iOS 26, *)
    static var supportedModes: IntentModes { .foreground }
    #endif

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        Inbox.shared.offer(.companion)
        return .result(dialog: "Unlock Pulse and tap the microphone to speak with Iskra.")
    }
}

/// Only offers the local Pulse camera screen; does not record, enable a microphone, or alter Apple's Camera.
struct OpenPulseCameraIntent: AppIntent {
    static let title: LocalizedStringResource = "Open camera in ArtSoul Pulse"
    static let description = IntentDescription("Open the Pulse camera using its on-device opening preference. Recording is a separate choice.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    static var openAppWhenRun: Bool { true }
    #if compiler(>=6.2)
    @available(iOS 26, *)
    static var supportedModes: IntentModes { .foreground }
    #endif
    @MainActor func perform() async throws -> some IntentResult {
        Inbox.shared.offer(.labCamera)
        return .result()
    }
}

struct PreviewAlarmIntent: AppIntent {
    static let title: LocalizedStringResource = "Prepare an alarm in ArtSoul Pulse"
    static let description = IntentDescription("Review the time and confirm the alarm in Pulse.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    static var openAppWhenRun: Bool { true }
    #if compiler(>=6.2)
    @available(iOS 26, *)
    static var supportedModes: IntentModes { .foreground }
    #endif

    @Parameter(title: "Wake-up time", requestValueDialog: "When would you like to wake up today or tomorrow?")
    var wake: Date

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let draft = LaunchDraft(wake: wake) else {
            return .result(dialog: "Choose a future time today or tomorrow and try again.")
        }
        Inbox.shared.offer(.launch(draft))
        return .result(dialog: "Review your alarm in Pulse. It has not been set yet.")
    }
}

struct PulseShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ReviewIntent(),
            phrases: [
                "Prepare a task in \(.applicationName)",
                "Send a task to \(.applicationName)"
            ],
            shortTitle: "Prepare a Task",
            systemImageName: "checklist"
        )
        AppShortcut(
            intent: OpenCompanionIntent(),
            phrases: [
                "Talk to Iskra in \(.applicationName)",
                "Open Iskra in \(.applicationName)"
            ],
            shortTitle: "Open Iskra",
            systemImageName: "bubble.left.and.bubble.right"
        )
        AppShortcut(
            intent: OpenPulseCameraIntent(),
            phrases: ["Open camera in \(.applicationName)"],
            shortTitle: "Open Pulse Camera",
            systemImageName: "camera"
        )
        AppShortcut(
            intent: PreviewAlarmIntent(),
            phrases: ["Prepare an alarm in \(.applicationName)"],
            shortTitle: "Prepare an Alarm",
            systemImageName: "alarm"
        )
    }
}
