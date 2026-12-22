import AVFoundation
import Speech
import UIKit

@MainActor
enum PulseLabCatalog {
    static func snapshot(_ lang:String)->[String:[String:String]] {
        let hasCamera=AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:.back) != nil || AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:.front) != nil
        let cam=AVCaptureDevice.authorizationStatus(for:.video)
        let rec=SFSpeechRecognizer(locale:Locale(identifier:lang=="ru" ? "ru-RU":"pl-PL"))
        let voice=VoiceAccess.current
        let speech:String = rec?.supportsOnDeviceRecognition != true ? "unsupported" : voice.mic == .granted && voice.speech == .granted ? "device":"permission"
        let alarm=PulsePermission.alarm
        return ["camera":["s":!hasCamera ? "unsupported":cam == .authorized ? "ready": "permission","k":"pulse-camera"],
                "stock":["s":"unsupported","k":"-"],"clock":["s":"unsupported","k":"-"],
                "seven":["s":alarm == .unavailable ? "unsupported":alarm == .granted ? "ready":"permission","k":"-"],
                "listen":["s":speech,"k":"-"]]
    }
}
