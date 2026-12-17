package app.artsoul.pulse.preview;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.net.CookieHandler;
import java.net.URI;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Connected build only. A non-exported, foreground-only public article reader. */
public final class VoiceReaderActivity extends Activity {
    private static boolean initialized;
    private static final int MIC = 71;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService loader = Executors.newSingleThreadExecutor();
    private final ArrayList<URI> history = new ArrayList<>();
    private NativeLanguage language;
    private WebView page;
    private TextView title, status;
    private Button back, next, once, session, stop;
    private SpeechInput speech;
    private boolean active, loading, listening, repeat;
    private long deadline;
    private int index = -1;
    private final Runnable timeout = () -> endSpeech(null);
    private final Runnable nextTurn = this::listenForCommand;

    public static boolean launch(Activity host, String url, String lang) {
        URI target = VoiceReaderPolicy.article(url);
        if (target == null || !host.hasWindowFocus() || host.isFinishing() ||
                host.isDestroyed() || !MediaListeningService.unlocked(host)) return false;
        boolean en = "en".equals(lang);
        new AlertDialog.Builder(host)
            .setTitle(en ? "Open public article?" : "Открыть статью?")
            .setMessage(target.getHost() + target.getPath() + "\n\n" + (en
                ? "The site receives a request. Pulse shows text and links without signing in. Background media listening will stop."
                : "Сайт получит запрос. Pulse покажет текст и ссылки без входа в аккаунт. Фоновое управление музыкой остановится."))
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(en ? "Read" : "Читать", (dialog, button) -> {
                if (host.isFinishing() || host.isDestroyed() || !MediaListeningService.unlocked(host)) return;
                if (MediaListeningService.running()) MediaListeningService.stop("foreground");
                host.startActivity(new Intent(host, VoiceReaderActivity.class)
                    .putExtra("article", target.toASCIIString()).putExtra("lang", en ? "en" : "ru"));
            }).show();
        return true;
    }

    private String tr(String ru, String en) { return language.code.equals("en") ? en : ru; }
    private int px(int dp) { return Math.round(getResources().getDisplayMetrics().density * dp); }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String url = getIntent().getStringExtra("article");
        URI target = VoiceReaderPolicy.article(url);
        if (target == null || !Application.getProcessName().equals(getPackageName() + ":reader")
                || !MediaListeningService.unlocked(this)) { finish(); return; }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);
        // Never fall back to the main WebView profile.
        if (!initialized) {
            WebView.setDataDirectorySuffix("public-articles");
            CookieHandler.setDefault(null);
            CookieManager.getInstance().setAcceptCookie(false);
            initialized = true;
        }
        language = new NativeLanguage(this, "en".equals(getIntent().getStringExtra("lang")) ? "en" : "ru");
        speech = new SpeechInput(this, this::onSpeech);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(10, 12, 17));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets edge = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            return insets;
        });
        LinearLayout navigation = row(root);
        back = button(navigation, tr("Назад", "Back"), () -> move(-1));
        next = button(navigation, tr("Вперёд", "Forward"), () -> move(1));
        button(navigation, tr("Закрыть", "Close"), this::finish);
        title = label(root);
        title.setTextColor(Color.rgb(118, 239, 213));
        title.setMaxLines(2);
        title.setEllipsize(TextUtils.TruncateAt.END);
        page = new WebView(this);
        restrictWebView();
        root.addView(page, new LinearLayout.LayoutParams(-1, 0, 1));
        status = label(root);
        status.setMaxLines(2);
        LinearLayout controls = row(root);
        once = button(controls, tr("Сказать", "Speak"), () -> consent(false));
        session = button(controls, tr("60 секунд", "60 seconds"), () -> consent(true));
        stop = button(controls, tr("Стоп", "Stop"), () -> endSpeech(null));
        stop.setTextColor(Color.rgb(255, 164, 155));
        setContentView(root);
        visit(target, -1);
    }

    private LinearLayout row(LinearLayout parent) {
        LinearLayout bar = new LinearLayout(this);
        parent.addView(bar, new LinearLayout.LayoutParams(-1, -2));
        return bar;
    }

    private TextView label(LinearLayout parent) {
        TextView view = new TextView(this);
        view.setTextSize(15);
        view.setTextColor(Color.WHITE);
        view.setPadding(px(12), px(6), px(12), px(6));
        parent.addView(view, new LinearLayout.LayoutParams(-1, -2));
        return view;
    }

    private Button button(LinearLayout parent, String text, Runnable click) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(text);
        button.setTextSize(14);
        button.setFilterTouchesWhenObscured(true);
        button.setOnClickListener(v -> click.run());
        parent.addView(button, new LinearLayout.LayoutParams(0, -2, 1));
        return button;
    }

    @SuppressWarnings("deprecation")
    private void restrictWebView() {
        page.setSaveEnabled(false);
        page.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        page.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS);
        page.setBackgroundColor(Color.rgb(16, 22, 30));
        page.setOnLongClickListener(v -> true);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setDomStorageEnabled(false);
        settings.setSavePassword(false);
        settings.setSaveFormData(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBlockNetworkLoads(true);
        settings.setBlockNetworkImage(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(page, false);
        page.setDownloadListener((url, agent, disposition, mime, size) -> {});
        page.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (req.isForMainFrame() && "https://reader.invalid/".equals(req.getUrl().toString())) return null;
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if (available() && !loading && req.hasGesture() && req.isForMainFrame()
                        && !req.isRedirect() && "GET".equals(req.getMethod())) {
                    URI target = VoiceReaderPolicy.article(req.getUrl().toString());
                    if (target != null && index >= 0 && target.getHost().equals(history.get(index).getHost())) {
                        endSpeech(null);
                        new AlertDialog.Builder(VoiceReaderActivity.this)
                            .setTitle(tr("Перейти по ссылке?", "Open this article?"))
                            .setMessage(target.getHost() + target.getPath())
                            .setNegativeButton(android.R.string.cancel, null)
                            .setPositiveButton(tr("Читать", "Read"), (d,b) -> {
                                if (active && MediaListeningService.unlocked(VoiceReaderActivity.this)) visit(target, -1);
                            }).show();
                    }
                }
                return true;
            }
        });
    }

    private void controls() {
        back.setEnabled(!loading && index > 0);
        next.setEnabled(!loading && index + 1 < history.size());
        once.setEnabled(!loading && index >= 0 && !listening);
        session.setEnabled(once.isEnabled());
        stop.setEnabled(listening);
    }

    private void move(int delta) {
        int position = index + delta;
        if (!loading && position >= 0 && position < history.size()) visit(history.get(position), position);
    }

    private void visit(URI uri, int position) {
        if (loading) return;
        loading = true;
        endSpeech(tr("Загрузка…", "Loading…"));
        if (index < 0) title.setText(uri.getHost() + uri.getPath());
        loader.execute(() -> {
            try {
                VoiceReaderPage result = VoiceReaderPage.load(uri);
                ui.post(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    if (position < 0) {
                        while (history.size() > index + 1) history.remove(history.size() - 1);
                        if (history.size() == 24) history.remove(0);
                        history.add(result.url);
                        index = history.size() - 1;
                    } else {
                        index = position;
                        history.set(index, result.url);
                    }
                    title.setText(result.url.getHost() + result.url.getPath());
                    page.loadDataWithBaseURL("https://reader.invalid/", result.html, "text/html", "UTF-8", null);
                    loading = false;
                    endSpeech(null);
                });
            } catch (Exception problem) {
                ui.post(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    loading = false;
                    endSpeech(tr("Страница недоступна или заблокирована.", "This page is unavailable or blocked."));
                });
            }
        });
    }

    private boolean available() {
        return active && hasWindowFocus() && !isFinishing() && MediaListeningService.unlocked(this);
    }

    private void consent(boolean continuous) {
        if (!available() || listening || loading) return;
        if (!speech.available()) {
            status.setText(tr("Распознавание голоса недоступно.", "Speech recognition is unavailable."));
            return;
        }
        String duration = continuous ? tr("До 60 секунд", "Up to 60 seconds") : tr("Одна команда", "One command");
        new AlertDialog.Builder(this).setTitle(duration).setMessage(tr(
            "Скажите «вниз», «вверх», «в начало», «в конец», «назад», «вперёд» или «стоп». Android может передать речь службе распознавания. Страница ей не отправляется.",
            "Say down, up, top, bottom, back, forward or stop. Android may send audio to the speech service. The article is not sent."))
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(tr("Слушать", "Listen"), (d,b) -> {
                if (!active || isFinishing() || !MediaListeningService.unlocked(this)) return;
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
                    return;
                }
                repeat = continuous;
                listening = true;
                int limit = continuous ? 60000 : 30000;
                deadline = SystemClock.elapsedRealtime() + limit;
                ui.postDelayed(timeout, limit);
                controls();
                // Wait for the consent dialog to return focus to this activity.
                ui.postDelayed(nextTurn, 300);
            }).show();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != MIC || status == null) return;
        boolean allowed = results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED;
        endSpeech(allowed ? tr("Нажмите «Сказать», чтобы начать.", "Tap Speak to start.")
                          : tr("Доступ к микрофону закрыт.", "Microphone access denied."));
    }

    private void listenForCommand() {
        if (!listening) return;
        if (!available() || SystemClock.elapsedRealtime() >= deadline) { endSpeech(null); return; }
        status.setText(tr("Слушаю · Вверх, вниз, в начало, в конец, назад, вперёд, стоп.",
                          "Listening · Up, down, top, bottom, back, forward, stop."));
        speech.start(language);
    }

    private void onSpeech(String text) {
        if (!listening || !available() || SystemClock.elapsedRealtime() >= deadline) { endSpeech(null); return; }
        switch (VoiceReaderPolicy.command(text)) {
            case DOWN: page.pageDown(false); break;
            case UP: page.pageUp(false); break;
            case TOP: page.pageUp(true); break;
            case BOTTOM: page.pageDown(true); break;
            case BACK: move(-1); break;
            case FORWARD: move(1); break;
            case STOP: endSpeech(null); return;
            default: endSpeech(tr("Команда не распознана. Попробуйте ещё раз.", "Command not recognized. Try again.")); return;
        }
        if (!listening) return;
        if (repeat) ui.postDelayed(nextTurn, 350);
        else endSpeech(null);
    }

    private void endSpeech(String message) {
        listening = false;
        repeat = false;
        ui.removeCallbacks(timeout);
        ui.removeCallbacks(nextTurn);
        if (speech != null) speech.stop();
        if (status != null) {
            status.setText(message != null ? message : tr("Голосом · Вверх, вниз, в начало, в конец, назад, вперёд.",
                "Voice · Up, down, top, bottom, back, forward."));
            controls();
        }
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused && listening) endSpeech(null);
    }

    @Override protected void onResume() {
        super.onResume();
        active = MediaListeningService.unlocked(this);
        if (!active) finish();
    }

    @Override protected void onPause() {
        active = false;
        if (listening) endSpeech(null);
        super.onPause();
    }

    @Override protected void onStop() {
        if (!isChangingConfigurations()) finish();
        super.onStop();
    }

    @Override protected void onDestroy() {
        endSpeech(null);
        ui.removeCallbacksAndMessages(null);
        loader.shutdownNow();
        if (page != null) {
            if (page.getParent() instanceof LinearLayout) ((LinearLayout) page.getParent()).removeView(page);
            page.stopLoading();
            page.clearHistory();
            page.clearCache(true);
            page.destroy();
        }
        history.clear();
        super.onDestroy();
    }
}
