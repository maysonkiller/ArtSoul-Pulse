import AVFoundation
import Speech
import UIKit
#if canImport(AlarmKit)
import AlarmKit
#endif

/// Both messages take an empty object. The page cannot supply a URL or a number.
enum CapabilityRequest: String, CaseIterable {
    case status = "pulseCapabilities"
    case settings = "pulseSettings"

    init?(name: String, body: Any) {
        guard let fields = body as? [String: Any], fields.isEmpty else { return nil }
        self.init(rawValue: name)
    }
}

enum PulsePermission: String {
    case granted, prompt, denied, unavailable, unknown

    @MainActor static var microphone: Self {
        switch AVAudioApplication.shared.recordPermission {
        case .granted: return .granted
        case .denied: return .denied
        case .undetermined: return .prompt
        @unknown default: return .unknown
        }
    }

    @MainActor static var speech: Self {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return .granted
        case .denied: return .denied
        case .restricted: return .unavailable
        case .notDetermined: return .prompt
        @unknown default: return .unknown
        }
    }

    @MainActor static var alarm: Self {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            switch AlarmManager.shared.authorizationState {
            case .authorized: return .granted
            case .denied: return .denied
            case .notDetermined: return .prompt
            @unknown default: return .unknown
            }
        }
        #endif
        return .unavailable
    }
}

struct VoiceAccess {
    let mic: PulsePermission
    let speech: PulsePermission

    @MainActor static var current: Self {
        Self(mic: .microphone, speech: .speech)
    }

    enum Step: Equatable { case askSpeech, askMicrophone, record, blocked(VoiceTurn.Failure) }

    /// Only consulted for an explicitly started voice turn. If either permission
    /// blocks recognition, asking for the other one would be unnecessary.
    var nextStep: Step {
        switch (mic, speech) {
        case (.granted, .granted): return .record
        case (.granted, .prompt), (.prompt, .prompt): return .askSpeech
        case (.prompt, .granted): return .askMicrophone
        case (.denied, _), (_, .denied): return .blocked(.denied)
        default: return .blocked(.unavailable)
        }
    }
}

struct PulseCapabilities {
    let voice: VoiceAccess
    let alarm: PulsePermission
    let call: Bool

    @MainActor static var current: Self {
        // Check for a handler only. No recipient is involved and no URL is opened.
        let call = URL(string: "tel:").map { UIApplication.shared.canOpenURL($0) } ?? false
        return Self(voice: .current, alarm: .alarm, call: call)
    }

    var detail: [String: Any] {
        // The system phone picker is built into this target on all supported
        // versions. It grants no general access to the user's contacts.
        ["platform": "ios", "mic": voice.mic.rawValue, "speech": voice.speech.rawValue,
         "alarm": alarm.rawValue, "call": call, "contacts": true, "settings": true]
    }
}
