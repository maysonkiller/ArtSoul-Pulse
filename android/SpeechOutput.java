package app.artsoul.pulse.preview;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.Locale;
import java.util.function.BiConsumer;

/** One utterance at a time. Completion comes from the speech engine, not a guessed delay. */
final class SpeechOutput {
    private final Activity host;
    private final BiConsumer<String, Boolean> result;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private TextToSpeech engine;
    private boolean ready;
    private String pendingId, pendingText;
    private int sequence;
    private Locale language;

    SpeechOutput(Activity host, BiConsumer<String, Boolean> result) {
        this.host = host;
        this.result = result;
    }

    void speak(String text, String id, Locale locale) {
        stop();
        if (id == null || id.length() > 128) return;
        if (text == null || text.trim().isEmpty() || text.length() > 1000) {
            result.accept(id, false);
            return;
        }
        language = locale;
        pendingId = id;
        pendingText = text;
        final int request = ++sequence;
        ui.postDelayed(() -> { if (sequence == request && pendingId != null) stop(); }, 60000);
        try {
            if (engine == null) engine = new TextToSpeech(host, status -> ui.post(() -> init(status)));
            else if (ready) play();
        } catch (RuntimeException unavailable) {
            finish(false);
        }
    }

    private void init(int status) {
        if (engine == null) return;
        try {
            if (status == TextToSpeech.SUCCESS) {
                engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String s) {}
                    @Override public void onError(String s) { dispatch(s, false); }
                    @Override public void onDone(String s) { dispatch(s, true); }
                    @Override public void onStop(String s, boolean interrupted) { dispatch(s, false); }
                });
                ready = true;
                if (pendingId != null) play();
                return;
            }
        } catch (RuntimeException unavailable) { /* Report below. */ }
        close();
    }

    private void dispatch(String s, boolean ok) {
        ui.post(() -> { if (Integer.toString(sequence).equals(s)) finish(ok); });
    }

    private void play() {
        if (engine.setLanguage(language) < 0 || engine.speak(pendingText, TextToSpeech.QUEUE_FLUSH, null,
                Integer.toString(sequence)) != TextToSpeech.SUCCESS) finish(false);
    }

    private void finish(boolean ok) {
        String id = pendingId;
        pendingId = pendingText = null;
        if (id != null) result.accept(id, ok);
    }

    void stop() {
        if (ready) {
            try { engine.stop(); } catch (RuntimeException ignored) {}
        }
        finish(false);
    }

    void close() {
        stop();
        ready = false;
        if (engine != null) engine.shutdown();
        engine = null;
    }
}
