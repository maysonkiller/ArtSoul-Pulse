package app.artsoul.pulse.preview;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import javax.net.ssl.HttpsURLConnection;
import static app.artsoul.pulse.preview.ChatPlanProtocol.*;

/** One cancellable operation at a time. No session credentials in URLs or diagnostics. */
final class ChatPlanClient implements AutoCloseable {
    private static final String TOKEN = ISSUER + "/api/accounts/oauth/token";
    private static final String JWKS = ISSUER + "/.well-known/jwks.json";
    private static final String DISCOVERY = ISSUER + "/.well-known/openid-configuration";
    private static final String MODELS = RESOURCE + "/models";
    private static final String RESPONSES = RESOURCE + "/responses";
    private final LongSupplier elapsed;
    private final String appPackage;
    ChatPlanClient(LongSupplier elapsed) { this(elapsed, null); }
    ChatPlanClient(LongSupplier elapsed, String appPackage) {
        this.elapsed = elapsed;
        this.appPackage = appPackage;
    }

    private volatile ServerSocket listener;
    private volatile HttpsURLConnection connection;
    private volatile boolean cancelled;

    @Override public void close() {
        cancelled = true;
        ServerSocket pending = listener;
        if (pending != null) try { pending.close(); } catch (IOException ignored) {}
        HttpsURLConnection http = connection;
        if (http != null) new Thread(http::disconnect, "pulse-disconnect").start();
    }

    interface Browser { void open(String url); }

    /** First exchange failed. Keep only the issued identifier for one user-initiated retry. */
    static final class RegistrationRetry extends IOException {
        private final String host;
        private final LongSupplier elapsed;
        private final long expires;
        private String issuedClient;
        private RegistrationRetry(String host, String client, LongSupplier elapsed) {
            this.host = host;
            this.issuedClient = client;
            this.elapsed = elapsed;
            this.expires = elapsed.getAsLong() + 600_000L;
        }
        synchronized boolean available() {
            if (elapsed.getAsLong() >= expires) issuedClient = null;
            return issuedClient != null;
        }
        synchronized boolean matches(String client) { return client.equals(issuedClient); }
        private synchronized String take(String installation) throws IOException {
            require(available() && host.equals(installation));
            String selected = issuedClient;
            issuedClient = null;
            return selected;
        }
    }

    Session authorize(String host, String savedClient, String savedSubject, boolean reconsent,
                      RegistrationRetry retry, boolean english, Browser browser) throws Exception {
        require((savedClient == null) == (savedSubject == null));
        require(retry == null || (savedClient == null && !reconsent));
        String selectedClient = retry == null ? savedClient : retry.take(host);
        Grant grant;
        Attempt attempt;
        try (ServerSocket socket = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))) {
            listener = socket;
            require(!cancelled);
            attempt = new Attempt(socket.getLocalPort(), host, selectedClient, reconsent, elapsed);
            browser.open(attempt.authorization);
            grant = listen(socket, attempt, english);
        } finally { listener = null; }
        JSONObject tokens;
        try {
            tokens = json(TOKEN, grant.body, null);
        } catch (HttpFailure failure) {
            if (selectedClient == null && (failure.status == 400 || failure.status == 401)
                    && "invalid_grant".equals(failure.code)) {
                throw new RegistrationRetry(host, grant.client, elapsed);
            }
            throw failure;
        }
        String identity = identity(string(tokens, "id_token"), json(JWKS, null, null), grant.client,
            attempt.nonce, host, System.currentTimeMillis() / 1000);
        require(savedClient == null || identity.equals(savedSubject));
        return new Session(grant.client, identity, tokens, host, attempt.nonce, elapsed);
    }

    private static String line(InputStream in, long deadline) throws IOException {
        StringBuilder text = new StringBuilder();
        while (text.length() <= 8192 && System.nanoTime() - deadline < 0) {
            int c = in.read();
            if (c == '\r') {
                require(in.read() == '\n');
                return text.toString();
            }
            require(c >= 32 && c < 127);
            text.append((char)c);
        }
        throw new IOException();
    }

    private Grant listen(ServerSocket socket, Attempt attempt, boolean english) throws Exception {
        socket.setSoTimeout(1000);
        while (!attempt.expired() && !socket.isClosed() && !attempt.consumed()) {
            try (Socket local = socket.accept()) {
                local.setSoTimeout(2000);
                Grant grant;
                try {
                    InputStream input = new java.io.BufferedInputStream(local.getInputStream());
                    long deadline = System.nanoTime() + 4_000_000_000L;
                    String[] first = line(input, deadline).split(" ");
                    require(first.length == 3 && first[0].equals("GET") && first[2].equals("HTTP/1.1"));
                    String host = null;
                    for (int i = 0; ; i++) {
                        require(i < 64);
                        String header = line(input, deadline);
                        if (header.isEmpty()) break;
                        if (header.regionMatches(true, 0, "host:", 0, 5)) {
                            require(host == null);
                            host = header.substring(5).trim();
                        }
                    }
                    grant = attempt.callback(first[1], host);
                } catch (Denied denied) {
                    reply(local, english, false);
                    throw denied;
                } catch (Exception malformed) {
                    reply(local, english, false);
                    continue;
                }
                reply(local, english, true);
                return grant;
            } catch (SocketTimeoutException ignored) { /* Check expiry and cancellation. */ }
        }
        throw new IOException();
    }

    // The tap returns to this exact app package. Neither the target nor
    // the page includes any part of the callback request or account data.
    static String callbackPage(String appPackage, boolean english, boolean received) {
        String message = received
            ? (english ? "Return to Pulse to check sign-in." : "Вернитесь в Pulse, чтобы проверить вход.")
            : (english ? "Sign-in not completed. Return to Pulse." : "Вход не завершён. Вернитесь в Pulse.");
        String link = "";
        if ("app.artsoul.pulse.online".equals(appPackage) || "app.artsoul.pulse.connected".equals(appPackage)) {
            link = "<p><a rel=\"noreferrer\" href=\"intent://signin#Intent;scheme=artsoulpulse;package="
                + appPackage + ";end\">" + (english ? "Return to Pulse" : "Вернуться в Pulse") + "</a></p>";
            link += english ? "<p>If the button does not work, reopen Pulse from your Home screen.</p>"
                : "<p>Если кнопка не работает, откройте Pulse с главного экрана.</p>";
        }
        return "<!doctype html><html lang=\"" + (english ? "en" : "ru") + "\"><head><meta charset=\"utf-8\">"
            + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>ArtSoul Pulse</title>"
            + "<style>body{font:18px/1.5 system-ui;background:#0c1422;color:#edf4ff;padding:24px;"
            + "margin:auto;max-width:28em}a{display:inline-block;background:#79eddb;color:#0c1422;"
            + "font-weight:600;text-decoration:none;padding:12px 24px;border-radius:20px}</style></head>"
            + "<body><h1>ArtSoul Pulse</h1><p>" + message + "</p>" + link + "</body></html>";
    }

    private void reply(Socket socket, boolean english, boolean received) {
        byte[] content = callbackPage(appPackage, english, received).getBytes(StandardCharsets.UTF_8);
        String headers = "HTTP/1.1 " + (received ? "200 OK" : "400 Bad Request") +
            "\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer" +
            "\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none';" +
            "base-uri 'none'; form-action 'none'\r\nX-Content-Type-Options: nosniff" +
            "\r\nConnection: close\r\nContent-Length: " + content.length + "\r\n\r\n";
        try {
            OutputStream out = socket.getOutputStream();
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            out.write(content);
            out.flush();
        } catch (IOException ignored) { /* A closed browser cannot change the callback. */ }
    }

    Session refresh(Session session) throws Exception {
        require(!cancelled);
        // Once sent, a rotating grant must finish before the next queued operation.
        // Cancelling the user turn still closes its catalog and response connections.
        // A timeout may leave us with an already-invalid old refresh token.
        session.beginRotation();
        try (ChatPlanClient rotation = new ChatPlanClient(elapsed)) {
            JSONObject tokens;
            try {
                tokens = rotation.json(TOKEN, form("grant_type", "refresh_token", "client_id", session.client,
                    "refresh_token", session.refresh, "resource", RESOURCE), null);
            } catch (IOException unavailable) {
                // A later user action may retry renewal after a transport or service failure.
                // This token set cannot send prompts, and no prompt is automatically replayed.
                if (!(unavailable instanceof HttpFailure) || !((HttpFailure) unavailable).terminalRefresh)
                    session.deferRefresh();
                throw unavailable;
            }
            JSONObject keys = tokens.has("id_token") ? rotation.json(JWKS, null, null) : null;
            return session.rotate(tokens, keys, System.currentTimeMillis() / 1000);
        }
    }

    void revoke(Session session) throws Exception {
        session = session.latest();
        session.markRevoked();
        if (session.refresh == null) return;
        for (int attempt = 0; ; attempt++) {
            try {
                JSONObject metadata = json(DISCOVERY, null, null);
                require(ISSUER.equals(string(metadata, "issuer")));
                String url = string(metadata, "revocation_endpoint");
                URI uri = URI.create(url);
                require("https".equals(uri.getScheme()) && "auth.openai.com".equals(uri.getRawAuthority())
                    && uri.getRawQuery() == null && uri.getRawFragment() == null && !uri.getRawPath().isEmpty());
                exchange(url, form("token", session.refresh, "token_type_hint", "refresh_token",
                    "client_id", session.client), null, false);
                return;
            } catch (IOException failure) {
                if (cancelled || attempt >= 1 || (failure instanceof HttpFailure && ((HttpFailure) failure).status < 500))
                    throw failure;
                Thread.sleep(800);
            }
        }
    }

    Map<String,String> models(Session session) throws Exception {
        require(session.usable() && !session.needsRefresh());
        return catalog(json(MODELS, null, session.access));
    }

    String answer(Session session, String model, String text) throws Exception {
        return answer(session, model, text, null, null, () -> true);
    }

    String answer(Session session, String model, String text, ChatPlanConversation consent,
                  String conversationId, BooleanSupplier foreground) throws Exception {
        require(session.usable() && !session.needsRefresh());
        require(consent == null || consent.model.equals(model));
        String body = consent == null ? request(model, text) : consent.body(session, conversationId, text);
        return exchange(RESPONSES, body, session.access, true, () -> foreground.getAsBoolean()
            && session.usable() && !session.needsRefresh() && (consent == null || consent.active()));
    }

    private JSONObject json(String url, String post, String token) throws Exception {
        return new JSONObject(exchange(url, post, token, false));
    }

    static final class HttpFailure extends IOException {
        final int status;
        final String code, param, requestId, shape;
        final boolean terminalRefresh;

        HttpFailure(int status, JSONObject payload, String requestId, boolean refresh) {
            this.status = status;
            this.requestId = safe(requestId);
            Object error = payload == null ? null : payload.opt("error");
            JSONObject nested = error instanceof JSONObject ? (JSONObject) error : null;
            shape = nested != null ? "error-object" : error instanceof String ? "error-string"
                : payload != null && payload.has("detail") ? "detail" : "other";
            code = safe(nested != null ? nested.opt("code") : error);
            param = safe(nested != null ? nested.opt("param") : null);
            terminalRefresh = refresh && (status == 400 || status == 401 || status == 403)
                && (code.equals("invalid_grant") || code.equals("invalid_refresh_token")
                || code.equals("refresh_token_expired") || code.equals("token_expired")
                || code.equals("refresh_token_invalidated") || code.equals("refresh_token_reused"));
        }

        private static String safe(Object value) {
            return value instanceof String && ((String)value).matches("[a-zA-Z0-9._:/\\[\\]-]{1,128}")
                ? (String)value : "";
        }

        String diagnostic() {
            return "HTTP " + status + (code.isEmpty() ? "" : " · " + code)
                + (param.isEmpty() ? "" : " · " + param)
                + (requestId.isEmpty() ? "" : " · " + requestId);
        }
    }

    private String exchange(String url, String post, String token, boolean stream) throws Exception {
        return exchange(url, post, token, stream, () -> true);
    }

    private String exchange(String url, String post, String token, boolean stream, BooleanSupplier approved) throws Exception {
        require(!cancelled && approved.getAsBoolean());
        if (token != null) require(url.equals(RESPONSES) || url.equals(MODELS));
        HttpsURLConnection http = (HttpsURLConnection) new URI(url).toURL().openConnection();
        connection = http;
        try {
            require(!cancelled);
            http.setInstanceFollowRedirects(false);
            http.setUseCaches(false);
            http.setConnectTimeout(12000);
            http.setReadTimeout(stream ? 75000 : 15000);
            http.setRequestProperty("Accept", stream ? "text/event-stream" : "application/json");
            http.setRequestProperty("Cache-Control", "no-store");
            if (token != null) http.setRequestProperty("Authorization", "Bearer " + token);
            if (post != null) {
                byte[] body = post.getBytes(StandardCharsets.UTF_8);
                http.setRequestMethod("POST");
                http.setRequestProperty("Content-Type", stream ? "application/json" : "application/x-www-form-urlencoded");
                http.setDoOutput(true);
                http.setFixedLengthStreamingMode(body.length);
                try (OutputStream out = http.getOutputStream()) {
                    require(!cancelled && approved.getAsBoolean());
                    out.write(body);
                }
            }
            int status = http.getResponseCode();
            if (status != 200) {
                JSONObject payload = null;
                try (InputStream input = http.getErrorStream()) {
                    if (input != null) payload = new JSONObject(read(input, 65536));
                } catch (Exception ignored) { /* Never display raw server errors. */ }
                boolean refresh = TOKEN.equals(url) && post != null && post.startsWith("grant_type=refresh_token&");
                throw new HttpFailure(status, payload, http.getHeaderField("x-request-id"), refresh);
            }
            try (InputStream input = http.getInputStream()) {
                if (!stream) return read(input, 2_000_000);
                require(http.getContentType() != null && http.getContentType().startsWith("text/event-stream"));
                FilterInputStream limited = new FilterInputStream(input) {
                    int remaining = 4_000_000;
                    @Override public int read(byte[] b, int off, int len) throws IOException {
                        require(!cancelled && remaining > 0);
                        int n = super.read(b, off, Math.min(len, remaining));
                        if (n > 0) remaining -= n;
                        return n;
                    }
                };
                return response(new BufferedReader(new InputStreamReader(limited, StandardCharsets.UTF_8)));
            }
        } finally {
            connection = null;
            http.disconnect();
        }
    }

    private static String read(InputStream input, int limit) throws Exception {
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int size; (size = input.read(buffer)) != -1;) {
            require(data.size() + size <= limit);
            data.write(buffer, 0, size);
        }
        return data.toString("UTF-8");
    }
}
