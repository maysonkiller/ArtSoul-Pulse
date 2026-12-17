package app.artsoul.pulse.preview;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.ArrayAdapter;
import android.widget.CheckBox;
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
    private final Runnable clearIncoming;
    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final SharedPreferences preferences;
    private final String hostId, profileSalt;
    private JSONArray accounts;
    private Session session;
    private ChatPlanClient.RegistrationRetry retry;
    private ChatPlanClient current;
    private String account, profileId, requestId, requestSessionId, conversationId, error;
    private ChatPlanConversation consent;
    private final Handler timer = new Handler(Looper.getMainLooper());
    private final Handler networkTimer = new Handler(Looper.getMainLooper());
    private ChatPlanNetwork network;
    private Thread networkThread;
    private String networkId;
    private boolean closed, english, browserOpen, limit;
    private int welcome = -1;
    private int revoking;
    private AlertDialog dialog;
    // Only the non-sensitive status snapshot is callable on the JS bridge thread.
    private volatile Snapshot snapshot;

    private static final class Snapshot {
        final String standard, approved;
        final ChatPlanConversation consent;
        Snapshot(JSONObject data, ChatPlanConversation consent) throws JSONException {
            this.consent = consent;
            standard = data.put("conversationApproved", false).toString();
            approved = consent == null ? standard : data.put("conversationApproved", true).toString();
        }
        String read() { return consent != null && consent.active() ? approved : standard; }
    }

    public ChatPlanBridge(Activity host, WebView web, BooleanSupplier active, Runnable clearIncoming) {
        this.host = host;
        this.web = web;
        this.active = active;
        this.clearIncoming = clearIncoming;
        preferences = host.getSharedPreferences("pulse-plan-registrations", Context.MODE_PRIVATE);
        String id = preferences.getString("host", null);
        if (id == null) {
            id = "urn:uuid:" + UUID.randomUUID();
            if (!preferences.edit().putString("host", id).commit()) id = null;
        }
        hostId = id;
        // Distinct from the host ID sent to OpenAI. This salt never leaves the installation.
        String salt = preferences.getString("profile-salt", null);
        if (salt == null) {
            salt = UUID.randomUUID().toString();
            if (!preferences.edit().putString("profile-salt", salt).commit()) salt = null;
        }
        profileSalt = salt;
        try { accounts = new JSONArray(preferences.getString("accounts", "[]")); }
        catch (JSONException invalid) { accounts = new JSONArray(); }
        english = "en".equals(NativeLanguage.read(host).code);
        publish(null, null, false);
    }

    private boolean foreground() { return active.getAsBoolean() && MediaListeningService.unlocked(host); }
    private boolean visible() { return !closed && foreground(); }
    private String t(String ru, String en) { return english ? en : ru; }
    private String label(int index) { return "ChatGPT " + (index + 1); }
    private String state() {
        if (revoking > 0 && session == null) return "authorizing";
        if (current != null) return requestId == null ? "authorizing" : "sending";
        if (error != null) return "error";
        return session != null ? "ready" : "offline";
    }

    private void publish(String id, String answer, boolean cancelled) {
        if (closed) return;
        try {
            JSONObject data = new JSONObject().put("state", state()).put("registered", accounts.length() > 0)
                .put("signedIn", session != null).put("account", account).put("error", error)
                .put("planEnabled", session != null && permitted(session.scope))
                .put("sessionId", session == null ? null : session.sessionId).put("profileId", profileId)
                .put("limit", limit);
            snapshot = new Snapshot(data, consent != null && consent.active() ? consent : null);
            if (!visible()) return;
            data.put("id", id).put("text", answer);
            if (id != null && session == null) data.put("sessionId", requestSessionId);
            if (cancelled) data.put("cancelled", true);
            // Encode the whole event as a string before JSON.parse. Model output is data.
            String detail = JSONObject.quote(data.toString()).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('pulse-plan',{detail:JSON.parse(" +
                detail + ")}))", null);
        } catch (JSONException impossible) { /* Only strings and booleans. */ }
    }

    @JavascriptInterface public String status() {
        Snapshot current = snapshot;
        return current == null || !active.getAsBoolean() ? "{}" : current.read();
    }

    // Called by the packaged UI only after opt-in. The lookup is separate from all OAuth clients.
    @JavascriptInterface public void checkNetwork(String id) {
        if (id == null || !id.matches("(?i)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")) return;
        host.runOnUiThread(() -> {
            if (!visible()) return;
            if (network != null || (networkThread != null && networkThread.isAlive())) {
                if (!id.equals(networkId)) networkReply(id, "");
                return;
            }
            ChatPlanNetwork request = new ChatPlanNetwork();
            network = request;
            networkId = id;
            long deadline = SystemClock.elapsedRealtime() + 5000L;
            networkTimer.postDelayed(() -> finishNetwork(request, id, ""), 5000L);
            networkThread = new Thread(() -> {
                try {
                    String ip = request.lookup();
                    host.runOnUiThread(() -> finishNetwork(request, id,
                        SystemClock.elapsedRealtime() < deadline ? ip : ""));
                } catch (Exception unavailable) {
                    host.runOnUiThread(() -> finishNetwork(request, id, ""));
                }
            }, "pulse-network");
            networkThread.start();
        });
    }

    private void cancelNetwork() {
        networkTimer.removeCallbacksAndMessages(null);
        if (network != null) network.close();
        network = null;
        networkId = null;
    }

    private void finishNetwork(ChatPlanNetwork request, String id, String ip) {
        if (request != network) return;
        cancelNetwork();
        if (visible()) networkReply(id, ip);
    }

    private void networkReply(String id, String ip) {
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('pulse-network',{detail:{id:"
            + JSONObject.quote(id) + ",ip:" + JSONObject.quote(ip) + "}}))", null);
    }

    @JavascriptInterface public void usage() {
        host.runOnUiThread(() -> {
            if (!visible() || dialog != null || current != null) return;
            if (consent != null) stop();
            try {
                host.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://chatgpt.com/settings/usage"))
                    .addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (RuntimeException unavailable) {
                error = t("Откройте раздел «Использование» в настройках ChatGPT.", "Open Usage in ChatGPT settings.");
                publish(null, null, false);
            }
        });
    }

    private void show(AlertDialog.Builder builder) {
        dialog = builder.setOnCancelListener(source -> { if (dialog == source) stop(); }).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        if (dialog.getButton(AlertDialog.BUTTON_POSITIVE) != null)
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }

    private void welcome() {
        if (welcome < 0 || !visible() || session == null || dialog != null || current != null) return;
        JSONObject saved = accounts.optJSONObject(welcome);
        if (saved == null || !session.client.equals(saved.optString("client"))) return;
        show(new AlertDialog.Builder(host)
            .setTitle(t("Вы используете свой тариф ChatGPT", "You’re using your ChatGPT plan"))
            .setMessage(t("Лимиты и кредиты можно проверить в настройках ChatGPT.",
                "Check your limits and credits in ChatGPT settings."))
            .setPositiveButton(t("Понятно", "Got it"), (source, which) -> {
                if (dialog == source) dialog = null;
            }));
        welcome = -1;
        try {
            saved.put("welcomed", true);
            preferences.edit().putString("accounts", accounts.toString()).apply();
        } catch (JSONException ignored) { /* Only a local boolean. */ }
    }

    @JavascriptInterface public void signIn(String lang) {
        host.runOnUiThread(() -> {
            if (!visible() || current != null || dialog != null || revoking > 0) return;
            english = "en".equals(lang);
            error = null;
            limit = false;
            // Re-consent must be explicitly initiated in Pulse for the exact
            // signed-in account. Keep the existing identity on cancellation.
            if (session != null) {
                if (permitted(session.scope)) return;
                for (int i = 0; i < accounts.length(); i++) {
                    JSONObject saved = accounts.optJSONObject(i);
                    if (saved != null && session.client.equals(saved.optString("client"))
                            && session.subject.equals(saved.optString("binding"))) {
                        startSignIn(i, null);
                        return;
                    }
                }
                return;
            }
            if (hostId == null || profileSalt == null) {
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
                .setItems(options, (source, index) -> {
                    if (dialog != source) return;
                    dialog = null;
                    if (!visible()) return;
                    boolean retryChosen = canRetry && index == accounts.length();
                    startSignIn(index < accounts.length() ? index : -1, retryChosen ? offered : null);
                }).setNegativeButton(android.R.string.cancel, (source, which) -> { if (dialog == source) stop(); }));
        });
    }

    private void startSignIn(int index, ChatPlanClient.RegistrationRetry selectedRetry) {
        JSONObject saved = index < 0 ? null : accounts.optJSONObject(index);
        boolean reconsent = saved != null && session != null && !permitted(session.scope);
        ChatPlanClient job = new ChatPlanClient(SystemClock::elapsedRealtime, host.getPackageName());
        current = job;
        publish(null, null, false);
        queue.execute(() -> {
            try {
                Session next = job.authorize(hostId, saved == null ? null : saved.getString("client"),
                    saved == null ? null : saved.getString("binding"), reconsent,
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
            boolean welcomed = index < updated.length() && updated.getJSONObject(index).optBoolean("welcomed");
            String profile = next.profileId(profileSalt);
            boolean allowed = permitted(next.scope);
            updated.put(index, new JSONObject().put("client", next.client).put("binding", next.subject)
                .put("welcomed", welcomed));
            require(preferences.edit().putString("accounts", updated.toString()).commit());
            accounts = updated;
            clearIncoming.run();
            session = next;
            profileId = profile;
            account = label(index);
            welcome = allowed && !welcomed ? index : -1;
            finish(null, null, false);
        } catch (Exception invalid) {
            revoke(next);
            finish(null, t("Не удалось проверить подключение.", "Could not verify this connection."), false);
            return;
        }
        welcome();
    }

    private boolean sameLogin(String id) { return session != null && session.sessionId.equals(id); }

    @JavascriptInterface public void send(String id, String text, String lang, String login, String conversation) {
        host.runOnUiThread(() -> {
            if (!visible() || !sameLogin(login) || id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return;
            if (!permitted(session.scope) || current != null || dialog != null || conversation == null
                    || !conversation.matches("[A-Za-z0-9_-]{1,64}")) {
                publish(id, null, true);
                return;
            }
            english = "en".equals(lang);
            limit = false;
            if (consent != null && (!consent.active() || !consent.matches(session, conversation))) clearConsent();
            requestId = id;
            requestSessionId = login;
            conversationId = conversation;
            if (text == null || text.trim().isEmpty() || text.length() > 8192) {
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
                    require(valid.usable());
                    if (valid != prior) host.runOnUiThread(() -> {
                        if (sameLogin(login)) session = valid;
                    });
                    // Only the model catalog is requested here. No user text leaves the phone.
                    Map<String,String> models = job.models(valid);
                    host.runOnUiThread(() -> review(job, valid, models, text));
                } catch (Exception failure) {
                    Session latest = prior.latest();
                    if (latest.usable() || latest.canRetryRefresh()) failed(job, failure);
                    else host.runOnUiThread(() -> {
                        // The grant may have become invalid while a cancelled request was rotating it.
                        // This must invalidate only that login, including any queued follow-up.
                        if (!closed && sameLogin(login))
                            disconnect(false, t("Войдите в ChatGPT заново.", "Sign in to ChatGPT again."));
                    });
                }
            });
        });
    }

    private void review(ChatPlanClient job, Session approved, Map<String,String> models, String text) {
        if (job != current) return;
        if (!visible() || approved != session || !approved.usable()) { stop(); return; }
        if (consent != null) {
            if (!consent.active() || !consent.matches(approved, conversationId) || !models.containsKey(consent.model)) {
                stop();
                return;
            }
            sendApproved(job, approved, consent.model, text);
            return;
        }
        LinearLayout body = new LinearLayout(host);
        body.setOrientation(LinearLayout.VERTICAL);
        int padding = (int)(host.getResources().getDisplayMetrics().density * 18);
        body.setPadding(padding, padding, padding, padding);
        TextView notice = new TextView(host);
        notice.setText(t("Выберите модель. Каждый запрос в OpenAI может расходовать лимит тарифа ChatGPT или кредиты.",
            "Choose a model. Each request to OpenAI can use your ChatGPT allowance or credits."));
        body.addView(notice);
        String[] slugs = models.keySet().toArray(new String[0]);
        Spinner picker = new Spinner(host);
        picker.setAdapter(new ArrayAdapter<>(host, android.R.layout.simple_spinner_dropdown_item,
            models.values().toArray(new String[0])));
        body.addView(picker);
        CheckBox ongoing = new CheckBox(host);
        ongoing.setText(t("На время этой беседы", "For this conversation"));
        ongoing.setChecked(false);
        ongoing.setFilterTouchesWhenObscured(true);
        body.addView(ongoing);
        TextView terms = new TextView(host);
        terms.setText(t("Без галочки отправится только текст ниже. С галочкой следующие реплики, включая распознанную речь, и до трёх последних пар вопросов и ответов будут отправляться без повторного подтверждения. До 20 вопросов за 10 минут. «Стоп» или сворачивание Pulse завершит доступ.",
            "Leave unchecked to send only the text below. Check to send follow-ups, including transcribed speech, and up to three recent questions and replies without asking again. Up to 20 questions in 10 minutes. Stop or leave Pulse to end access."));
        body.addView(terms);
        TextView prompt = new TextView(host);
        prompt.setText(text);
        prompt.setTextSize(17);
        body.addView(prompt);
        ScrollView scroll = new ScrollView(host);
        scroll.addView(body);
        show(new AlertDialog.Builder(host).setTitle(account + t(" · Отправить?", " · Send message?"))
            .setView(scroll).setNegativeButton(android.R.string.cancel, (source, which) -> { if (dialog == source) stop(); })
            .setPositiveButton(t("Отправить", "Send"), (source, which) -> {
                if (dialog != source || job != current) return;
                dialog = null;
                int at = picker.getSelectedItemPosition();
                if (!visible() || approved != session || !approved.usable() || at < 0 || at >= slugs.length) {
                    stop();
                    return;
                }
                if (ongoing.isChecked()) {
                    consent = new ChatPlanConversation(approved, conversationId, slugs[at], SystemClock::elapsedRealtime);
                    timer.postDelayed(this::stop, ChatPlanConversation.DURATION_MS);
                    publish(requestId, null, false);
                }
                sendApproved(job, approved, slugs[at], text);
            }));
    }

    private void sendApproved(ChatPlanClient job, Session approved, String model, String text) {
        ChatPlanConversation permission = consent;
        String conversation = conversationId;
        queue.execute(() -> {
            try {
                String answer = job.answer(approved, model, text, permission, conversation, this::foreground);
                host.runOnUiThread(() -> {
                    if (current != job) return;
                    if (!visible() || approved != session || !approved.usable() || permission != consent
                        || (permission != null && !permission.complete(approved, conversation, text, answer))) {
                        stop();
                        return;
                    }
                    finish(answer, null, false);
                });
            } catch (Exception failure) { failed(job, failure); }
        });
    }

    private void failed(ChatPlanClient job, Exception failure) {
        host.runOnUiThread(() -> {
            if (current != job || closed) return;
            String message = t("Не удалось завершить запрос ChatGPT. Проверьте подключение и разрешения.",
                "Could not complete the ChatGPT request. Check your connection and permissions.");
            if (failure instanceof Denied) message = t("Вход в ChatGPT отклонён.", "ChatGPT sign-in was declined.");
            if (failure instanceof UsageLimit) {
                limit = true;
                message = limitMessage();
            }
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
                if (http.status == 429 || USAGE_LIMIT.equals(http.code)) {
                    limit = true;
                    message = limitMessage();
                } else if (http.status == 401) message = t("Запрос отклонён. Проверьте аккаунт и доступ к тарифу.",
                    "Request denied. Check your account and plan permissions.");
                else if (http.status == 403) message = t("Доступ ограничен для этого аккаунта или региона.",
                    "Access is restricted for this account or region.");
                else if (http.status >= 500) message = t("ChatGPT временно недоступен. Повторите позже.",
                    "ChatGPT is temporarily unavailable. Try again later.");
                message += " (" + http.diagnostic() + ")";
            }
            finish(null, message, false);
        });
    }

    private String limitMessage() {
        return t("Проверьте лимиты в настройках ChatGPT, раздел «Использование».",
            "Check your limits under Usage in ChatGPT settings.");
    }

    private void clearConsent() {
        timer.removeCallbacksAndMessages(null);
        if (consent != null) consent.close();
        consent = null;
    }

    private void finish(String answer, String issue, boolean cancelled) {
        if (cancelled || issue != null || (consent != null && !consent.active())) clearConsent();
        if (issue == null) limit = false;
        String id = requestId;
        requestId = null;
        conversationId = null;
        current = null;
        error = issue;
        browserOpen = false;
        publish(id, answer, cancelled);
        requestSessionId = null;
    }

    private void abort() {
        clearConsent();
        retry = null;
        if (dialog != null) { dialog.dismiss(); dialog = null; }
        if (current != null) current.close();
    }

    private void stop() {
        abort();
        finish(null, null, true);
    }

    @JavascriptInterface public void cancelTurn(String id, String login) {
        host.runOnUiThread(() -> {
            if (sameLogin(login) && requestId != null && requestId.equals(id)) stop();
        });
    }

    @JavascriptInterface public void endConversation(String login, String conversation) {
        host.runOnUiThread(() -> {
            if (sameLogin(login) && ((conversationId != null && conversationId.equals(conversation))
                    || (consent != null && consent.matches(session, conversation)))) stop();
        });
    }

    @JavascriptInterface public void cancel() {
        host.runOnUiThread(() -> { if (visible() && current != null && requestId == null && revoking == 0) stop(); });
    }

    @JavascriptInterface public void signOut() {
        host.runOnUiThread(() -> { if (visible() && session != null) disconnect(false, null); });
    }

    @JavascriptInterface public void forget() {
        host.runOnUiThread(() -> {
            if (!visible() || current != null || dialog != null || revoking > 0) return;
            english = "en".equals(NativeLanguage.read(host).code);
            show(new AlertDialog.Builder(host).setTitle(t("Забыть все подключения?", "Forget all connections?"))
                .setMessage(t("Pulse удалит регистрации с телефона. Если при новом входе ChatGPT выдаст другую регистрацию, прежний журнал может стать недоступен. Доступом можно управлять в настройках ChatGPT.",
                    "This removes saved registrations from this phone. A new registration may lose access to your previous journal. Manage access in ChatGPT settings."))
                .setNegativeButton(android.R.string.cancel, (source, which) -> { if (dialog == source) stop(); })
                .setPositiveButton(t("Забыть", "Forget"), (source, which) -> {
                    if (dialog != source) return;
                    dialog = null;
                    if (visible()) disconnect(true, null);
                }));
        });
    }

    private void disconnect(boolean forget, String issue) {
        clearIncoming.run();
        snapshot = null;
        Session prior = session;
        session = null;
        account = null;
        profileId = null;
        cancelNetwork();
        welcome = -1;
        abort();
        if (MediaListeningService.running()) MediaListeningService.stop("stopped");
        if (forget) {
            if (preferences.edit().remove("accounts").commit()) accounts = new JSONArray();
            else issue = t("Не удалось удалить подключения.", "Could not remove connections.");
        }
        if (prior != null) revoke(prior);
        finish(null, issue, true);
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
                if (!ok && session == null && current == null) error = t("Сеанс удалён с телефона. Отзыв не подтверждён. Проверьте доступ в настройках ChatGPT.",
                    "Signed out on this device. Revocation was not confirmed. Check access in ChatGPT settings.");
                publish(null, null, false);
            });
        };
        // A validated sign-in may arrive after Activity destruction and queue shutdown.
        if (closed) new Thread(task, "pulse-revoke").start();
        else queue.execute(task);
    }

    public void pause() {
        cancelNetwork();
        if (!browserOpen && (current != null || dialog != null || consent != null)) stop();
    }

    public void resume() {
        publish(null, null, false);
        welcome();
    }

    public void close() {
        if (closed) return;
        snapshot = null;
        cancelNetwork();
        if (session != null) revoke(session);
        closed = true;
        stop();
        session = null;
        profileId = null;
        queue.shutdown();
    }
}
