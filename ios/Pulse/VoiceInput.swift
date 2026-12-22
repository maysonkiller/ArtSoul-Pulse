import AVFoundation
import Speech

/// A single, foreground-only utterance. JS handles consent and optional repeat
/// listening. Only final text or a short failure code reaches JS. No audio file.
@MainActor
final class VoiceInput {
    private enum Stage {
        case idle, checking, awaitingPermission, listening, finishing
    }

    private var stage: Stage = .idle
    private var recognitionLocale = Locale(identifier: PulseLanguage.speechTag(nil))
    private var foreground = true
    private var id: UUID?
    private var result: ((String, VoiceTurn.Failure?) -> Void)?
    private var progress: ((VoiceTurn.Phase) -> Void)?
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var engine: AVAudioEngine?
    private var restoreAudio: (() -> Void)?
    private var timeout: DispatchWorkItem?
    private var silence: DispatchWorkItem?
    private var observers: [NSObjectProtocol] = []

    private var localOnly = false

    func start(locale requested: String? = nil, localOnly: Bool = false,
               progress: @escaping (VoiceTurn.Phase) -> Void = { _ in },
               completion: @escaping (String, VoiceTurn.Failure?) -> Void) {
        cancel()
        self.localOnly = localOnly
        guard foreground else { completion("", nil); return }
        if localOnly, let tag = requested, ["pl","ru"].contains(tag) {
            recognitionLocale = Locale(identifier: tag == "pl" ? "pl-PL" : "ru-RU")
        } else if requested == "device" {
            // Do not accept a replacement device locale from the web layer.
            guard let selected = PulseLanguage.deviceSpeechLocale(
                first: Locale.preferredLanguages.first, supported: SFSpeechRecognizer.supportedLocales()
            ) else { completion("", .unavailable); return }
            recognitionLocale = selected
        } else {
            recognitionLocale = Locale(identifier: PulseLanguage.speechTag(requested))
        }
        let token = UUID()
        id = token
        result = completion
        self.progress = progress
        stage = .checking
        progress(.starting)
        scheduleTimeout(token, seconds: 40)
        proceed()
    }

    func cancel() {
        // Explicit JS stop tears down its own pending promise. Do not send an
        // asynchronous empty event that might satisfy a newer turn.
        result = nil
        finish("")
    }

    func resignActive() {
        foreground = false
        // iOS may temporarily deactivate the scene during permission prompts.
        // Wait for reactivation if no recording has started yet.
        if stage == .listening || stage == .finishing { finish("") }
    }

    func becameActive() {
        foreground = true
        proceed()
    }

    private func proceed() {
        guard foreground, let token = id, stage == .checking else { return }
        switch VoiceAccess.current.nextStep {
        case .askSpeech:
            stage = .awaitingPermission
            SFSpeechRecognizer.requestAuthorization { [weak self] status in
                DispatchQueue.main.async {
                    self?.permissionResult(token, granted: status == .authorized,
                                           failure: status == .denied ? .denied : .unavailable)
                }
            }
        case .askMicrophone:
            stage = .awaitingPermission
            AVAudioApplication.requestRecordPermission { [weak self] granted in
                DispatchQueue.main.async {
                    self?.permissionResult(token, granted: granted, failure: .denied)
                }
            }
        case .record:
            do { try record(token) } catch { finish("", error: .unavailable) }
        case .blocked(let error):
            finish("", error: error)
        }
    }

    private func permissionResult(_ token: UUID, granted: Bool, failure: VoiceTurn.Failure) {
        guard id == token, stage == .awaitingPermission else { return }
        guard granted else { finish("", error: failure); return }
        stage = .checking
        proceed()
    }

    // Audio taps run on a realtime audio thread, never the main actor.
    private nonisolated static func tap(into stream: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in stream.append(buffer) }
    }

    private func record(_ token: UUID) throws {
        guard let speech = SFSpeechRecognizer(locale: recognitionLocale), speech.isAvailable,
              SFSpeechRecognizer.authorizationStatus() == .authorized,
              AVAudioApplication.shared.recordPermission == .granted else { finish("", error: .unavailable); return }

        if localOnly && !speech.supportsOnDeviceRecognition {finish("",error:.unavailable);return}
        let session = AVAudioSession.sharedInstance()
        let category = session.category
        let mode = session.mode
        let options = session.categoryOptions
        try session.setCategory(.record, mode: .measurement)
        restoreAudio = {
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            try? session.setCategory(category, mode: mode, options: options)
        }
        try session.setActive(true)
        guard session.isInputAvailable else { finish("", error: .unavailable); return }
        let capture = AVAudioEngine()
        let input = capture.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else { finish("", error: .unavailable); return }

        let stream = SFSpeechAudioBufferRecognitionRequest()
        stream.requiresOnDeviceRecognition = speech.supportsOnDeviceRecognition
        stream.shouldReportPartialResults = true
        stream.taskHint = .dictation
        stream.contextualStrings = PulseLanguage.context(for: recognitionLocale.identifier)
        recognizer = speech
        request = stream
        engine = capture
        stage = .listening
        input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.tap(into: stream))
        task = speech.recognitionTask(with: stream) { [weak self] response, error in
            let final = response?.isFinal == true
            let text = final ? response?.bestTranscription.formattedString ?? "" : ""
            let heard = response != nil
            let failed = error != nil
            DispatchQueue.main.async {
                guard let self, self.id == token else { return }
                if final { self.finish(text) }
                else if failed { self.finish("") }
                else if heard, self.stage == .listening { self.waitForSilence(token) }
            }
        }
        for name in [AVAudioSession.interruptionNotification, AVAudioSession.mediaServicesWereResetNotification] {
            let observer = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) {
                [weak self] _ in
                DispatchQueue.main.async {
                    guard let self, self.id == token else { return }
                    self.finish("")
                }
            }
            observers.append(observer)
        }
        capture.prepare()
        try capture.start()
        progress?(.listening)
        scheduleTimeout(token, seconds: 15)
    }

    private func waitForSilence(_ token: UUID) {
        if silence == nil { progress?(.hearing) }
        silence?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.id == token, self.stage == .listening else { return }
            self.endUtterance(token)
        }
        silence = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6, execute: item)
    }

    private func scheduleTimeout(_ token: UUID, seconds: Double) {
        timeout?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.id == token else { return }
            if self.stage == .listening { self.endUtterance(token) }
            else { self.finish("") }
        }
        timeout = item
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)
    }

    private func endUtterance(_ token: UUID) {
        stage = .finishing
        stopCapture()
        progress?(.processing)
        scheduleTimeout(token, seconds: 3)
    }

    private func stopCapture() {
        silence?.cancel()
        silence = nil
        if let engine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            request?.endAudio()
            self.engine = nil
        }
        restoreAudio?()
        restoreAudio = nil
    }

    private func finish(_ text: String, error: VoiceTurn.Failure? = nil) {
        let deliver = result
        result = nil
        progress = nil
        id = nil
        stage = .idle
        timeout?.cancel()
        timeout = nil
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers.removeAll()
        stopCapture()
        task?.cancel()
        task = nil
        request = nil
        recognizer = nil
        let phrase = text.trimmingCharacters(in: .whitespacesAndNewlines)
        deliver?(foreground && phrase.utf8.count <= 4096 ? phrase : "", error)
    }
}
