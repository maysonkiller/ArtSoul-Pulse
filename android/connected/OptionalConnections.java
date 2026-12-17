package app.artsoul.pulse.preview;

import android.app.Activity;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.function.BooleanSupplier;

/** Compiled only when the explicit connected build is selected. */
final class OptionalConnections {
    private final WebView web;
    private final ChatPlanBridge plan;

    OptionalConnections(Activity host, WebView web, BooleanSupplier active, Runnable clearIncoming) {
        this.web = web;
        plan = new ChatPlanBridge(host, web, active, clearIncoming);
        web.addJavascriptInterface(plan, "PulseChatPlan");
        web.addJavascriptInterface(new Reader(host, active), "PulseReader");
    }

    void pause() { plan.pause(); }
    void resume() { plan.resume(); }
    void close() {
        web.removeJavascriptInterface("PulseReader");
        web.removeJavascriptInterface("PulseChatPlan");
        plan.close();
    }

    public static final class Reader {
        private final Activity host;
        private final BooleanSupplier active;
        Reader(Activity host, BooleanSupplier active) {
            this.host = host;
            this.active = active;
        }
        @JavascriptInterface public void openReader(String approvedHttpsUrl) {
            host.runOnUiThread(() -> {
                if (!active.getAsBoolean() || !MediaListeningService.unlocked(host)) return;
                NativeLanguage language = NativeLanguage.read(host);
                try {
                    java.net.URI url = java.net.URI.create(approvedHttpsUrl);
                    if (approvedHttpsUrl.length() <= 512 && "https".equals(url.getScheme()) &&
                            url.getHost() != null && url.getUserInfo() == null && url.getPort() == -1 &&
                            url.getRawFragment() == null && url.getRawQuery() == null &&
                            VoiceReaderActivity.launch(host, approvedHttpsUrl, language.code)) return;
                } catch (RuntimeException invalid) { /* Refuse invalid input. */ }
                android.widget.Toast.makeText(host, language.text(R.string.link_denied),
                    android.widget.Toast.LENGTH_LONG).show();
            });
        }
    }
}
