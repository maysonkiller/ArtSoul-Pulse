package app.artsoul.pulse.preview;

import android.speech.SpeechRecognizer;
import app.artsoul.pulse.preview.DeviceCapabilities.Microphone;

/** Host-JVM tests. No Android device, service or permission prompt is needed. */
public final class DeviceCapabilitiesTest {
    private static void check(boolean value, String description) {
        if (!value) throw new AssertionError(description);
    }

    private static void microphone(boolean hardware, boolean granted, boolean denied, boolean rationale,
                                   String expected, boolean canAsk) {
        Microphone mic = Microphone.resolve(hardware, granted, denied, rationale);
        check(mic.status.equals(expected), "mic status " + mic);
        check(mic.canAsk() == canAsk, "permission prompt " + mic);
    }

    public static void main(String[] args) {
        microphone(true, false, false, false, "prompt", true);
        microphone(true, true, false, false, "granted", false);
        microphone(true, true, true, false, "granted", false);
        microphone(true, false, true, true, "denied", true);
        microphone(true, false, true, false, "denied", false);
        microphone(false, true, false, false, "unavailable", false);
        check(!Microphone.UNKNOWN.canAsk(), "permission unknown");
        check("denied".equals(SpeechInput.error(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS)), "mic denied");
        check("unavailable".equals(SpeechInput.error(SpeechRecognizer.ERROR_RECOGNIZER_BUSY)), "service busy");
        check("unavailable".equals(SpeechInput.error(SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE)), "language");
        check(SpeechInput.error(SpeechRecognizer.ERROR_NO_MATCH) == null, "unclear speech");
        check(SpeechInput.error(SpeechRecognizer.ERROR_SPEECH_TIMEOUT) == null, "silence");
        System.out.println("PASS microphone permission decisions and speech errors");
    }
}
