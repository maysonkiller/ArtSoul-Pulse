#if PULSE_CAMERA_SHARED_AUDIO
import AVFoundation
import Foundation
import Speech

/// Confined to the very same serial queue as the camera. One input, one output,
/// no separate audio engine, no fallback recognizer that opens its own microphone.
final class PulseCameraSharedAudio {
    private var input: AVCaptureDeviceInput?
    private(set) var output: AVCaptureAudioDataOutput?

    func setNeeded(_ needed: Bool, in session: AVCaptureSession,
                   delegate: AVCaptureAudioDataOutputSampleBufferDelegate,
                   queue: DispatchQueue) -> Bool {
        let wanted = needed && AVAudioApplication.shared.recordPermission == .granted
        if wanted == (output != nil) { return !needed || wanted }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        if !wanted {
            if let output { output.setSampleBufferDelegate(nil, queue: nil); session.removeOutput(output) }
            if let input { session.removeInput(input) }
            self.output = nil; self.input = nil
            return !needed
        }
        guard AVAudioApplication.shared.recordPermission == .granted,
              let testDevice = AVCaptureDevice.default(for: .audio),
              let inp = try? AVCaptureDeviceInput(device: testDevice),
              session.canAddInput(inp) else { return false }
        let out = AVCaptureAudioDataOutput()
        session.addInput(inp)
        guard session.canAddOutput(out) else { session.removeInput(inp); return false }
        out.setSampleBufferDelegate(delegate, queue: queue)
        session.addOutput(out)
        input = inp; output = out
        return true
    }
}

/// A short push-to-talk session. The caller feeds only the in-memory audio already
/// delivered by AVCapture; Speech never starts an input engine in this path.
final class PulseCameraLocalSpeech {
    enum Phase: Equatable { case ready, recording, paused }
    enum Command { case start, pause, resume }
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var ticket: UUID?
    private var inputWindow: DispatchWorkItem?, finalWindow: DispatchWorkItem?
    var isActive: Bool { ticket != nil }
    var feedsInput: Bool { request != nil }

    static func command(_ transcript: String, phase: Phase) -> Command? {
        guard transcript.utf8.count <= 160 else { return nil }
        let words = transcript.precomposedStringWithCanonicalMapping.lowercased()
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: ".!?"))
            .split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        switch phase {
        case .ready where ["запись", "начни запись", "zacznij nagrywać", "rozpocznij nagrywanie"].contains(words):
            return .start
        case .recording where ["пауза", "пауза записи", "pauza", "wstrzymaj nagrywanie"].contains(words):
            return .pause
        case .paused where ["продолжи", "продолжи запись", "wznów", "wznów nagrywanie"].contains(words):
            return .resume
        default: return nil
        }
    }

    func begin(polish: Bool, queue: DispatchQueue, inputEnded: @escaping () -> Void,
               completion: @escaping (String?) -> Void) -> Bool {
        guard !isActive, SFSpeechRecognizer.authorizationStatus() == .authorized,
              AVAudioApplication.shared.recordPermission == .granted,
              let recognizer = SFSpeechRecognizer(locale: Locale(identifier: polish ? "pl-PL" : "ru-RU")),
              recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else { return false }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = false
        request.taskHint = .confirmation
        let token = UUID()
        ticket = token; self.recognizer = recognizer; self.request = request
        // Capture only plain values across dispatch; a late result cannot act on a newer turn.
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            let transcript = result.flatMap { $0.isFinal ? $0.bestTranscription.formattedString : nil }
            let failed = error != nil
            queue.async {
                guard let self, self.ticket == token, transcript != nil || failed else { return }
                self.cancel()
                completion(failed ? nil : transcript)
            }
        }
        let stop = DispatchWorkItem { [weak self] in
            guard let self, self.ticket == token else { return }
            self.request?.endAudio()
            self.request = nil
            inputEnded()
        }
        let fallback = DispatchWorkItem { [weak self] in
            guard let self, self.ticket == token else { return }
            self.cancel()
            completion(nil)
        }
        inputWindow = stop; finalWindow = fallback
        queue.asyncAfter(deadline: .now() + 4, execute: stop)
        queue.asyncAfter(deadline: .now() + 6, execute: fallback)
        return true
    }

    func feed(_ pcm: CMSampleBuffer) { request?.appendAudioSampleBuffer(pcm) }

    func cancel() {
        // Invalidate before cancel(), which itself may generate callbacks.
        ticket = nil
        inputWindow?.cancel(); inputWindow = nil
        finalWindow?.cancel(); finalWindow = nil
        request?.endAudio(); request = nil
        task?.cancel(); task = nil
        recognizer = nil
    }
}

/// Preserve capture timing when the audio is recorded in the same clip.
/// On pause, caller supplies the same offset used to retime video.
enum PulseCameraAudioTiming {
    static func shift(_ sample: CMSampleBuffer, by offset: CMTime) -> CMSampleBuffer? {
        var count = 0
        guard CMSampleBufferGetSampleTimingInfoArray(sample, entryCount: 0,
            arrayToFill: nil, entriesNeededOut: &count) == noErr,
            count >= 1, count <= 4096 else { return nil }
        let blank = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: .invalid, decodeTimeStamp: .invalid)
        var entries = [CMSampleTimingInfo](repeating: blank, count: count)
        let get = entries.withUnsafeMutableBufferPointer {
            CMSampleBufferGetSampleTimingInfoArray(sample, entryCount: count,
                arrayToFill: $0.baseAddress, entriesNeededOut: nil)
        }
        guard get == noErr else { return nil }
        for i in entries.indices {
            guard entries[i].presentationTimeStamp.isNumeric else { return nil }
            entries[i].presentationTimeStamp = entries[i].presentationTimeStamp - offset
            guard entries[i].presentationTimeStamp >= .zero else { return nil }
            if entries[i].decodeTimeStamp.isNumeric {
                entries[i].decodeTimeStamp = entries[i].decodeTimeStamp - offset
            }
        }
        var copy: CMSampleBuffer?
        let set = entries.withUnsafeBufferPointer {
            CMSampleBufferCreateCopyWithNewTiming(allocator: kCFAllocatorDefault,
                sampleBuffer: sample, sampleTimingEntryCount: count,
                sampleTimingArray: $0.baseAddress, sampleBufferOut: &copy)
        }
        return set == noErr ? copy : nil
    }
}
#endif
