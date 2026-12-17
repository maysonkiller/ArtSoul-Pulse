package app.artsoul.pulse.preview;

import android.app.Activity;
import android.Manifest;
import android.content.pm.PackageManager;
import android.app.AlertDialog;
import android.provider.AlarmClock;
import android.speech.RecognizerIntent;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.Locale;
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

/** One offline origin. No INTERNET, READ_CONTACTS, CALL_PHONE or accessibility permissions. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private enum Request { PHONE, VOICE, FILE, PERMISSION }
    private static final String POLICY = "default-src 'self'; base-uri 'none'; form-action 'none'; "
            + "object-src 'none'; frame-src 'none'; frame-ancestors 'none'; "
            + "img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; "
            + "worker-src blob:; script-src 'self' 'wasm-unsafe-eval'";
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG
            | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private final AtomicReference<String> shared = new AtomicReference<>("");
    private WebView web;
    private CancellationSignal challenge;
    private boolean foreground;
    private boolean ready;
    private volatile boolean unlocked;
    private long verifiedWhilePaused;
    private long pickingSince;
    private SpeechOutput speech;
    private SpeechInput microphone;
    private boolean askedForMicrophone;
    private Request current;
    private int sequence, pendingCode;
    private boolean returned;
    private String answer = "";
    private SelectedFiles files;
    private AlertDialog review;
    private boolean active() {
        return unlocked && foreground && !isDestroyed() && !isFinishing();
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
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
        microphone = new SpeechInput(this, text -> {
            if (!active()) return;
            if (text == null) begin(Request.VOICE, SpeechInput.request());
            else event("pulse-voice", JSONObject.quote(text));
        });
        web.addJavascriptInterface(new PhoneBridge(), "PulseAndroid");
        root.addView(web);
        setContentView(root);
        if (saved == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
            acceptShare(getIntent());
        }
        setIntent(new Intent());
    }

    private void acceptShare(Intent request) {
        if (!Intent.ACTION_SEND.equals(request.getAction()) || !"text/plain".equals(request.getType())) return;
        try {
            String text = request.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null || text.trim().isEmpty() || text.length() > 8192) {
                toast("Поделитесь текстом длиной до 8192 символов.");
                return;
            }
            shared.set(text);
            if (unlocked && ready) signalShare();
        } catch (RuntimeException invalid) {
            toast("Не удалось прочитать текст.");
        }
    }

    @Override protected void onNewIntent(Intent request) {
        super.onNewIntent(request);
        acceptShare(request);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (verifiedWhilePaused != 0 && SystemClock.elapsedRealtime() - verifiedWhilePaused < 5000) {
            unlocked = true;
        }
        verifiedWhilePaused = 0;
        if (unlocked) showApp();
        else if (challenge == null) verifyOwner();
    }

    private void verifyOwner() {
        if (getSystemService(BiometricManager.class).canAuthenticate(AUTH) != BiometricManager.BIOMETRIC_SUCCESS) {
            toast("Сначала настройте блокировку экрана Android.");
            finishAndRemoveTask();
            return;
        }
        challenge = new CancellationSignal();
        new BiometricPrompt.Builder(this).setTitle("Открыть Pulse")
            .setSubtitle("Подтвердите личность на этом устройстве")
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
        }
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
        web.setVisibility(View.INVISIBLE);
        microphone.stop();
        speech.stop();
        if (review != null) review.dismiss();
        if (unlocked) {
            unlocked = false;
            if (current == null) lockPage();
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (challenge != null) challenge.cancel();
        shared.set("");
        clearPending(false);
        microphone.stop();
        speech.close();
        CaptureProvider.purge(this);
        web.removeJavascriptInterface("PulseAndroid");
        ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    public final class PhoneBridge {
        @JavascriptInterface public String takeSharedText() {
            return unlocked ? shared.getAndSet("") : "";
        }

        @JavascriptInterface public void pickPhone() {
            runOnUiThread(() -> begin(Request.PHONE, new Intent(Intent.ACTION_PICK,
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI)));
        }

        @JavascriptInterface public void listen() {
            runOnUiThread(() -> {
                if (!active()) return;
                speech.stop();
                if (!microphone.available()) begin(Request.VOICE, SpeechInput.request());
                else if (micPermission()) microphone.start();
                else if (!askedForMicrophone) {
                    askedForMicrophone = true;
                    begin(Request.PERMISSION, null);
                } else {
                    toast("Разрешите микрофон в настройках Pulse или используйте диктовку клавиатуры.");
                    event("pulse-voice", JSONObject.quote(""));
                }
            });
        }

        @JavascriptInterface public void stopListening() {
            runOnUiThread(() -> {
                microphone.stop();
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
            runOnUiThread(() -> { if (active()) speech.speak(text, id); });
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

    private void openClock(Intent intent) {
        if (!active()) return;
        try {
            startActivity(intent);
        } catch (RuntimeException missing) {
            toast("Не удалось открыть «Часы». Задайте время вручную.");
        }
    }

    private void reviewAlarm(int h, int m, long instant) {
        if (!active() || current != null || review != null) return;
        ZonedDateTime now = ZonedDateTime.now();
        if (!ClockTarget.accepts(h, m, instant, now)) {
            toast("Дата или время изменились. Проверьте время в «Часах».");
            return;
        }
        String label = java.time.Instant.ofEpochMilli(instant).atZone(now.getZone())
            .format(DateTimeFormatter.ofPattern("d MMMM, HH:mm", Locale.forLanguageTag("ru-RU")));
        // Some handlers enable an alarm as soon as the intent is received, even with EXTRA_SKIP_UI=false.
        review = new AlertDialog.Builder(this).setTitle("Будильник на " + label)
            .setMessage("«Часы» могут включить будильник сразу. Проверьте дату, звук и состояние будильника в «Часах».")
            .setNegativeButton("Отмена", null)
            .setPositiveButton("Передать в «Часы»", (dialog, button) -> {
                if (!active() || !ClockTarget.accepts(h, m, instant, ZonedDateTime.now())) {
                    toast("Проверьте время заново.");
                    return;
                }
                openClock(new Intent(AlarmClock.ACTION_SET_ALARM)
                    .putExtra(AlarmClock.EXTRA_HOUR, h).putExtra(AlarmClock.EXTRA_MINUTES, m)
                    .putExtra(AlarmClock.EXTRA_MESSAGE, "ArtSoul Pulse")
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, false));
            }).create();
        review.setOnDismissListener(dialog -> review = null);
        review.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 31) review.getWindow().setHideOverlayWindows(true);
        review.show();
        review.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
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
                toast("Не удалось открыть выбор файла.");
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
            if (kind == Request.PERMISSION) requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, request);
            else startActivityForResult(intent, request);
        } catch (RuntimeException unavailable) {
            clearPending(true);
            toast(kind == Request.VOICE || kind == Request.PERMISSION ? "Используйте микрофон клавиатуры для диктовки."
                : kind == Request.PHONE ? "Введите номер вручную." : "Не удалось открыть камеру или файл.");
        }
    }

    private void clearPending(boolean deliver) {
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
        if (deliver && active() && kind == Request.PERMISSION) {
            if (micPermission()) microphone.start();
            else {
                event("pulse-voice", JSONObject.quote(""));
                toast("Используйте микрофон клавиатуры или разрешите микрофон в настройках Pulse.");
            }
        } else if (deliver && active() && kind != null && kind != Request.FILE) {
            event(kind == Request.VOICE ? "pulse-voice" : "gala-phone", JSONObject.quote(text));
        }
    }

    private boolean micPermission() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (current != Request.PERMISSION || code != pendingCode || returned) return;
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
            toast("Не удалось прочитать результат. Проверьте формат и повторите.");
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
                } else toast("Этот адрес не разрешён.");
            } catch (RuntimeException error) {
                toast("Не удалось открыть ссылку. Проверьте адрес и приложения.");
            }
            return true;
        }
    }
}
