import AVFoundation
import Speech

/// A single, foreground-only utterance. JS owns the explicit session consent and
/// optional conversation loop. Only the final text reaches JS. No local audio file.
@MainActor
final class VoiceInput {
    private enum Stage {
        case idle, askSpeech, askMicrophone, awaitingPermission, authorized, listening, finishing
    }

    private var stage: Stage = .idle
    private var recognitionLocale = Locale(identifier: PulseLanguage.speechTag(nil))
    private var foreground = true
    private var id: UUID?
    private var result: ((String) -> Void)?
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var engine: AVAudioEngine?
    private var restoreAudio: (() -> Void)?
    private var timeout: DispatchWorkItem?
    private var silence: DispatchWorkItem?
    private var observers: [NSObjectProtocol] = []

    func start(locale requested: String? = nil, completion: @escaping (String) -> Void) {
        cancel()
        guard foreground else { completion(""); return }
        if requested == "device" {
            // Do not accept a replacement device locale from the web layer.
            guard let selected = PulseLanguage.deviceSpeechLocale(
                first: Locale.preferredLanguages.first, supported: SFSpeechRecognizer.supportedLocales()
            ) else { completion(""); return }
            recognitionLocale = selected
        } else {
            recognitionLocale = Locale(identifier: PulseLanguage.speechTag(requested))
        }
        let token = UUID()
        id = token
        result = completion
        stage = .askSpeech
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
        guard foreground, let token = id else { return }
        switch stage {
        case .askSpeech:
            stage = .awaitingPermission
            SFSpeechRecognizer.requestAuthorization { [weak self] status in
                DispatchQueue.main.async {
                    guard let self, self.id == token else { return }
                    guard status == .authorized else { self.finish(""); return }
                    self.stage = .askMicrophone
                    self.proceed()
                }
            }
        case .askMicrophone:
            stage = .awaitingPermission
            AVAudioApplication.requestRecordPermission { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self, self.id == token else { return }
                    guard granted else { self.finish(""); return }
                    self.stage = .authorized
                    self.proceed()
                }
            }
        case .authorized:
            do { try record(token) } catch { finish("") }
        default:
            break
        }
    }

    // Audio taps run on a realtime audio thread, never the main actor.
    private nonisolated static func tap(into stream: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in stream.append(buffer) }
    }

    private func record(_ token: UUID) throws {
        guard let speech = SFSpeechRecognizer(locale: recognitionLocale), speech.isAvailable,
              SFSpeechRecognizer.authorizationStatus() == .authorized,
              AVAudioApplication.shared.recordPermission == .granted else { finish(""); return }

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
        guard session.isInputAvailable else { finish(""); return }
        let capture = AVAudioEngine()
        let input = capture.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else { finish(""); return }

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
        scheduleTimeout(token, seconds: 15)
    }

    private func waitForSilence(_ token: UUID) {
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

    private func finish(_ text: String) {
        let deliver = result
        result = nil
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
        deliver?(foreground && phrase.utf8.count <= 4096 ? phrase : "")
    }
}
