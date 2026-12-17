package app.artsoul.pulse.preview;

import android.app.Activity;
import android.Manifest;
import android.app.AlertDialog;
import android.provider.AlarmClock;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.Map;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Insets;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.provider.ContactsContract;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicReference;

import org.json.JSONObject;
import app.artsoul.pulse.preview.DeviceCapabilities.Microphone;

/** Only local packaged files load in this WebView, in either build variant. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private enum Request { PHONE, VOICE, FILE, PERMISSION, BACKGROUND_PERMISSION }
    private static final String POLICY = "default-src 'self'; base-uri 'none'; form-action 'none'; "
            + "object-src 'none'; frame-src 'none'; frame-ancestors 'none'; "
            + "img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; "
            + "worker-src blob:; script-src 'self' 'wasm-unsafe-eval'";
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG
            | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private final AtomicReference<String> shared = new AtomicReference<>("");
    private final ExternalHandoff handoff = new ExternalHandoff();
    private final Runnable expireHandoff = handoff::clear;
    private WebView web;
    private CancellationSignal challenge;
    private volatile boolean foreground;
    private boolean ready;
    private volatile boolean unlocked;
    private long verifiedWhilePaused;
    private long pickingSince;
    private SpeechOutput speech;
    private SpeechInput microphone;
    private NativeLanguage language;
    private static final class Dictation {
        final NativeLanguage language;
        final String id; // Only listenTurn opts in to tagged results.
        Dictation(NativeLanguage language, String id) {
            this.language = language;
            this.id = id;
        }
    }
    private Dictation dictation;
    private OptionalConnections connections;
    private MediaListeningService.Session backgroundRequest;
    private DeviceCapabilities device;
    private volatile Request current;
    private int sequence, pendingCode;
    private boolean returned;
    private String answer = "";
    private SelectedFiles files;
    private volatile AlertDialog review;
    private boolean active() {
        return unlocked && foreground && !isDestroyed() && !isFinishing();
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        language = NativeLanguage.read(this);
        device = new DeviceCapabilities(this);
        MediaListeningService.available(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);
        getWindow().setDecorFitsSystemWindows(false);
        FrameLayout root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets padding = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
            return WindowInsets.CONSUMED;
        });
        CaptureProvider.purge(this);
        web = new WebView(this);
        web.setBackgroundColor(0xff0a0c11);
        web.setVisibility(View.INVISIBLE);
        web.setSaveEnabled(false);
        web.setFilterTouchesWhenObscured(true);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebView.setWebContentsDebuggingEnabled(false);
        CookieManager.getInstance().setAcceptCookie(false);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new Chrome());
        speech = new SpeechOutput(this, (id, ok) -> {
            if (active()) event("pulse-spoken", "{id:" + JSONObject.quote(id) + ",ok:" + ok + "}");
        });
        microphone = new SpeechInput(this, (text, error) -> {
            if (dictation == null || !mayAct()) { dictation = null; return; }
            if (text == null && micPermission()) begin(Request.VOICE, SpeechInput.request(dictation.language));
            else if (text == null) finishDictation("", "denied");
            else finishDictation(text, error);
        });
        web.addJavascriptInterface(new PhoneBridge(), "PulseAndroid");
        web.addJavascriptInterface(new HandoffBridge(), "PulseHandoff");
        connections = new OptionalConnections(this, web, this::active, this::clearIncoming);
        root.addView(web);
        setContentView(root);
        if (saved == null) acceptIncoming(getIntent());
        setIntent(new Intent());
    }

    private void clearIncoming() {
        shared.set("");
        web.removeCallbacks(expireHandoff);
        handoff.clear();
    }

    private void acceptIncoming(Intent request) {
        if (request == null || (request.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        if (Intent.ACTION_VIEW.equals(request.getAction())) {
            clearIncoming();
            if (request.getType() != null || current != null || review != null) return;
            // The Connected browser return only brings Pulse to the foreground.
            // It is not a command, callback, or proof of a successful sign-in.
            if (handoff.offer(request.getDataString(), SystemClock.elapsedRealtime(), ZonedDateTime.now())) {
                web.postDelayed(expireHandoff, ExternalHandoff.TTL_MS);
                signalHandoff();
            }
        } else if (Intent.ACTION_SEND.equals(request.getAction())) {
            clearIncoming();
            acceptShare(request);
        }
    }

    private void acceptShare(Intent request) {
        if (!Intent.ACTION_SEND.equals(request.getAction()) || !"text/plain".equals(request.getType())) return;
        try {
            String text = request.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null || text.trim().isEmpty() || text.length() > 8192) {
                toast(language.text(R.string.share_too_long));
                return;
            }
            shared.set(text);
            if (unlocked && ready) signalShare();
        } catch (RuntimeException invalid) {
            toast(language.text(R.string.share_invalid));
        }
    }

    @Override protected void onNewIntent(Intent request) {
        super.onNewIntent(request);
        acceptIncoming(request);
        setIntent(new Intent());
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        device.onResume();
        MediaListeningService.available(this);
        MediaListeningService.observer = state -> {
            if (active() && ready) event("pulse-background", state);
        };
        if (verifiedWhilePaused != 0 && SystemClock.elapsedRealtime() - verifiedWhilePaused < 5000) {
            unlocked = true;
        }
        verifiedWhilePaused = 0;
        if (unlocked) showApp();
        else if (challenge == null) verifyOwner();
    }

    private void verifyOwner() {
        if (getSystemService(BiometricManager.class).canAuthenticate(AUTH) != BiometricManager.BIOMETRIC_SUCCESS) {
            toast(language.text(R.string.secure_device));
            finishAndRemoveTask();
            return;
        }
        challenge = new CancellationSignal();
        new BiometricPrompt.Builder(this).setTitle(language.text(R.string.open_pulse))
            .setSubtitle(language.text(R.string.verify_owner))
            .setAllowedAuthenticators(AUTH).build()
            .authenticate(challenge, getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    if (isFinishing() || isDestroyed()) return;
                    challenge = null;
                    // Credential activities may complete before this Activity resumes.
                    if (foreground) {
                        unlocked = true;
                        showApp();
                    } else verifiedWhilePaused = SystemClock.elapsedRealtime();
                }
                @Override public void onAuthenticationError(int code, CharSequence error) {
                    challenge = null;
                    if (!isDestroyed()) finishAndRemoveTask();
                }
            });
    }

    private void showApp() {
        if (pickingSince != 0 && SystemClock.elapsedRealtime() - pickingSince >= 60000) lockPage();
        web.setVisibility(View.VISIBLE);
        if (!ready) {
            ready = true;
            web.loadUrl(HOME);
        } else {
            if (current != null) {
                if (returned) clearPending(true);
                else lockPage();
            }
            if (!shared.get().isEmpty()) signalShare();
            event("pulse-background", MediaListeningService.state());
        }
        connections.resume();
        signalHandoff();
    }

    private void signalHandoff() {
        if (ready && mayAct() && handoff.available(SystemClock.elapsedRealtime()))
            web.evaluateJavascript("window.dispatchEvent(new Event('pulse-handoff'))", null);
    }

    private void signalShare() {
        web.evaluateJavascript("window.dispatchEvent(new Event('gala-shared'))", null);
    }

    private void lockPage() {
        clearPending(false);
        CaptureProvider.purge(this);
        web.evaluateJavascript("window.dispatchEvent(new Event('gala-lock'))", null);
    }

    @Override protected void onPause() {
        foreground = false;
        MediaListeningService.observer = null;
        connections.pause();
        web.setVisibility(View.INVISIBLE);
        microphone.stop();
        if (current != Request.PERMISSION && current != Request.VOICE) dictation = null;
        speech.stop();
        if (review != null) review.dismiss();
        if (unlocked) {
            unlocked = false;
            handoff.clear();
            if (current == null) lockPage();
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (challenge != null) challenge.cancel();
        clearIncoming();
        clearPending(false);
        microphone.stop();
        speech.close();
        connections.close();
        CaptureProvider.purge(this);
        web.removeJavascriptInterface("PulseAndroid");
        web.removeJavascriptInterface("PulseHandoff");
        ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    public final class HandoffBridge {
        @JavascriptInterface public String take() {
            return mayAct() ? handoff.take(SystemClock.elapsedRealtime(), ZonedDateTime.now()) : "";
        }
    }

    public final class PhoneBridge {
        @JavascriptInterface public String takeSharedText() {
            return unlocked ? shared.getAndSet("") : "";
        }

        @JavascriptInterface public String deviceLocale() {
            return NativeLanguage.deviceLocale(MainActivity.this);
        }

        @JavascriptInterface public String capabilities() {
            return mayAct() ? device.snapshot() : "{}";
        }

        @JavascriptInterface public void openSettings() {
            runOnUiThread(() -> {
                if (!mayAct()) return;
                Intent settings = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null));
                try { startActivity(settings); }
                catch (RuntimeException missing) { toast(language.text(R.string.settings_unavailable)); }
            });
        }

        @JavascriptInterface public void setLanguage(String code) {
            runOnUiThread(() -> {
                if (!active() || language.code.equals(code) || !("ru".equals(code) || "en".equals(code))) return;
                if (MediaListeningService.running()) MediaListeningService.stop("stopped");
                language = NativeLanguage.save(MainActivity.this, code);
            });
        }

        @JavascriptInterface public String backgroundState() { return MediaListeningService.state(); }

        @JavascriptInterface public void startBackground(String name, int minutes) {
            runOnUiThread(() -> prepareBackground(name, minutes));
        }

        @JavascriptInterface public void stopBackground() {
            runOnUiThread(() -> {
                backgroundRequest = null;
                MediaListeningService.stop("stopped");
            });
        }

        @JavascriptInterface public boolean media(String command) {
            // AudioManager calls are binder operations. Do not block the UI thread waiting for WebView.
            return foreground && unlocked && review == null && current == null
                && MediaListeningService.unlocked(MainActivity.this)
                && MediaKeys.send(MainActivity.this, command);
        }

        @JavascriptInterface public void openApp(String label) {
            runOnUiThread(() -> reviewApp(label));
        }

        @JavascriptInterface public boolean launchKnown(String kind) {
            KnownLaunch app = KnownLaunch.parse(kind);
            if (app == null) return false;
            try {
                if (!mayAct()) return false;
                Intent intent = app.resolve(getApplicationContext());
                if (intent == null || !mayAct()) return false;
                // This synchronous bridge runs on a WebView thread. Use a NEW_TASK
                // handoff from the application context without waiting on the UI.
                getApplicationContext().startActivity(intent);
                return true;
            } catch (RuntimeException unavailable) { return false; }
        }

        @JavascriptInterface public void openMusic(String kind, String query) {
            runOnUiThread(() -> openMusicSearch(kind, query));
        }

        @JavascriptInterface public void pickPhone() {
            runOnUiThread(() -> begin(Request.PHONE, DeviceCapabilities.phonePicker()));
        }

        @JavascriptInterface public void listen() {
            runOnUiThread(() -> listenOnce(null, false));
        }

        @JavascriptInterface public void listenDevice() {
            runOnUiThread(() -> listenOnce(null, true));
        }

        @JavascriptInterface public void listenTurn(String id, boolean deviceLocale) {
            if (id == null || !id.matches("[A-Za-z0-9._:-]{1,64}")) return;
            runOnUiThread(() -> listenOnce(id, deviceLocale));
        }

        @JavascriptInterface public void stopListening() {
            runOnUiThread(() -> {
                microphone.stop();
                dictation = null;
                if (current == Request.VOICE || current == Request.PERMISSION) {
                    int code = pendingCode;
                    boolean external = current == Request.VOICE;
                    clearPending(false);
                    if (external) try { finishActivity(code); } catch (RuntimeException ignored) {}
                    if (!foreground) lockPage();
                }
            });
        }

        @JavascriptInterface public void speak(String text, String id) {
            runOnUiThread(() -> { if (active()) speech.speak(text, id, language.locale); });
        }

        @JavascriptInterface public void stopSpeaking() {
            runOnUiThread(() -> { if (!isDestroyed()) speech.stop(); });
        }

        @JavascriptInterface public void setAlarm(int hour, int minute, long instant) {
            runOnUiThread(() -> reviewAlarm(hour, minute, instant));
        }

        @JavascriptInterface public void showAlarms() {
            runOnUiThread(() -> openClock(new Intent(AlarmClock.ACTION_SHOW_ALARMS)));
        }
    }

    private boolean mayAct() {
        return active() && current == null && review == null && MediaListeningService.unlocked(this);
    }

    private void listenOnce(String id, boolean deviceLocale) {
        if (!mayAct()) return;
        if (MediaListeningService.running()) MediaListeningService.stop("foreground");
        speech.stop();
        microphone.stop();
        // Keep this turn's locale through both the permission prompt and a service fallback.
        NativeLanguage turn = deviceLocale ? language.forDeviceDictation(this) : language;
        dictation = new Dictation(turn, id);
        voiceProgress(dictation, "starting", "");
        Microphone access = device.microphone();
        if (access == Microphone.MISSING || access == Microphone.UNKNOWN) {
            finishDictation("", "unavailable");
        } else if (access == Microphone.BLOCKED) {
            finishDictation("", "denied");
        } else if (!microphone.available() && access != Microphone.RETRY) {
            // A system dictation activity can use its own microphone grant.
            // Never launch it as a way around a refusal in Pulse.
            begin(Request.VOICE, SpeechInput.request(turn));
        } else if (access == Microphone.GRANTED) {
            startDictation(dictation);
        } else if (access.canAsk()) {
            begin(Request.PERMISSION, null);
        }
    }

    private void startDictation(Dictation turn) {
        microphone.start(turn.language, turn.id == null ? null :
            (phase, text) -> voiceProgress(turn, phase, text));
    }

    private void voiceProgress(Dictation turn, String phase, String text) {
        if (turn != dictation || turn.id == null || !mayAct()) return;
        event("pulse-voice-progress", "{id:" + JSONObject.quote(turn.id)
            + ",phase:" + JSONObject.quote(phase) + ",text:" + JSONObject.quote(text) + "}");
    }

    private void finishDictation(String text, String error) {
        Dictation turn = dictation;
        dictation = null;
        if (turn == null || !mayAct()) return;
        // Encode identity before enqueueing script execution. A later turn may
        // have started by the time the WebView receives this result.
        String detail = JSONObject.quote(text);
        if (turn.id != null) detail = "{id:" + JSONObject.quote(turn.id) + ",text:" + detail
            + (error == null ? "" : ",error:" + JSONObject.quote(error)) + "}";
        else if (error != null) toast(language.text("denied".equals(error) ? R.string.mic_denied : R.string.mic_fallback));
        event("pulse-voice", detail);
    }

    private void prepareBackground(String name, int minutes) {
        if (!mayAct()) return;
        if (MediaListeningService.running()) {
            toast(language.text(R.string.background_active));
            return;
        }
        if (!MediaListeningService.available(this)) {
            MediaListeningService.stop("unsupported");
            toast(language.text(R.string.background_unavailable));
            return;
        }
        MediaListeningService.Session request;
        try { request = new MediaListeningService.Session(name, minutes); }
        catch (IllegalArgumentException invalid) {
            toast(language.text(R.string.background_invalid));
            return;
        }
        Microphone access = device.microphone();
        if (access != Microphone.GRANTED && !access.canAsk()) {
            MediaListeningService.stop("microphone");
            toast(language.text(R.string.mic_denied));
            return;
        }
        if (access.canAsk() || needsNotifications()) {
            backgroundRequest = request;
            begin(Request.BACKGROUND_PERMISSION, null);
        } else reviewBackground(request);
    }

    private void reviewBackground(MediaListeningService.Session request) {
        if (!mayAct()) return;
        if (!micPermission()) {
            MediaListeningService.stop("microphone");
            toast(language.text(R.string.mic_denied));
            return;
        }
        try {
            if (!MediaListeningService.notifications(this, language)) {
                MediaListeningService.stop("notifications");
                toast(language.text(R.string.background_notifications));
                return;
            }
        } catch (RuntimeException unavailable) {
            MediaListeningService.stop("error");
            toast(language.text(R.string.background_unready));
            return;
        }
        showReview(new AlertDialog.Builder(this)
            .setTitle(language.text(R.string.background_title))
            .setMessage(language.text(R.string.background_review, request.minutes, request.name))
            .setNegativeButton(language.text(R.string.cancel), (dialog, button) -> MediaListeningService.stop("cancelled"))
            .setOnCancelListener(dialog -> MediaListeningService.stop("cancelled"))
            .setPositiveButton(language.text(R.string.background_confirm), (dialog, button) -> {
                if (!active() || !micPermission() || !MediaListeningService.unlocked(this)) return;
                microphone.stop();
                dictation = null;
                speech.stop();
                MediaListeningService.start(this, request);
            }).create());
    }

    private void reviewApp(String label) {
        if (!mayAct()) return;
        try {
            LauncherApp app = LauncherApp.resolve(this, label);
            if (app == null) { toast(language.text(R.string.app_missing)); return; }
            showReview(new AlertDialog.Builder(this)
                .setTitle(language.text(R.string.app_review))
                .setMessage(app.label + "\n" + app.component.getPackageName())
                .setNegativeButton(language.text(R.string.cancel), null)
                .setPositiveButton(language.text(R.string.open), (dialog, button) -> {
                    if (!active() || !MediaListeningService.unlocked(this)) return;
                    try {
                        LauncherApp verified = LauncherApp.resolve(this, label);
                        if (verified == null || !app.component.equals(verified.component)) {
                            toast(language.text(R.string.app_missing));
                            return;
                        }
                        startActivity(verified.launch());
                    } catch (RuntimeException missing) { toast(language.text(R.string.app_missing)); }
                }).create());
        } catch (IllegalArgumentException ambiguous) { toast(language.text(R.string.app_ambiguous)); }
        catch (RuntimeException missing) { toast(language.text(R.string.app_missing)); }
    }

    // Only the foreground UI's explicit hands-free session calls this method.
    // The background service has no app-opening or navigation capability.
    private void openMusicSearch(String kind, String query) {
        if (!mayAct() || query == null || query.length() > 400 ||
                query.codePointCount(0, query.length()) > 200 ||
                query.matches("(?s).*[\\p{Cc}\\p{Cf}\\p{Cs}].*")) return;
        String home, search;
        if ("music".equals(kind)) { home = "https://music.youtube.com/"; search = "search?q="; }
        else if ("youtube".equals(kind)) { home = "https://www.youtube.com/"; search = "results?search_query="; }
        else if ("apple".equals(kind)) { home = "https://music.apple.com/"; search = "search?term="; }
        else return;
        String text = query.trim();
        Uri uri = Uri.parse(home + (text.isEmpty() ? "" : search + Uri.encode(text)));
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (RuntimeException missing) { toast(language.text(R.string.link_failed)); }
    }

    private void openClock(Intent intent) {
        if (!active()) return;
        try {
            startActivity(intent);
        } catch (RuntimeException missing) {
            toast(language.text(R.string.clock_unavailable));
        }
    }

    private void reviewAlarm(int h, int m, long instant) {
        if (!active() || current != null || review != null) return;
        ZonedDateTime now = ZonedDateTime.now();
        if (!ClockTarget.accepts(h, m, instant, now)) {
            toast(language.text(R.string.clock_changed));
            return;
        }
        String label = java.time.Instant.ofEpochMilli(instant).atZone(now.getZone())
            .format(DateTimeFormatter.ofPattern("en".equals(language.code) ? "MMM d, HH:mm" : "d MMMM, HH:mm", language.locale));
        // Some handlers enable an alarm as soon as the intent is received, even with EXTRA_SKIP_UI=false.
        showReview(new AlertDialog.Builder(this).setTitle(language.text(R.string.alarm_title, label))
            .setMessage(language.text(R.string.alarm_body))
            .setNegativeButton(language.text(R.string.cancel), null)
            .setPositiveButton(language.text(R.string.alarm_confirm), (dialog, button) -> {
                if (!active() || !ClockTarget.accepts(h, m, instant, ZonedDateTime.now())) {
                    toast(language.text(R.string.clock_changed));
                    return;
                }
                openClock(new Intent(AlarmClock.ACTION_SET_ALARM)
                    .putExtra(AlarmClock.EXTRA_HOUR, h).putExtra(AlarmClock.EXTRA_MINUTES, m)
                    .putExtra(AlarmClock.EXTRA_MESSAGE, "ArtSoul Pulse")
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, false));
            }).create());
    }

    private void showReview(AlertDialog dialog) {
        review = dialog;
        review.setOnDismissListener(closed -> {
            if (review == closed) review = null;
        });
        review.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 31) review.getWindow().setHideOverlayWindows(true);
        review.show();
        review.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        web.postDelayed(() -> { if (review == dialog) review.dismiss(); }, 60000);
    }

    private void event(String name, String detail) {
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('" + name
            + "',{detail:" + detail + "}))", null);
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (!active() || current != null || review != null) return false;
            try {
                files = new SelectedFiles(MainActivity.this, cb, params);
                begin(Request.FILE, files.intent());
            } catch (RuntimeException invalid) {
                files = null;
                cb.onReceiveValue(null);
                toast(language.text(R.string.files_unavailable));
            }
            return true;
        }
    }

    private void begin(Request kind, Intent intent) {
        if (!active() || current != null || review != null) return;
        current = kind;
        // A late result from a timed-out picker must never satisfy a subsequent request.
        sequence = sequence % 65534 + 1;
        final int request = pendingCode = sequence;
        pickingSince = SystemClock.elapsedRealtime();
        web.postDelayed(() -> {
            if (!isDestroyed() && pendingCode == request) lockPage();
        }, 60000);
        try {
            if (kind == Request.BACKGROUND_PERMISSION) {
                java.util.ArrayList<String> missing = new java.util.ArrayList<>();
                if (!micPermission()) missing.add(Manifest.permission.RECORD_AUDIO);
                if (needsNotifications()) missing.add(Manifest.permission.POST_NOTIFICATIONS);
                if (missing.isEmpty()) clearPending(true);
                else requestPermissions(missing.toArray(new String[0]), request);
            } else if (kind == Request.PERMISSION) requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, request);
            else startActivityForResult(intent, request);
        } catch (RuntimeException unavailable) {
            if (kind == Request.BACKGROUND_PERMISSION) {
                clearPending(false);
                MediaListeningService.stop("error");
                toast(language.text(R.string.background_unready));
                return;
            }
            if (kind == Request.VOICE || kind == Request.PERMISSION) {
                clearPending(true, "unavailable");
                return;
            }
            clearPending(true);
            toast(kind == Request.PHONE ? language.text(R.string.phone_fallback) : language.text(R.string.files_unavailable));
        }
    }

    private void clearPending(boolean deliver) {
        clearPending(deliver, null);
    }

    private void clearPending(boolean deliver, String voiceError) {
        Request kind = current;
        SelectedFiles selection = files;
        String text = answer;
        current = null;
        files = null;
        pendingCode = 0;
        pickingSince = 0;
        returned = false;
        answer = "";
        if (selection != null) selection.complete(deliver && active());
        if (kind == Request.BACKGROUND_PERMISSION) {
            MediaListeningService.Session request = backgroundRequest;
            backgroundRequest = null;
            if (deliver && active() && request != null) reviewBackground(request);
        } else if (kind == Request.PERMISSION) {
            if (!deliver || !mayAct() || dictation == null) {
                dictation = null;
                return;
            }
            if (voiceError != null) finishDictation("", voiceError);
            else if (!micPermission()) finishDictation("", "denied");
            else if (microphone.available()) startDictation(dictation);
            else begin(Request.VOICE, SpeechInput.request(dictation.language));
        } else if (kind == Request.VOICE) {
            // Closing the system recognizer must also stop the standby loop.
            if (deliver) finishDictation(text, text.isEmpty() ? "unavailable" : voiceError);
            else dictation = null;
        } else if (deliver && active() && kind == Request.PHONE) {
            event("gala-phone", JSONObject.quote(text));
        }
    }

    private boolean micPermission() {
        return device.granted(Manifest.permission.RECORD_AUDIO);
    }

    private boolean needsNotifications() {
        return Build.VERSION.SDK_INT >= 33 && !device.granted(Manifest.permission.POST_NOTIFICATIONS);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if ((current != Request.PERMISSION && current != Request.BACKGROUND_PERMISSION) || code != pendingCode || returned) return;
        device.permissionResult(permissions, results);
        returned = true;
        if (active()) clearPending(true);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (current == null || requestCode != pendingCode || returned) return;
        if (SystemClock.elapsedRealtime() - pickingSince >= 60000) {
            lockPage();
            return;
        }
        returned = true;
        try {
            if (current == Request.FILE) files.receive(resultCode, result);
            else if (resultCode == RESULT_OK && result != null) {
                if (current == Request.PHONE) readPhone(result.getData());
                else if (current == Request.VOICE) answer = SpeechInput.first(
                    result.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS));
            }
        } catch (RuntimeException invalid) {
            toast(language.text(R.string.invalid_result));
        }
        if (active()) clearPending(true);
    }

    private void readPhone(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme())
                || !ContactsContract.AUTHORITY.equals(uri.getAuthority())) return;
        String[] column = {ContactsContract.CommonDataKinds.Phone.NUMBER};
        try (Cursor cursor = getContentResolver().query(uri, column, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String selected = cursor.getString(0);
                if (selected != null && selected.matches("[+0-9(). -]{7,48}")) answer = selected.replace(".", "");
            }
        }
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private static String mime(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js") || name.endsWith(".mjs")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".woff2")) return "font/woff2";
        if (name.endsWith(".webmanifest")) return "application/manifest+json";
        if (name.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private final class LocalClient extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getEncodedPath();
            if ("GET".equals(request.getMethod()) && "https".equals(uri.getScheme())
                    && HOST.equals(uri.getEncodedAuthority()) && path != null
                    && path.matches("/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*")) {
                try {
                    InputStream data = getAssets().open(path.substring(1));
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("Content-Security-Policy", POLICY);
                    headers.put("X-Content-Type-Options", "nosniff");
                    return new WebResourceResponse(mime(path), "UTF-8", 200, "OK", headers, data);
                } catch (IOException missing) { /* Deny missing assets without a network fallback. */ }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!unlocked || !foreground || !request.isForMainFrame() || !request.hasGesture()
                    || request.isRedirect() || !"GET".equals(request.getMethod())) return true;
            String value = request.getUrl().toString();
            try {
                URI parsed = URI.create(value);
                if (value.matches("tel:[+]?[0-9]{7,15}")) {
                    startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse(value)));
                } else if (value.matches("sms:[+]?[0-9]{7,15}")) {
                    startActivity(new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + value.substring(4))));
                } else if (value.length() <= 261 && value.matches("mailto:[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]+[.][A-Za-z]{2,63}")) {
                    startActivity(new Intent(Intent.ACTION_SENDTO, Uri.parse(value)));
                } else if ("https".equals(parsed.getScheme()) && parsed.getHost() != null
                        && !HOST.equals(parsed.getHost()) && parsed.getUserInfo() == null
                        && (parsed.getPort() == -1 || parsed.getPort() == 443)) {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(value))
                        .addCategory(Intent.CATEGORY_BROWSABLE));
                } else toast(language.text(R.string.link_denied));
            } catch (RuntimeException error) {
                toast(language.text(R.string.link_failed));
            }
            return true;
        }
    }
}
