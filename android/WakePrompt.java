package app.artsoul.pulse.preview;

import android.content.Context;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

/** Speak only a fixed response using an installed local voice. No recognized phrase goes into TTS. */
final class WakePrompt {
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final NativeLanguage language;
    private Runnable pending;
    private TextToSpeech tts;
    private ToneGenerator tone;
    private boolean ready;
    private int sequence;

    WakePrompt(Context context, NativeLanguage language) {
        this.language = language;
        try {
            tts = new TextToSpeech(context, status -> ui.post(() -> prepare(status)));
        } catch (RuntimeException unavailable) { /* Tone fallback. */ }
    }

    private void prepare(int status) {
        if (tts == null || status != TextToSpeech.SUCCESS) return;
        try {
            for (Voice voice : tts.getVoices()) {
                if (!language.code.equals(voice.getLocale().getLanguage()) || voice.isNetworkConnectionRequired()
                        || voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                if (tts.setVoice(voice) != TextToSpeech.SUCCESS) continue;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) {}
                    @Override public void onError(String id) { ui.post(() -> finish(id)); }
                    @Override public void onDone(String id) { ui.post(() -> finish(id)); }
                });
                ready = true;
                return;
            }
        } catch (RuntimeException unavailable) { /* Tone fallback. */ }
    }

    void signal(Runnable next) {
        pending = next;
        String id = Integer.toString(++sequence);
        try {
            if (ready && tts.speak(language.text(R.string.background_followup), TextToSpeech.QUEUE_FLUSH,
                    null, id) == TextToSpeech.SUCCESS) {
                ui.postDelayed(() -> finish(id), 2500);
                return;
            }
            tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 35);
            tone.startTone(ToneGenerator.TONE_PROP_BEEP, 100);
        } catch (RuntimeException unavailable) { /* The notification also indicates the listening window. */ }
        ui.postDelayed(() -> finish(id), 250);
    }

    private void finish(String id) {
        if (pending == null || !Integer.toString(sequence).equals(id)) return;
        Runnable next = pending;
        pending = null;
        if (tone != null) { tone.release(); tone = null; }
        next.run();
    }

    void close() {
        pending = null;
        ui.removeCallbacksAndMessages(null);
        if (tone != null) tone.release();
        if (tts != null) {
            try { tts.stop(); tts.shutdown(); } catch (RuntimeException ignored) {}
            tts = null;
        }
    }
}
