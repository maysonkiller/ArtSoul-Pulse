import UIKit
import AVFoundation
import AVKit
import CoreImage
#if PULSE_CAMERA_SHARED_AUDIO
import Speech
#endif

/// Native portrait capture; silent unless the opt-in experimental audio seam is built. Preview and mask use the same handed, upright pixels.
/// All capture/writer state is confined to the same serial queue; no URL from the caller.
final class PulseLabCapture: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    enum Phase { case ready, recording, paused, saving, closed }
    let queue = DispatchQueue(label: "pulse.camera.capture")
    private let session = AVCaptureSession()
    private let context = CIContext(options: [.cacheIntermediates: false])
    private var phase: Phase = .ready, position: AVCaptureDevice.Position = .back
    private var input: AVCaptureDeviceInput?, writer: AVAssetWriter?, track: AVAssetWriterInput?, sink: AVAssetWriterInputPixelBufferAdaptor?
    private var file: URL?, latest: CVPixelBuffer?
    private var first: CMTime?, lastSource: CMTime?, lastMovie = CMTime.zero, gap = CMTime.zero, bridge = false
    private var sessionLive = false, delivered = 0.0, epoch = 0
    private let detector=PulsePose()
    private var anchor:PulsePoseAnchor?,checked=0.0,autoArmed=false,wasGreen=false
#if PULSE_CAMERA_SHARED_AUDIO
    private let sharedAudio = PulseCameraSharedAudio(), speech = PulseCameraLocalSpeech()
    private var clipPreference = false, clipAudio = false
    private var audioWriter: AVAssetWriterInput?, audioFloor: CMTime?, lastAudioEnd: CMTime?, lastAudioPTS: CMTime?
    private var hadAudio = false, segmentHasAudio = false, audioBackPressure = 0, captureFaultQueued = false
    var voiceState: ((String) -> Void)?
    func prefersClipAudio(_ wanted: Bool) {
        queue.async { [self] in
            guard phase == .ready else { return }
            clipPreference = wanted && AVAudioApplication.shared.recordPermission == .granted
            cancelVoice()
        }
    }
    private var voicePhase: PulseCameraLocalSpeech.Phase? {
        switch phase { case .ready: return .ready; case .recording: return .recording
        case .paused: return .paused; default: return nil }
    }
    private func syncMicrophone() -> Bool {
        sharedAudio.setNeeded(sessionLive && ((phase == .recording && clipAudio) || speech.feedsInput),
                              in: session, delegate: self, queue: queue)
    }
    private func cancelVoice() {
        if speech.isActive { speech.cancel(); voiceState?("idle") }
        _ = syncMicrophone()
    }
    func speak(polish: Bool) {
        queue.async { [self] in
            if speech.isActive { cancelVoice(); return }
            guard sessionLive, let expected = voicePhase else { voiceState?("unavailable"); return }
            guard speech.begin(polish: polish, queue: queue, inputEnded: { [weak self] in
                guard let self else { return }
                _ = self.syncMicrophone()
                self.voiceState?("processing")
            }, completion: { [weak self] words in
                guard let self else { return }
                guard let words, self.sessionLive, self.voicePhase == expected,
                      AVAudioApplication.shared.recordPermission == .granted,
                      PulseCameraLocalSpeech.command(words, phase: expected) != nil else {
                    _ = self.syncMicrophone()
                    self.voiceState?("unavailable")
                    return
                }
                // Input either stays the same for an audible clip, or is removed by pressOnQueue().
                self.voiceState?("idle")
                self.pressOnQueue()
            }) else { voiceState?("unavailable"); return }
            guard syncMicrophone() else { cancelVoice(); voiceState?("unavailable"); return }
            voiceState?("listening")
        }
    }
    func suspendForBackground(onlyWhenCapturing: Bool = false) {
        queue.async { [self] in
            guard phase != .closed else { return }
            if onlyWhenCapturing && phase != .recording && phase != .paused && !speech.isActive { return }
            // An explicitly requested save may finish to private storage without any input.
            if phase != .saving { epoch += 1; reset(discard: true) }
            sessionLive = false; cancelVoice()
            if session.isRunning { session.stopRunning() }
            guide?(nil, epoch)
            if phase != .saving { signal("waiting") }
        }
    }
    private func scheduleCaptureFault(_ message: String) {
        guard !captureFaultQueued else { return }
        captureFaultQueued = true
        let when = epoch
        // Never reconfigure session inputs on the same callback stack that delivered PCM/video.
        queue.async { [weak self] in
            guard let self, self.epoch == when, self.captureFaultQueued, self.phase != .closed else { return }
            self.reset(discard: true)
            self.signal(message)
        }
    }
    private func appendMicrophone(_ sample: CMSampleBuffer) {
        // The Speech copy is bounded, in memory, and local-only; the movie writer is
        // a separate consumer of this SAME sample, enabled only for the current take.
        guard AVAudioApplication.shared.recordPermission == .granted else {
            if clipAudio && phase == .recording { scheduleCaptureFault("audio-error") }
            else { queue.async { [weak self] in self?.cancelVoice() } }
            return
        }
        guard CMSampleBufferDataIsReady(sample) else { return }
        guard let format = CMSampleBufferGetFormatDescription(sample),
              let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(format),
              asbd.pointee.mFormatID == kAudioFormatLinearPCM,
              asbd.pointee.mSampleRate >= 8000, asbd.pointee.mSampleRate <= 192000,
              CMSampleBufferGetNumSamples(sample) > 0 else {
            if clipAudio && phase == .recording { scheduleCaptureFault("audio-error") }
            else { queue.async { [weak self] in self?.cancelVoice(); self?.voiceState?("unavailable") } }
            return
        }
        speech.feed(sample)
        guard phase == .recording, clipAudio, !bridge, let writer, let input = audioWriter,
              let first, let audioFloor else { return }
        let src = CMSampleBufferGetPresentationTimeStamp(sample)
        guard src.isNumeric, src >= audioFloor else { return }
        let pts = src - first - gap
        guard pts >= .zero, lastAudioPTS.map({pts > $0}) ?? true else { return }
        // A resumed PCM buffer cannot overlap the last BEFORE-pausing buffer.
        // Within each new segment just enforce strictly increasing packet starts.
        if !segmentHasAudio, let lastAudioEnd, pts < lastAudioEnd { return }
        guard input.isReadyForMoreMediaData else {
            audioBackPressure += 1
            if writer.status == .failed || audioBackPressure >= 3 { scheduleCaptureFault("audio-error") }
            return
        }
        audioBackPressure = 0
        guard let shifted = PulseCameraAudioTiming.shift(sample, by: first + gap),
              input.append(shifted) else {
            scheduleCaptureFault("audio-error"); return
        }
        let frameDuration = CMTime(value: CMTimeValue(CMSampleBufferGetNumSamples(sample)),
                                   timescale: CMTimeScale(asbd.pointee.mSampleRate))
        lastAudioPTS = pts; lastAudioEnd = pts + frameDuration
        segmentHasAudio = true; hadAudio = true
    }
#endif
    var hint:((String,Bool)->Void)?
    func arm(_ enabled:Bool){queue.async{[self] in autoArmed=enabled && phase == .paused;detector.reset();wasGreen=false}}
    func suspendPreview(){queue.async{[self] in
        if phase == .ready && session.isRunning {
#if PULSE_CAMERA_SHARED_AUDIO
            sessionLive = false; cancelVoice()
#endif
            session.stopRunning(); sessionLive=false
        }
    }}
    var picture: ((UIImage, Int) -> Void)?, guide: ((UIImage?, Int) -> Void)?, notify: ((String, Int) -> Void)?, saved: ((URL, Int) -> Void)?
    private func signal(_ word: String) { notify?(word, epoch) }
    private func bad(_ text: String) -> NSError { NSError(domain: "PulseCamera", code: 1,userInfo:[NSLocalizedDescriptionKey:text]) }
    func configure(_ lens: AVCaptureDevice.Position) {
        queue.async { [self] in
            guard phase == .ready else { return }
#if PULSE_CAMERA_SHARED_AUDIO
            cancelVoice()
#endif
            do {
                guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for:.video,position:lens) else { signal("no-lens");return }
                let candidate = try AVCaptureDeviceInput(device: device)
                session.beginConfiguration()
                let old = input
                if let old { session.removeInput(old) }
                guard session.canAddInput(candidate) else {
                    if let old, session.canAddInput(old) { session.addInput(old) }
                    session.commitConfiguration(); signal("no-lens");return
                }
                session.addInput(candidate);input=candidate
                if !session.outputs.contains(where: { $0 is AVCaptureVideoDataOutput }) {
                    if session.canSetSessionPreset(.vga640x480) {session.sessionPreset = .vga640x480}
                    let output=AVCaptureVideoDataOutput()
                    output.alwaysDiscardsLateVideoFrames=true
                    output.videoSettings=[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA]
                    output.setSampleBufferDelegate(self,queue:queue)
                    guard session.canAddOutput(output) else {session.commitConfiguration();signal("error");return}
                    session.addOutput(output)
                }
                guard let link=session.outputs.first(where: { $0 is AVCaptureVideoDataOutput })?.connection(with:.video),link.isVideoRotationAngleSupported(90) else {
                    session.commitConfiguration();if session.isRunning{session.stopRunning()};sessionLive=false;signal("error");return
                }
                link.videoRotationAngle=90
                if link.isVideoMirroringSupported {link.automaticallyAdjustsVideoMirroring=false;link.isVideoMirrored=lens == .front}
                session.commitConfiguration()
                position=lens
                if !session.isRunning {session.startRunning()};sessionLive=session.isRunning
                signal(sessionLive ? (lens == .front ? "front":"back") : "error")
            }catch{signal("error")}
        }
    }
    func toggleLens(){queue.async{[self] in if phase == .ready{configure(position == .back ? .front:.back)}}}
    func press(){ queue.async { [self] in pressOnQueue() } }
    private func pressOnQueue() {
#if PULSE_CAMERA_SHARED_AUDIO
        if speech.isActive { speech.cancel(); voiceState?("idle") }
#endif
        switch phase {
        case .ready:
            guard sessionLive else { return }
            phase = .recording
#if PULSE_CAMERA_SHARED_AUDIO
            clipAudio = clipPreference
            guard syncMicrophone() else { reset(discard: true); signal("audio-error"); return }
#endif
            signal("recording")
        case .recording:
#if PULSE_CAMERA_SHARED_AUDIO
            if clipAudio && !segmentHasAudio { voiceState?("wait-audio"); _ = syncMicrophone(); return }
#endif
            guard let p = latest, let mask = outline(p) else {
#if PULSE_CAMERA_SHARED_AUDIO
                _ = syncMicrophone()
#endif
                return
            }
            anchor=detector.read(p);phase = .paused;latest=nil;autoArmed=false;wasGreen=false;checked=0;detector.reset()
#if PULSE_CAMERA_SHARED_AUDIO
            _ = syncMicrophone()
#endif
            guide?(anchor.map(PulsePose.outline) ?? mask,epoch);signal("paused")
        case .paused: resumeNow()
        default: break
        }
    }
    private func resumeNow() {
        guard phase == .paused else { return }
        phase = .recording; bridge = true
#if PULSE_CAMERA_SHARED_AUDIO
        if speech.isActive { speech.cancel(); voiceState?("idle") }
        guard syncMicrophone() else {
            // Previous segments remain available to Save if the mic cannot be reacquired.
            phase = .paused; bridge = false; autoArmed = false
            _ = syncMicrophone(); signal("audio-resume-error"); return
        }
        segmentHasAudio = false
#endif
        anchor=nil;autoArmed=false;wasGreen=false;detector.reset();guide?(nil,epoch);signal("recording")
    }
    /// Use alpha-only edges. Never draw the last RGB frame over the live subject.
    private func outline(_ p: CVPixelBuffer)->UIImage?{
        let src=CIImage(cvPixelBuffer:p), ratio=180/src.extent.width
        let tiny=src.transformed(by:CGAffineTransform(scaleX:ratio,y:ratio))
        let w=180,h=max(2,Int(tiny.extent.height)),bounds=CGRect(x:0,y:0,width:w,height:h)
        var rgba=[UInt8](repeating:0,count:w*h*4)
        context.render(tiny,toBitmap:&rgba,rowBytes:w*4,bounds:bounds,format:.RGBA8,colorSpace:CGColorSpaceCreateDeviceRGB())
        var red=[UInt8](repeating:0,count:rgba.count)
        for y in 1..<(h-1){for x in 1..<(w-1){
            let j=4*(y*w+x);var d=0
            for k in 0..<3{d+=abs(Int(rgba[j+k+4])-Int(rgba[j+k-4]));d+=abs(Int(rgba[j+k+w*4])-Int(rgba[j+k-w*4]))}
            red[j]=255;red[j+1]=50;red[j+2]=60;red[j+3]=UInt8(min(245,max(0,(d-58)*2)))
        }}
        let edges=CIImage(bitmapData:Data(red),bytesPerRow:w*4,size:CGSize(width:w,height:h),format:.RGBA8,colorSpace:CGColorSpaceCreateDeviceRGB())
        return context.createCGImage(edges,from:bounds).map{UIImage(cgImage:$0)}
    }
    private func begin(_ p: CVPixelBuffer)throws{
        let dir=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("PulseCamera",isDirectory:true)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
        var noBackup=URLResourceValues();noBackup.isExcludedFromBackup=true;var root=dir;try root.setResourceValues(noBackup)
        let url=dir.appendingPathComponent(UUID().uuidString+".partial.mp4")
        let wr=try AVAssetWriter(outputURL:url,fileType:.mp4)
        let inp=AVAssetWriterInput(mediaType:.video,outputSettings:[AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:CVPixelBufferGetWidth(p),AVVideoHeightKey:CVPixelBufferGetHeight(p),AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:1_800_000]])
        inp.expectsMediaDataInRealTime=true
        let adaptor=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:inp,sourcePixelBufferAttributes:nil)
        file = url
        guard wr.canAdd(inp) else{throw bad("writer")};wr.add(inp)
#if PULSE_CAMERA_SHARED_AUDIO
        if clipAudio {
            guard let settings = sharedAudio.output?.recommendedAudioSettingsForAssetWriter(writingTo: .mp4)
            else { throw bad("audio format") }
            let audio = AVAssetWriterInput(mediaType: .audio, outputSettings: settings)
            audio.expectsMediaDataInRealTime = true
            guard wr.canAdd(audio) else { throw bad("audio writer") }
            wr.add(audio); audioWriter = audio
        }
#endif
        guard wr.startWriting() else{throw bad("writer")};wr.startSession(atSourceTime:.zero)
        writer=wr;track=inp;sink=adaptor
    }
    func captureOutput(_ output: AVCaptureOutput,didOutput sample: CMSampleBuffer,from connection:AVCaptureConnection){
        guard phase != .closed else { return }
#if PULSE_CAMERA_SHARED_AUDIO
        if let mic = sharedAudio.output, output === mic { appendMicrophone(sample); return }
#endif
        guard let p=CMSampleBufferGetImageBuffer(sample) else{return}
        let ts=CMSampleBufferGetPresentationTimeStamp(sample)
        if phase == .recording {
            do {
                if writer == nil {try begin(p)}
                if writer?.status == .failed {throw bad("encode")}
                if track?.isReadyForMoreMediaData == true{
                    if first == nil {
                        first=ts
#if PULSE_CAMERA_SHARED_AUDIO
                        audioFloor = ts
#endif
                    }
                    if bridge, let previous=lastSource {
                        // Only remove elapsed time; never subtract a negative pause gap.
                        let delta = (ts-previous)-CMTime(value:1,timescale:30)
                        if delta > .zero { gap = gap + delta }
                        bridge=false
#if PULSE_CAMERA_SHARED_AUDIO
                        audioFloor = ts
#endif
                    }
                    if let first{
                        let t=ts-first-gap
                        if lastSource == nil || t>lastMovie {
                            guard sink?.append(p,withPresentationTime:t)==true else{throw bad("append")}
                            lastMovie=t;lastSource=ts;latest=p
                            if t.seconds>=180 {
#if PULSE_CAMERA_SHARED_AUDIO
                                queue.async { [weak self] in self?.finishOnQueue() }
#else
                                finishOnQueue()
#endif
                            }
                        }
                    }
                }
            } catch {
#if PULSE_CAMERA_SHARED_AUDIO
                scheduleCaptureFault(clipAudio ? "audio-error" : "error")
#else
                reset(discard:true);signal("error")
#endif
            }
        }
        let now=ProcessInfo.processInfo.systemUptime
        if phase == .paused && now-checked>=0.22 {checked=now;let fit=detector.result(anchor,anchor == nil ? nil:detector.read(p));let green=detector.stable(fit,at:now);let newly=green && !wasGreen;wasGreen=green;hint?(green ? "match":fit.rawValue,newly);
            if green && autoArmed {
#if PULSE_CAMERA_SHARED_AUDIO
                queue.async { [weak self] in
                    guard let self, self.phase == .paused, self.wasGreen, self.autoArmed else { return }
                    self.resumeNow()
                }
#else
                resumeNow()
#endif
            }
        }
        if now-delivered>=0.075, let cg=context.createCGImage(CIImage(cvPixelBuffer:p),from:CGRect(x:0,y:0,width:CVPixelBufferGetWidth(p),height:CVPixelBufferGetHeight(p))){
            delivered=now;picture?(UIImage(cgImage:cg),epoch)
        }
    }
    func finish(){queue.async{[self] in finishOnQueue()}}
    private func finishOnQueue(){
        guard phase == .recording || phase == .paused, let wr=writer,let part=file,lastSource != nil else{return}
#if PULSE_CAMERA_SHARED_AUDIO
        if clipAudio && (!hadAudio || !segmentHasAudio || captureFaultQueued) { reset(discard: true); signal("audio-error"); return }
#endif
        phase = .saving;latest=nil;guide?(nil,epoch);signal("saving");track?.markAsFinished()
#if PULSE_CAMERA_SHARED_AUDIO
        cancelVoice(); audioWriter?.markAsFinished()
#endif
        let ticket=epoch
        wr.finishWriting{[weak self] in guard let self else{return};self.queue.async{
            guard self.epoch==ticket,self.phase == .saving else{try? FileManager.default.removeItem(at:part);return}
            do{
                guard wr.status == .completed else{throw self.bad("failed")}
                let target=part.deletingLastPathComponent().appendingPathComponent("Pulse-"+UUID().uuidString+".mp4")
                try FileManager.default.moveItem(at:part,to:target)
                self.reset(discard:false);self.saved?(target,ticket)
#if PULSE_CAMERA_SHARED_AUDIO
                self.signal(self.sessionLive ? "saved" : "saved-off")
#else
                self.signal("saved")
#endif
            }catch{self.reset(discard:true);self.signal("error")}
        }}
    }
    private func reset(discard:Bool){
#if PULSE_CAMERA_SHARED_AUDIO
        clipAudio = false; clipPreference = false
        cancelVoice()
        audioWriter = nil; audioFloor = nil; lastAudioEnd = nil; lastAudioPTS = nil; hadAudio = false; segmentHasAudio = false; audioBackPressure = 0; captureFaultQueued = false
#endif
        if discard,writer?.status == .writing {writer?.cancelWriting()}
        if discard,let file{try? FileManager.default.removeItem(at:file)}
        anchor=nil;autoArmed=false;wasGreen=false;detector.reset();file=nil;writer=nil;track=nil;sink=nil;latest=nil;first=nil;lastSource=nil;lastMovie = .zero;gap = .zero;bridge=false;phase = .ready
    }
    func close(){queue.async{[self] in guard phase != .closed else{return};epoch+=1;reset(discard:true);phase = .closed;if session.isRunning{session.stopRunning()};sessionLive=false}}
}

final class PulseNativeCamera: UIViewController {
    private let engine=PulseLabCapture(), image=UIImageView(), contour=UIImageView(), label=UILabel()
    private let record=UIButton(type:.system),lens=UIButton(type:.system),save=UIButton(type:.system),play=UIButton(type:.system)
    private let auto=UISwitch(), haptic=UISwitch(), power=UIButton(type:.system)
#if PULSE_CAMERA_SHARED_AUDIO
    private let sound = UISwitch(), voiceButton = UIButton(type: .system)
    private var voiceActive = false, micPrompt = false
#endif
    private let pl:Bool
    private var last:URL?,state="ready",closed=false,requested=false
    init(polish:Bool){pl=polish;super.init(nibName:nil,bundle:nil);modalPresentationStyle = .fullScreen}
    required init?(coder:NSCoder){fatalError()}
    override var supportedInterfaceOrientations:UIInterfaceOrientationMask{.portrait}
    override var preferredInterfaceOrientationForPresentation:UIInterfaceOrientation{.portrait}
    private func t(_ p:String,_ r:String)->String{pl ? p:r}
    override func viewDidLoad(){super.viewDidLoad();view.backgroundColor = .black
        let close=UIButton(type:.system);close.setTitle(t("Zamknij","Закрыть"),for:.normal);close.addAction(UIAction{[weak self]_ in self?.dismiss(animated:true)},for:.touchUpInside)
        let stage=UIView();stage.clipsToBounds=true
        for layer in [image,contour]{layer.contentMode = .scaleAspectFit;layer.translatesAutoresizingMaskIntoConstraints=false;stage.addSubview(layer);NSLayoutConstraint.activate([layer.leadingAnchor.constraint(equalTo:stage.leadingAnchor),layer.trailingAnchor.constraint(equalTo:stage.trailingAnchor),layer.topAnchor.constraint(equalTo:stage.topAnchor),layer.bottomAnchor.constraint(equalTo:stage.bottomAnchor)])}
        label.numberOfLines=0;label.textColor = .white
        lens.setTitle(t("Zmień kamerę","Сменить камеру"),for:.normal);save.setTitle(t("Zapisz w Pulse","Сохранить в Pulse"),for:.normal);play.setTitle(t("Odtwórz ostatni klip","Последний клип"),for:.normal)
        lens.addAction(UIAction{[weak self]_ in self?.engine.toggleLens()},for:.touchUpInside)
        record.addAction(UIAction{[weak self]_ in self?.engine.press()},for:.touchUpInside)
        save.addAction(UIAction{[weak self]_ in self?.engine.finish()},for:.touchUpInside)
        play.addAction(UIAction{[weak self]_ in guard let self,let url=self.last else{return};self.engine.suspendPreview();let p=AVPlayerViewController();p.player=AVPlayer(url:url);self.present(p,animated:true){p.player?.play()}},for:.touchUpInside)
        auto.isOn=false;haptic.isOn=false
        auto.addAction(UIAction{[weak self]_ in guard let self else{return};self.engine.arm(self.auto.isOn)},for:.valueChanged)
        let al=UILabel(),hl=UILabel();al.text=t("Auto-wznów","Автопродолжение");hl.text=t("Wibracja","Вибрация")
        for l in [al,hl]{l.textColor = .white;l.font = .preferredFont(forTextStyle:.caption1)}
        let prefs=UIStackView(arrangedSubviews:[al,auto,hl,haptic]);prefs.spacing=4;prefs.distribution = .equalSpacing
        power.setTitle(t("Włącz podgląd","Включить камеру"),for:.normal);power.addAction(UIAction{[weak self]_ in self?.enable()},for:.touchUpInside)
        let actions=UIStackView(arrangedSubviews:[lens,record,save]);actions.distribution = .fillEqually
        let trash=UIButton(type:.system);trash.setTitle(t("Usuń ostatni klip","Удалить последний клип"),for:.normal)
        trash.addAction(UIAction{[weak self]_ in guard let self,let url=self.last,self.state=="ready" else{return}
            let q=UIAlertController(title:self.t("Usunąć ten klip?","Удалить этот клип?"),message:nil,preferredStyle:.alert)
            q.addAction(UIAlertAction(title:self.t("Nie","Нет"),style:.cancel));q.addAction(UIAlertAction(title:self.t("Usuń","Удалить"),style:.destructive){[weak self]_ in
                guard let self else{return};do{try FileManager.default.removeItem(at:url);self.last=self.newest();self.play.isEnabled=self.last != nil}catch{self.label.text=self.t("Nie usunięto klipu.","Не удалось удалить клип.")}
            });self.present(q,animated:true)
        },for:.touchUpInside)
        var rows: [UIView] = [close,power,stage,label,prefs,actions,play,trash]
#if PULSE_CAMERA_SHARED_AUDIO
        sound.isOn = false
        sound.accessibilityLabel = t("Dźwięk w filmie", "Записывать звук в клип")
        let soundLabel = UILabel()
        soundLabel.text = sound.accessibilityLabel
        soundLabel.textColor = .white
        soundLabel.adjustsFontSizeToFitWidth = true
        let micRow = UIStackView(arrangedSubviews: [soundLabel, sound])
        micRow.spacing = 6
        micRow.alignment = .center
        sound.addAction(UIAction { [weak self] _ in self?.changeClipSound() }, for: .valueChanged)
        voiceButton.setTitle(t("Powiedz polecenie","Скажи команду"), for: .normal)
        voiceButton.addAction(UIAction { [weak self] _ in self?.startVoice() }, for: .touchUpInside)
        rows.insert(micRow, at: 5)
        rows.insert(voiceButton, at: 6)
        NotificationCenter.default.addObserver(self, selector: #selector(didEnterBackground(_:)),
                                               name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(willResignActive(_:)),
                                               name: UIApplication.willResignActiveNotification, object: nil)
        engine.voiceState = { [weak self] code in DispatchQueue.main.async {
            guard let self, !self.closed, self.view.window != nil else { return }
            self.voiceActive = ["listening","processing"].contains(code)
            self.voiceButton.setTitle(self.voiceActive ? self.t("Przerwij nasłuch","Прекратить слушать") :
                                      self.t("Powiedz polecenie","Скажи команду"), for: .normal)
            switch code {
            case "listening": self.label.text = self.t("Słucham lokalnie…","Слушаю локально…")
            case "processing": self.label.text = self.t("Rozpoznaję…","Распознаю…")
            case "wait-audio": self.label.text = self.t("Poczekaj na pierwszy dźwięk i spróbuj ponownie.",
                                                       "Дождись звука в этом фрагменте и повтори.")
            case "unavailable": self.label.text = self.t("Polecenie nie zostało wykonane. Użyj przycisku.",
                                                       "Команда не выполнена. Доступна кнопка записи.")
            default: break
            }
        }}
#endif
        let all=UIStackView(arrangedSubviews:rows);all.axis = .vertical;all.spacing=8;all.translatesAutoresizingMaskIntoConstraints=false;view.addSubview(all);let safe=view.safeAreaLayoutGuide;NSLayoutConstraint.activate([all.leadingAnchor.constraint(equalTo:safe.leadingAnchor,constant:8),all.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-8),all.topAnchor.constraint(equalTo:safe.topAnchor),all.bottomAnchor.constraint(equalTo:safe.bottomAnchor)])
        engine.picture={ [weak self] frame,_ in DispatchQueue.main.async{guard let self,!self.closed else{return};self.image.image=frame}}
        engine.guide={ [weak self] mask,_ in DispatchQueue.main.async{self?.contour.image=mask?.withRenderingMode(.alwaysTemplate);self?.contour.tintColor = .red}}
        engine.hint={ [weak self] value,first in DispatchQueue.main.async{guard let self,!self.closed,self.state=="paused" else{return}
            self.contour.tintColor=value=="match" ? .green:.red
#if PULSE_CAMERA_SHARED_AUDIO
            if self.voiceActive { return }
#endif
            let hints=["camera":self.t("Najpierw ustaw tło/kamerę.","Сначала совмести фон и положение камеры."),"manual":self.t("Brak pewnego pomiaru: wznów tylko ręcznie.","Нет надёжного измерения. Продолжи вручную."),"left":self.t("W lewo w kadrze.","Левее в кадре."),"right":self.t("W prawo w kadrze.","Правее в кадре."),"up":self.t("Wyżej w kadrze.","Выше в кадре."),"down":self.t("Niżej w kadrze.","Ниже в кадре."),"pose":self.t("Dopasuj barki, łokcie i biodra.","Совмести плечи, локти и бёдра."),"candidate":self.t("Nie ruszaj się.","Сохраняй положение."),"match":self.t("Kadr i pozycja są zbliżone.","Кадр и положение близки.")]
            self.label.text=hints[value];self.label.textColor=value=="match" ? .green:.white
            if first && self.haptic.isOn{UINotificationFeedbackGenerator().notificationOccurred(.success)}
        }}
        engine.saved={ [weak self] url,_ in DispatchQueue.main.async{self?.last=url}}
        engine.notify={ [weak self] v,_ in DispatchQueue.main.async{guard let self,!self.closed else{return};self.render(v)}}
        // Only explicitly saved movies (not unfinished takes); excluded from device backups.
        if let root=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask).first?.appendingPathComponent("PulseCamera"),
           let urls=try? FileManager.default.contentsOfDirectory(at:root,includingPropertiesForKeys:[.contentModificationDateKey]){
            for f in urls where f.lastPathComponent.hasSuffix(".partial.mp4"){try? FileManager.default.removeItem(at:f)}
            last=urls.filter{$0.lastPathComponent.hasPrefix("Pulse-") && $0.pathExtension=="mp4"}.max{((try? $0.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate) ?? .distantPast) < ((try? $1.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate) ?? .distantPast)}
        }
        render("waiting")
    }
    private func newest()->URL?{
        guard let dir=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask).first?.appendingPathComponent("PulseCamera"),let files=try? FileManager.default.contentsOfDirectory(at:dir,includingPropertiesForKeys:[.contentModificationDateKey]) else{return nil}
        func date(_ u:URL)->Date{(try? u.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate) ?? .distantPast}
        return files.filter{$0.lastPathComponent.hasPrefix("Pulse-") && $0.pathExtension=="mp4"}.max{date($0)<date($1)}
    }
    override func viewDidAppear(_ animated:Bool){super.viewDidAppear(animated);if requested && state=="ready"{power.isHidden=false}}
    private func enable(){guard !closed else{return};requested=true;power.isHidden=true
        AVCaptureDevice.requestAccess(for:.video){[weak self] ok in DispatchQueue.main.async{guard let self,!self.closed,self.view.window != nil else{return};if ok{self.engine.configure(.back)}else{self.render("denied")}}}
    }
    override func viewWillDisappear(_ animated:Bool){super.viewWillDisappear(animated);if isBeingDismissed || presentingViewController?.isBeingDismissed==true{closed=true;engine.close()}}
    deinit{NotificationCenter.default.removeObserver(self);engine.close()}
#if PULSE_CAMERA_SHARED_AUDIO
    @objc private func didEnterBackground(_ notification: Notification) {
        engine.suspendForBackground()
    }
    @objc private func willResignActive(_ notification: Notification) {
        engine.suspendForBackground(onlyWhenCapturing: true)
    }
    private func startVoice() {
        guard !closed, !micPrompt, view.window != nil, UIApplication.shared.applicationState == .active,
              ["ready","recording","paused"].contains(state) else { return }
        if SFSpeechRecognizer.authorizationStatus() == .notDetermined && state == "ready" {
            micPrompt = true
            SFSpeechRecognizer.requestAuthorization { [weak self] _ in DispatchQueue.main.async {
                guard let self, !self.closed else { return }
                self.micPrompt = false
                self.label.text = self.t("Naciśnij ponownie, jeśli chcesz użyć polecenia.",
                                         "Нажми ещё раз, если хочешь дать команду.")
            }}
            return
        }
        if AVAudioApplication.shared.recordPermission == .undetermined && state == "ready" {
            askMic()
            return
        }
        // Never open system permission dialogs in the middle of a take.
        engine.speak(polish: pl)
    }
    private func askMic() {
        guard !micPrompt else { return }
        micPrompt = true
        AVAudioApplication.requestRecordPermission { [weak self] ok in DispatchQueue.main.async {
            guard let self, !self.closed else { return }
            self.micPrompt = false
            self.label.text = ok ? self.t("Jeśli chcesz użyć mikrofonu, naciśnij ponownie.",
                                          "Чтобы использовать микрофон, нажми ещё раз.") :
                self.t("Mikrofon niedostępny. Nagraj bez dźwięku.", "Микрофон недоступен. Можно снять без звука.")
        }}
    }
    private func changeClipSound() {
        guard !closed, !micPrompt, state == "ready", UIApplication.shared.applicationState == .active else {
            sound.isOn = false
            return
        }
        if sound.isOn && AVAudioApplication.shared.recordPermission != .granted {
            sound.isOn = false
            engine.prefersClipAudio(false)
            if AVAudioApplication.shared.recordPermission == .undetermined { askMic() }
            else { label.text = t("Mikrofon niedostępny. Nagraj bez dźwięku.", "Микрофон недоступен. Можно снять без звука.") }
            return
        }
        engine.prefersClipAudio(sound.isOn)
    }
#endif
    private func render(_ v:String){if ["front","back","saved"].contains(v){state="ready"}else if v != "no-lens"{state=v}
#if PULSE_CAMERA_SHARED_AUDIO
        if ["saved", "saved-off", "error", "audio-error", "waiting"].contains(v) { sound.isOn = false }
        if v == "saved-off" { state = "waiting" }
        if v == "audio-error" { state = "ready" }
        if v == "audio-resume-error" { state = "paused"; auto.isOn = false }
        sound.isEnabled = state == "ready"
        voiceButton.isEnabled = ["ready","recording","paused"].contains(state)
#endif
        label.textColor = .white;auto.isEnabled=state=="paused";if state != "paused"{auto.isOn=false};power.isHidden = state != "waiting" && state != "error" && state != "denied"
        record.isEnabled=["ready","recording","paused"].contains(state);lens.isEnabled=state=="ready" || state=="error";save.isEnabled=["recording","paused"].contains(state);play.isEnabled=last != nil && state=="ready"
        record.setTitle(state=="recording" ? t("Pauza","Пауза") : state=="paused" ? t("Wznów","Продолжить"):t("Nagrywaj","Запись"),for:.normal)
        label.text=["audio-error":t("Nie udało się bezpiecznie zapisać dźwięku. Nowy klip nie został zapisany.","Не удалось надёжно записать звук. Новый клип не сохранён."),"audio-resume-error":t("Mikrofon niedostępny. Możesz zapisać nagraną część.","Микрофон недоступен. Можно сохранить уже снятую часть."),"paused":t("Na żywo. Dopasuj obraz do czerwonych krawędzi. Wznów ręcznie.","Живая камера. Совмести кадр с красным контуром и продолжи вручную."),"saved":t("Zapisano jeden prywatny plik MP4.","Один MP4 сохранён в Pulse."),"saved-off":t("Plik zapisany. Aby nagrać dalej, włącz podgląd.","Клип сохранён. Чтобы снять ещё, включи предпросмотр."),"denied":t("Brak dostępu do aparatu.","Нет разрешения на камеру."),"error":t("Błąd kamery. Nagranie nie zostało zapisane.","Ошибка камеры. Клип не сохранён."),"no-lens":t("Ta kamera nie jest dostępna.","Этот объектив недоступен."),"front":t("Kamera przednia.","Передняя камера."),"back":t("Kamera tylna.","Задняя камера."),"waiting":t("Prośba o dostęp do aparatu…","Запрос доступа к камере…"),"recording":t("Nagrywanie","Запись"),"saving":t("Zapisywanie","Сохранение")][v]
    }
}
