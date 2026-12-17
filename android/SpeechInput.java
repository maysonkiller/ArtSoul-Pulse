package app.artsoul.pulse.preview;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognizerIntent;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;

import java.util.ArrayList;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

/** Each turn owns its listener. Cancelling makes all later callbacks from that turn inert. */
final class SpeechInput {
    private final Context context;
    private final BiConsumer<String, String> result;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private SpeechRecognizer current;

    SpeechInput(Context context, Consumer<String> result) {
        this(context, (text, error) -> result.accept(text));
    }

    SpeechInput(Context context, BiConsumer<String, String> result) {
        this.context = context;
        this.result = result;
    }

    boolean available() {
        try { return SpeechRecognizer.isRecognitionAvailable(context); }
        catch (RuntimeException unavailable) { return false; }
    }

    static Intent request(NativeLanguage language) {
        return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language.locale.toLanguageTag())
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            .putExtra(RecognizerIntent.EXTRA_PROMPT, language.text(R.string.voice_prompt));
    }

    static String first(ArrayList<String> matches) {
        if (matches == null || matches.isEmpty()) return "";
        String text = matches.get(0);
        return text != null && text.length() <= 4096 ? text : "";
    }

    void start(NativeLanguage language) {
        stop();
        try {
            SpeechRecognizer turn = SpeechRecognizer.createSpeechRecognizer(context);
            current = turn;
            turn.setRecognitionListener(new RecognitionListener() {
                private boolean started;
                @Override public void onReadyForSpeech(Bundle p) { started = true; }
                @Override public void onBeginningOfSpeech() { started = true; }
                @Override public void onRmsChanged(float db) {}
                @Override public void onBufferReceived(byte[] bytes) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partial) {}
                @Override public void onEvent(int type, Bundle event) {}

                @Override public void onResults(Bundle data) {
                    String text = "";
                    try { text = first(data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)); }
                    catch (RuntimeException invalid) { /* Treat a malformed result as no match. */ }
                    finish(turn, text, null);
                }

                @Override public void onError(int code) {
                    // Only switch to a separate recognizer when the service cannot start.
                    // Silence, cancellation or permission errors must never restart the microphone.
                    if (!started && code == SpeechRecognizer.ERROR_CLIENT) finish(turn, null, null);
                    else finish(turn, "", error(code));
                }
            });
            turn.startListening(request(language));
            ui.postDelayed(() -> finish(turn, "", null), 30000);
        } catch (SecurityException denied) {
            stop();
            result.accept("", "denied");
        } catch (RuntimeException unavailable) {
            stop();
            result.accept(null, null);
        }
    }

    static String error(int code) {
        if (code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) return null;
        if (code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) return "denied";
        return "unavailable";
    }

    private void finish(SpeechRecognizer turn, String text, String error) {
        if (turn != current) return;
        stop();
        result.accept(text, error);
    }

    void stop() {
        SpeechRecognizer turn = current;
        current = null;
        if (turn != null) {
            ui.removeCallbacksAndMessages(null);
            try { turn.cancel(); } catch (RuntimeException ignored) {}
            try { turn.destroy(); } catch (RuntimeException ignored) {}
        }
    }
}
