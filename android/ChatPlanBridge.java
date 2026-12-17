package app.artsoul.pulse.preview;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.SystemClock;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.ArrayAdapter;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;
import static app.artsoul.pulse.preview.ChatPlanProtocol.*;

/** Compiled into Pulse Connected only. All mutable UI state is owned by the main thread.
 * Browser and network operations never use the application's WebView. */
public final class ChatPlanBridge {
    private final Activity host;
    private final WebView web;
    private final BooleanSupplier active;
    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final SharedPreferences preferences;
    private final String hostId;
    private JSONArray accounts;
    private Session session;
    private ChatPlanClient.RegistrationRetry retry;
    private ChatPlanClient current;
    private String account, requestId, error;
    private boolean closed, english, browserOpen;
    private int revoking;
    private AlertDialog dialog;
    // Only the non-sensitive status snapshot is callable on the JS bridge thread.
    private volatile String snapshot = "{}";

    public ChatPlanBridge(Activity host, WebView web, BooleanSupplier active) {
        this.host = host;
        this.web = web;
        this.active = active;
        preferences = host.getSharedPreferences("pulse-plan-registrations", Context.MODE_PRIVATE);
        String id = preferences.getString("host", null);
        if (id == null) {
            id = "urn:uuid:" + UUID.randomUUID();
            if (!preferences.edit().putString("host", id).commit()) id = null;
        }
        hostId = id;
        try { accounts = new JSONArray(preferences.getString("accounts", "[]")); }
        catch (JSONException invalid) { accounts = new JSONArray(); }
        english = "en".equals(NativeLanguage.read(host).code);
        publish(null, null, false);
    }

    private boolean visible() { return !closed && active.getAsBoolean(); }
    private String t(String ru, String en) { return english ? en : ru; }
    private String label(int index) { return "ChatGPT " + (index + 1); }
    private String state() {
        if (revoking > 0) return "authorizing";
        if (current != null) return requestId == null ? "authorizing" : "sending";
        if (error != null) return "error";
        return session != null ? "ready" : "offline";
    }

    private void publish(String id, String answer, boolean cancelled) {
        if (closed) return;
        try {
            JSONObject data = new JSONObject().put("state", state()).put("registered", accounts.length() > 0)
                .put("signedIn", session != null).put("account", account).put("error", error);
            snapshot = data.toString();
            if (!visible()) return;
            data.put("id", id).put("text", answer);
            if (cancelled) data.put("cancelled", true);
            // Encode the whole event as a string before JSON.parse. Model output is data.
            String detail = JSONObject.quote(data.toString()).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('pulse-plan',{detail:JSON.parse(" +
                detail + ")}))", null);
        } catch (JSONException impossible) { /* Only strings and booleans. */ }
    }

    @JavascriptInterface public String status() { return snapshot; }

    private void show(AlertDialog.Builder builder) {
        dialog = builder.setOnCancelListener(ignored -> stop()).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        if (dialog.getButton(AlertDialog.BUTTON_POSITIVE) != null)
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }

    @JavascriptInterface public void signIn(String lang) {
        host.runOnUiThread(() -> {
            if (!visible() || current != null || dialog != null || session != null || revoking > 0) return;
            english = "en".equals(lang);
            error = null;
            if (hostId == null) {
                error = t("Не удалось сохранить идентификатор устройства.", "Could not save this installation’s ID.");
                publish(null, null, false);
                return;
            }
            ChatPlanClient.RegistrationRetry offered = retry;
            retry = null;
            boolean canRetry = offered != null && offered.available();
            if (accounts.length() == 0 && !canRetry) { startSignIn(-1, null); return; }
            String[] options = new String[accounts.length() + (canRetry ? 2 : 1)];
            for (int i = 0; i < accounts.length(); i++) options[i] = label(i);
            if (canRetry) options[accounts.length()] = t("Повторить последний вход", "Retry last sign-in");
            options[options.length - 1] = t("Другой аккаунт или рабочее пространство", "Add account or workspace");
            show(new AlertDialog.Builder(host).setTitle(t("Выберите подключение", "Choose a connection"))
                .setItems(options, (ignored, index) -> {
                    dialog = null;
                    if (!visible()) return;
                    boolean retryChosen = canRetry && index == accounts.length();
                    startSignIn(index < accounts.length() ? index : -1, retryChosen ? offered : null);
                }).setNegativeButton(android.R.string.cancel, (ignored, which) -> stop()));
        });
    }

    private void startSignIn(int index, ChatPlanClient.RegistrationRetry selectedRetry) {
        JSONObject saved = index < 0 ? null : accounts.optJSONObject(index);
        ChatPlanClient job = new ChatPlanClient(SystemClock::elapsedRealtime);
        current = job;
        publish(null, null, false);
        queue.execute(() -> {
            try {
                Session next = job.authorize(hostId, saved == null ? null : saved.getString("client"),
                    saved == null ? null : saved.getString("binding"), saved != null && saved.optBoolean("reconsent"),
                    selectedRetry, english, url -> host.runOnUiThread(() -> {
                        if (current != job) return;
                        if (!visible()) { stop(); return; }
                        try {
                            if (MediaListeningService.running()) MediaListeningService.stop("foreground");
                            browserOpen = true;
                            host.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                .addCategory(Intent.CATEGORY_BROWSABLE));
                        } catch (RuntimeException unavailable) {
                            job.close();
                            finish(null, t("Не удалось открыть браузер.", "Could not open your browser."), false);
                        }
                    }));
                host.runOnUiThread(() -> accept(job, next));
            } catch (Exception failure) { failed(job, failure); }
        });
    }

    private void accept(ChatPlanClient job, Session next) {
        if (current != job || closed) {
            // Cancellation can race with the final validated authorization callback.
            revoke(next);
            return;
        }
        try {
            JSONArray updated = new JSONArray(accounts.toString());
            int index = 0;
            while (index < updated.length() && !next.client.equals(updated.getJSONObject(index).getString("client"))) index++;
            if (index < updated.length()) require(next.subject.equals(updated.getJSONObject(index).getString("binding")));
            boolean allowed = permitted(next.scope);
            updated.put(index, new JSONObject().put("client", next.client).put("binding", next.subject)
                .put("reconsent", !allowed));
            require(preferences.edit().putString("accounts", updated.toString()).commit());
            accounts = updated;
            if (!allowed) {
                revoke(next);
                finish(null, t("Разрешите использование тарифа при повторном входе.",
                    "Allow ChatGPT plan usage when signing in again."), false);
                return;
            }
            session = next;
            account = label(index);
            finish(null, null, false);
        } catch (Exception invalid) {
            revoke(next);
            finish(null, t("Не удалось проверить подключение.", "Could not verify this connection."), false);
        }
    }

    @JavascriptInterface public void send(String id, String text, String lang) {
        host.runOnUiThread(() -> {
            if (!visible() || id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return;
            if (current != null || dialog != null || revoking > 0) {
                publish(id, null, true);
                return;
            }
            english = "en".equals(lang);
            requestId = id;
            if (session == null || text == null || text.trim().isEmpty() || text.length() > 8192) {
                finish(null, t("Проверьте вход и длину сообщения.", "Check sign-in and message length."), false);
                return;
            }
            error = null;
            ChatPlanClient job = new ChatPlanClient(SystemClock::elapsedRealtime);
            Session prior = session;
            current = job;
            publish(id, null, false);
            queue.execute(() -> {
                try {
                    Session latest = prior.latest();
                    Session valid = latest.needsRefresh() ? job.refresh(latest) : latest;
                    if (valid != prior) host.runOnUiThread(() -> {
                        if (session == prior) {
                            if (permitted(valid.scope)) session = valid;
                            else { session = null; account = null; revoke(valid); }
                        }
                    });
                    require(permitted(valid.scope));
                    // Only the model catalog is requested here. No user text leaves the phone.
                    Map<String,String> models = job.models(valid);
                    host.runOnUiThread(() -> review(job, valid, models, text));
                } catch (Exception failure) { failed(job, failure); }
            });
        });
    }

    private void review(ChatPlanClient job, Session approved, Map<String,String> models, String text) {
        if (job != current || !visible() || approved != session) return;
        LinearLayout body = new LinearLayout(host);
        body.setOrientation(LinearLayout.VERTICAL);
        int padding = (int)(host.getResources().getDisplayMetrics().density * 18);
        body.setPadding(padding, padding, padding, padding);
        TextView notice = new TextView(host);
        notice.setText(t("В OpenAI уйдёт только это сообщение. Запрос может расходовать лимит тарифа или кредиты. Выберите модель.",
            "Only this message goes to OpenAI. Sending can use your ChatGPT allowance or credits. Choose a model."));
        body.addView(notice);
        String[] slugs = models.keySet().toArray(new String[0]);
        Spinner picker = new Spinner(host);
        picker.setAdapter(new ArrayAdapter<>(host, android.R.layout.simple_spinner_dropdown_item,
            models.values().toArray(new String[0])));
        body.addView(picker);
        TextView prompt = new TextView(host);
        prompt.setText(text);
        prompt.setTextSize(17);
        body.addView(prompt);
        ScrollView scroll = new ScrollView(host);
        scroll.addView(body);
        show(new AlertDialog.Builder(host).setTitle(account + t(" · Отправить?", " · Send message?"))
            .setView(scroll).setNegativeButton(android.R.string.cancel, (ignored, which) -> stop())
            .setPositiveButton(t("Отправить", "Send"), (ignored, which) -> {
                dialog = null;
                int at = picker.getSelectedItemPosition();
                if (job != current || !visible() || approved != session || at < 0 || at >= slugs.length) {
                    stop();
                    return;
                }
                queue.execute(() -> {
                    try {
                        String answer = job.answer(approved, slugs[at], text);
                        host.runOnUiThread(() -> {
                            if (current == job && visible() && approved == session) finish(answer, null, false);
                        });
                    } catch (Exception failure) { failed(job, failure); }
                });
            }));
    }

    private void failed(ChatPlanClient job, Exception failure) {
        host.runOnUiThread(() -> {
            if (current != job || closed) return;
            String message = t("Не удалось завершить запрос ChatGPT. Проверьте подключение и разрешения.",
                "Could not complete the ChatGPT request. Check your connection and permissions.");
            if (failure instanceof Denied) message = t("Вход в ChatGPT отклонён.", "ChatGPT sign-in was declined.");
            if (failure instanceof ChatPlanClient.RegistrationRetry && session == null) {
                ChatPlanClient.RegistrationRetry candidate = (ChatPlanClient.RegistrationRetry) failure;
                boolean registered = false;
                for (int i = 0; i < accounts.length(); i++) {
                    JSONObject saved = accounts.optJSONObject(i);
                    if (saved != null && candidate.matches(saved.optString("client"))) registered = true;
                }
                if (!registered) {
                    retry = candidate;
                    message = t("Код входа не принят. Нажмите «Продолжить с ChatGPT» и выберите «Повторить последний вход».",
                        "Sign-in code rejected. Choose Continue with ChatGPT, then Retry last sign-in.");
                } else message = t("Выберите сохранённое подключение.", "Choose your saved connection.");
            }
            if (failure instanceof ChatPlanClient.HttpFailure) {
                ChatPlanClient.HttpFailure http = (ChatPlanClient.HttpFailure) failure;
                if (http.terminalRefresh) {
                    session = null;
                    account = null;
                    message = t("Войдите в ChatGPT заново.", "Sign in to ChatGPT again.");
                } else if (http.status == 401) message = t("Запрос отклонён. Проверьте аккаунт и доступ к тарифу.",
                    "Request denied. Check your account and plan permissions.");
                else if (http.status == 429) message = t("Проверьте лимиты в настройках ChatGPT, раздел «Использование».",
                    "Check your limits under Usage in ChatGPT settings.");
                else if (http.status == 403) message = t("Доступ ограничен для этого аккаунта или региона.",
                    "Access is restricted for this account or region.");
                else if (http.status >= 500) message = t("ChatGPT временно недоступен. Повторите позже.",
                    "ChatGPT is temporarily unavailable. Try again later.");
                message += " (" + http.diagnostic() + ")";
            }
            finish(null, message, false);
        });
    }

    private void finish(String answer, String issue, boolean cancelled) {
        String id = requestId;
        requestId = null;
        current = null;
        error = issue;
        browserOpen = false;
        publish(id, answer, cancelled);
    }

    private void stop() {
        retry = null;
        if (dialog != null) { dialog.dismiss(); dialog = null; }
        if (current != null) current.close();
        finish(null, null, true);
    }

    @JavascriptInterface public void cancel() {
        host.runOnUiThread(() -> { if (visible() && revoking == 0) stop(); });
    }

    @JavascriptInterface public void signOut() {
        host.runOnUiThread(() -> { if (visible() && revoking == 0) disconnect(false); });
    }

    @JavascriptInterface public void forget() {
        host.runOnUiThread(() -> {
            if (!visible() || current != null || dialog != null || revoking > 0) return;
            english = "en".equals(NativeLanguage.read(host).code);
            show(new AlertDialog.Builder(host).setTitle(t("Забыть все подключения?", "Forget all connections?"))
                .setMessage(t("Регистрации будут удалены с телефона. Управляйте доступом в настройках ChatGPT.",
                    "This removes saved registrations from the phone. Manage app access in ChatGPT settings."))
                .setNegativeButton(android.R.string.cancel, (ignored, which) -> stop())
                .setPositiveButton(t("Забыть", "Forget"), (ignored, which) -> {
                    dialog = null;
                    if (visible()) disconnect(true);
                }));
        });
    }

    private void disconnect(boolean forget) {
        stop();
        Session prior = session;
        session = null;
        account = null;
        if (forget) {
            if (preferences.edit().remove("accounts").commit()) accounts = new JSONArray();
            else error = t("Не удалось удалить подключения.", "Could not remove connections.");
        }
        if (prior != null) {
            revoke(prior);
        }
        publish(null, null, false);
    }

    private void revoke(Session old) {
        revoking++;
        Runnable task = () -> {
            boolean confirmed;
            try (ChatPlanClient revoke = new ChatPlanClient(SystemClock::elapsedRealtime)) {
                revoke.revoke(old);
                confirmed = !old.latest().uncertainRotation;
            }
            catch (Exception unavailable) { confirmed = false; }
            final boolean ok = confirmed;
            host.runOnUiThread(() -> {
                revoking--;
                if (!ok) error = t("Сеанс удалён с телефона. Отзыв не подтверждён. Проверьте доступ в настройках ChatGPT.",
                    "Signed out on this device. Revocation was not confirmed. Check access in ChatGPT settings.");
                publish(null, null, false);
            });
        };
        // A validated sign-in may arrive after Activity destruction and queue shutdown.
        if (closed) new Thread(task, "pulse-revoke").start();
        else queue.execute(task);
    }

    public void pause() {
        if (!browserOpen && (current != null || dialog != null)) stop();
    }

    public void resume() { publish(null, null, false); }

    public void close() {
        if (closed) return;
        closed = true;
        stop();
        session = null;
        queue.shutdown();
    }
}
