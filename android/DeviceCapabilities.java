package app.artsoul.pulse.preview;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import org.json.JSONException;
import org.json.JSONObject;

/** Read-only snapshot for the local UI. No permission prompts, recordings or contact queries. */
final class DeviceCapabilities {
    private static final String DENIAL = "microphone-denied";
    private final Activity host;
    private final SharedPreferences history;

    DeviceCapabilities(Activity host) {
        this.host = host;
        history = host.getSharedPreferences("pulse-permissions", Context.MODE_PRIVATE);
    }

    enum Microphone {
        MISSING("unavailable"), FIRST("prompt"), GRANTED("granted"), RETRY("denied"), BLOCKED("denied"), UNKNOWN("unknown");
        final String status;
        Microphone(String status) { this.status = status; }
        boolean canAsk() { return this == FIRST || this == RETRY; }

        static Microphone resolve(boolean hardware, boolean granted, boolean denied, boolean rationale) {
            if (!hardware) return MISSING;
            if (granted) return GRANTED;
            if (rationale) return RETRY;
            // Android returns no rationale both before first use and after a permanent refusal.
            return denied ? BLOCKED : FIRST;
        }
    }

    boolean granted(String permission) {
        return host.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    void onResume() {
        // Granting in Settings also resets the denial marker. One-time grants can expire later.
        if (granted(Manifest.permission.RECORD_AUDIO) && history.contains(DENIAL)) {
            history.edit().remove(DENIAL).apply();
        }
    }

    void permissionResult(String[] permissions, int[] results) {
        // An interrupted prompt can return an empty array. It is not a permanent denial.
        for (int i = 0; i < permissions.length && i < results.length; i++) {
            if (Manifest.permission.RECORD_AUDIO.equals(permissions[i])) {
                history.edit().putBoolean(DENIAL, results[i] == PackageManager.PERMISSION_DENIED).apply();
                return;
            }
        }
    }

    Microphone microphone() {
        try {
            return Microphone.resolve(host.getPackageManager().hasSystemFeature(PackageManager.FEATURE_MICROPHONE),
                granted(Manifest.permission.RECORD_AUDIO), history.getBoolean(DENIAL, false),
                host.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO));
        } catch (RuntimeException unavailable) { return Microphone.UNKNOWN; }
    }

    static Intent phonePicker() {
        // Supply the MIME type explicitly so checking for a picker never reads the provider.
        return new Intent(Intent.ACTION_PICK).setDataAndType(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE);
    }

    private boolean handles(Intent intent) {
        return intent.resolveActivity(host.getPackageManager()) != null;
    }

    private boolean available(Intent intent) {
        try { return handles(intent); }
        catch (RuntimeException unavailable) { return false; }
    }

    private String speech(Microphone mic) {
        if (mic == Microphone.MISSING) return "unavailable";
        try {
            return SpeechRecognizer.isRecognitionAvailable(host)
                || handles(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)) ? "granted" : "unavailable";
        } catch (RuntimeException unavailable) { return "unknown"; }
    }

    private String alarm() {
        try {
            if (!granted(Manifest.permission.SET_ALARM)) return "denied";
            return handles(new Intent(AlarmClock.ACTION_SET_ALARM)) ? "granted" : "unavailable";
        } catch (RuntimeException unavailable) { return "unknown"; }
    }

    String snapshot() {
        Microphone mic = microphone();
        try {
            return new JSONObject().put("platform", "android").put("mic", mic.status)
                .put("speech", speech(mic)).put("alarm", alarm())
                .put("call", available(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:"))))
                .put("contacts", available(phonePicker())).put("settings", true).toString();
        } catch (JSONException invalid) { return "{}"; }
    }
}
