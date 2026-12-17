package app.artsoul.pulse.preview;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.Certificate;
import java.security.interfaces.RSAPublicKey;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import static app.artsoul.pulse.preview.ChatPlanProtocol.*;

/** Ephemeral signing keys, synthetic credentials, no live HTTPS connections. */
public final class ChatPlanTest {
    private static final String HOST = "urn:uuid:12345678-9abc-4def-8abc-123456789abc";
    private static final String CLIENT = "oaiapp_fixture";
    private static final KeyPair KEYS;
    private static final JSONObject JWKS;
    private static final long NOW = System.currentTimeMillis() / 1000;
    private static final String STREAM = "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Hello\"}\n\n"
        + "data: {\"type\":\"response.completed\"}\n\n";
    static {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            KEYS = generator.generateKeyPair();
            RSAPublicKey publicKey = (RSAPublicKey) KEYS.getPublic();
            JSONObject key = new JSONObject().put("kid", "1").put("kty", "RSA").put("alg", "RS256")
                .put("n", encode(publicKey.getModulus().toByteArray())).put("e", encode(publicKey.getPublicExponent().toByteArray()));
            JWKS = new JSONObject().put("keys", new JSONArray().put(key));
        } catch (Exception e) { throw new ExceptionInInitializerError(e); }
    }

    private interface Checked { void run() throws Exception; }
    private static void reject(Checked fn) throws Exception {
        try { fn.run(); } catch (Exception expected) { return; }
        throw new AssertionError("Invalid input accepted");
    }
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    private static String encode(byte[] bytes) { return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private static String jwt(String algorithm, JSONObject claims) throws Exception {
        String header = new JSONObject().put("alg", algorithm).put("kid","1").toString();
        String unsigned = encode(header.getBytes(StandardCharsets.UTF_8)) + "." + encode(claims.toString().getBytes(StandardCharsets.UTF_8));
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(KEYS.getPrivate());
        signature.update(unsigned.getBytes(StandardCharsets.US_ASCII));
        return unsigned + "." + encode(signature.sign());
    }
    private static JSONObject claims(String nonce) throws Exception {
        return new JSONObject().put("iss",ISSUER).put("sub","person").put("aud",CLIENT)
            .put("iat", NOW).put("exp", NOW + 600).put("nonce",nonce);
    }
    private static void signatures() throws Exception {
        String token = jwt("RS256", claims("nonce"));
        check(identity(token, JWKS, CLIENT, "nonce", HOST, NOW).equals(digest(HOST + "\n" + CLIENT + "\nperson")));
        reject(() -> identity(jwt("RS256", claims(null)), JWKS, CLIENT, "nonce", HOST, NOW));
        reject(() -> identity(token, JWKS, CLIENT, "wrong", HOST, NOW));
        reject(() -> identity(token, JWKS, "mismatch", "nonce", HOST, NOW));
        reject(() -> identity(token, JWKS, CLIENT, "nonce", HOST, NOW + 600));
        reject(() -> identity(jwt("none", claims("nonce")), JWKS, CLIENT, "nonce", HOST, NOW));
        reject(() -> identity(jwt("RS256", claims("nonce").put("iss", "https://invalid.test")), JWKS, CLIENT, "nonce", HOST, NOW));
        reject(() -> identity(jwt("RS256", claims("nonce").put("azp", "other")), JWKS, CLIENT, "nonce", HOST, NOW));
        String[] parts = token.split("\\.");
        String tampered = parts[0] + "." + encode(claims("nonce").put("sub", "replaced").toString().getBytes(StandardCharsets.UTF_8))
            + "." + parts[2];
        reject(() -> identity(tampered, JWKS, CLIENT, "nonce", HOST, NOW));
        check(permitted(SCOPES));
        check(!permitted("openid resource.invoke chatgpt.tokens.use.directX"));
        check(!permitted("openid chatgpt.tokens.use.direct"));
    }

    private static void callbacks() throws Exception {
        String authority = "127.0.0.1:4141";
        Attempt attempt = new Attempt(4141, HOST, null, false);
        check(attempt.authorization.contains("agent_name_hint=ArtSoul+Pulse"));
        check(attempt.authorization.contains("client_id=dynamic_agent_client"));
        check(!attempt.authorization.contains(attempt.verifier));
        String callback = "/auth/callback?state=" + attempt.state + "&code=abc&client_id=" + CLIENT;
        reject(() -> attempt.callback(callback, "localhost:4141"));
        reject(() -> attempt.callback(callback.replace("/auth/callback", "/callback"), authority));
        reject(() -> attempt.callback(callback + "&code=second", authority));
        reject(() -> attempt.callback(callback + "&%73tate=wrong", authority));
        reject(() -> attempt.callback(callback.replace(attempt.state, "fake"), authority));
        Grant grant = attempt.callback(callback, authority);
        check(grant.body.contains("client_id=" + CLIENT) && !grant.body.contains(DYNAMIC));
        check(grant.body.contains("code_verifier=" + attempt.verifier));
        reject(() -> attempt.callback(callback, authority));
        Attempt again = new Attempt(4141, HOST, CLIENT, false);
        check(!again.authorization.contains("agent_name_hint="));
        check(!again.nonce.equals(attempt.nonce) && !again.state.equals(attempt.state) && !again.verifier.equals(attempt.verifier));
        check(again.callback("/auth/callback?state=" + again.state + "&code=xyz", authority).client.equals(CLIENT));
        Attempt changed = new Attempt(4141, HOST, CLIENT, false);
        reject(() -> changed.callback("/auth/callback?state=" + changed.state + "&code=xyz&client_id=other", authority));
        Attempt denied = new Attempt(4141, HOST, CLIENT, false);
        reject(() -> denied.callback("/auth/callback?state=" + denied.state + "&code=xyz&error=access_denied", authority));
        check(denied.consumed());
        Attempt missing = new Attempt(4141, HOST, null, false);
        reject(() -> missing.callback("/auth/callback?state=" + missing.state + "&code=abc", authority));
        Attempt placeholder = new Attempt(4141, HOST, null, false);
        reject(() -> placeholder.callback("/auth/callback?state=" + placeholder.state + "&code=abc&client_id=" + DYNAMIC, authority));
    }

    private static String stream(String body) throws Exception {
        return response(new BufferedReader(new StringReader(body)));
    }

    private static void inference() throws Exception {
        JSONObject request = new JSONObject(request("model", "hello"));
        check(!request.getBoolean("store") && request.getBoolean("stream") && request.length() == 4);
        JSONArray input = request.getJSONArray("input");
        check(input.length() == 1 && input.getJSONObject(0).getString("role").equals("user"));
        check(stream(STREAM).equals("Hello"));
        reject(() -> stream(STREAM.replace("response.completed", "response.failed")));
        reject(() -> stream(STREAM.replace("response.completed", "response.incomplete")));
        reject(() -> stream(STREAM.substring(0, STREAM.indexOf("data: {\"type\":\"response.completed"))));
        reject(() -> stream("data: [DONE]\n\n"));
        reject(() -> stream("data: {\"type\":\"response.completed\"}\n\n"));
        String exceeded = "{\"code\":\"" + USAGE_LIMIT + "\"}";
        for (String event : Arrays.asList("{\"type\":\"response.failed\",\"response\":{\"error\":" + exceeded + "}}",
                "{\"type\":\"error\",\"error\":" + exceeded + "}")) {
            try {
                stream("data: " + event + "\n\n");
                throw new AssertionError("Usage limit ignored");
            } catch (UsageLimit expected) { /* No partial output. */ }
        }
    }

    static final class Mock extends HttpsURLConnection {
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        static String nonce, redirect, challenge;
        static int sends, revocations, connections;
        static Runnable beforeWrite;
        static ByteArrayOutputStream lastBody;
        static String signInSubject = "person", refreshIdentity, refreshScope = SCOPES;
        static boolean identityOnly;
        static int status = 200;
        Mock(URL url) { super(url); connections++; }
        @Override public void disconnect() {}
        @Override public void connect() {}
        @Override public boolean usingProxy() { return false; }
        @Override public String getCipherSuite() { return ""; }
        @Override public Certificate[] getLocalCertificates() { return null; }
        @Override public Certificate[] getServerCertificates() { return null; }
        @Override public int getResponseCode() { check(!getInstanceFollowRedirects() && !getUseCaches()); return status; }
        @Override public String getHeaderField(String key) { return "x-request-id".equals(key) ? "req_synthetic" : null; }
        @Override public InputStream getErrorStream() {
            String error = "{\"error\":{\"code\":\"invalid_grant\",\"param\":\"scope\",\"message\":\"private\"}}";
            return new ByteArrayInputStream(error.getBytes(StandardCharsets.UTF_8));
        }
        @Override public String getContentType() { return "text/event-stream"; }
        @Override public OutputStream getOutputStream() {
            lastBody = body;
            if (beforeWrite != null) beforeWrite.run();
            return body;
        }
        @Override public InputStream getInputStream() throws IOException {
            try { return new ByteArrayInputStream(result().getBytes(StandardCharsets.UTF_8)); }
            catch (Exception e) { throw new IOException(e); }
        }
        String result() throws Exception {
            String content = body.toString("UTF-8");
            String endpoint = url.toString();
            if (endpoint.startsWith(RESOURCE)) check("Bearer synthetic".equals(getRequestProperty("Authorization")));
            else check(getRequestProperty("Authorization") == null);
            switch (endpoint) {
                case ISSUER + "/api/accounts/oauth/token":
                    Map<String,String> params = parse(content);
                    check(CLIENT.equals(params.get("client_id")) && RESOURCE.equals(params.get("resource")));
                    boolean renewal = content.contains("grant_type=refresh_token");
                    if (!renewal) {
                        check(redirect.equals(params.get("redirect_uri")));
                        check(challenge.equals(digest(params.get("code_verifier"))));
                    } else check("first".equals(params.get("refresh_token")));
                    String identity = renewal ? refreshIdentity : jwt("RS256", claims(nonce).put("sub", signInSubject));
                    if (!renewal && identityOnly) return new JSONObject().put("id_token", identity)
                        .put("scope", "openid profile email").toString();
                    return new JSONObject().put("id_token", identity)
                        .put("access_token", "synthetic").put("refresh_token", renewal ? "next" : "first")
                        .put("token_type","Bearer").put("scope", renewal ? refreshScope : SCOPES)
                        .put("expires_in", 3600).toString();
                case ISSUER + "/.well-known/jwks.json": return JWKS.toString();
                case ISSUER + "/.well-known/openid-configuration":
                    return new JSONObject().put("issuer", ISSUER).put("revocation_endpoint", ISSUER + "/fixture/revoke").toString();
                case ISSUER + "/fixture/revoke":
                    check(content.contains("token=next") && content.contains("token_type_hint=refresh_token"));
                    revocations++;
                    return "";
                case RESOURCE + "/models":
                    return "{\"models\":[{\"visibility\":\"hidden\"},{\"visibility\":\"list\",\"slug\":\"test\",\"display_name\":\"Test\"}]}";
                case RESOURCE + "/responses":
                    check(content.equals(request("test", "hello")));
                    sends++;
                    return STREAM;
                default: throw new AssertionError("Unexpected destination");
            }
        }
    }

    private static Map<String,String> parse(String query) throws Exception {
        Map<String,String> result = new HashMap<>();
        for (String item : query.split("&")) {
            int i = item.indexOf('=');
            result.put(item.substring(0, i), URLDecoder.decode(item.substring(i + 1), "UTF-8"));
        }
        return result;
    }
    private static void sleepAndErrors() throws Exception {
        long[] clock = { 2000L };
        Attempt pending = new Attempt(4141, HOST, CLIENT, false, () -> clock[0]);
        JSONObject grant = new JSONObject().put("access_token", "fixture").put("refresh_token", "rotate")
            .put("token_type","Bearer").put("scope", SCOPES).put("expires_in", 3600);
        Session session = new Session(CLIENT, "digest", grant, HOST, pending.nonce, () -> clock[0]);
        check(!session.needsRefresh() && !pending.expired());
        clock[0] += 3_600_000L;
        check(session.needsRefresh() && pending.expired());
        reject(() -> pending.callback("/auth/callback?state=" + pending.state + "&code=abc", "127.0.0.1:4141"));
        JSONObject nested = new JSONObject().put("error", new JSONObject().put("code", "invalid_grant")
            .put("param", "input[0].role").put("message", "untrusted diagnostic"));
        ChatPlanClient.HttpFailure route = new ChatPlanClient.HttpFailure(401, nested, "req_demo", false);
        check(!route.terminalRefresh && "invalid_grant".equals(route.code) && "input[0].role".equals(route.param));
        check(route.diagnostic().contains("req_demo") && !route.diagnostic().contains("untrusted"));
        check(new ChatPlanClient.HttpFailure(400, nested, null, true).terminalRefresh);
        check(!new ChatPlanClient.HttpFailure(503, nested, null, true).terminalRefresh);
        JSONObject plain = new JSONObject().put("error", "refresh_token_expired");
        check(new ChatPlanClient.HttpFailure(400, plain, null, true).terminalRefresh);
        JSONObject detail = new JSONObject().put("detail", "do not log");
        ChatPlanClient.HttpFailure denied = new ChatPlanClient.HttpFailure(401, detail, "invalid header!", false);
        check(!denied.terminalRefresh && "detail".equals(denied.shape) && denied.requestId.isEmpty());
        System.out.println("PASS simulated deep sleep, route/refresh errors and redacted diagnostics");
    }
    private static ChatPlanClient.RegistrationRetry firstExchangeFails(ChatPlanClient client, ChatPlanClient.Browser browser)
            throws Exception {
        try {
            client.authorize(HOST, null, null, false, null, true, browser);
            throw new AssertionError("Expected a registration retry");
        } catch (ChatPlanClient.RegistrationRetry retry) { return retry; }
    }

    private static void blocked(ChatPlanClient client, Session old) throws Exception {
        int before = Mock.connections;
        check(!old.usable());
        reject(() -> client.models(old));
        reject(() -> client.answer(old, "test", "hello"));
        reject(() -> client.refresh(old));
        check(before == Mock.connections);
    }

    private static void isolation(ChatPlanClient client, ChatPlanClient.Browser browser, Session previous)
            throws Exception {
        Session again = client.authorize(HOST, CLIENT, previous.subject, false, null, true, browser);
        check(again.usable() && !again.sessionId.equals(previous.sessionId));
        check(UUID.fromString(again.sessionId).version() == 4);
        String profile = previous.profileId("salt");
        check(profile.matches("[A-Za-z0-9_-]{43}") && profile.equals(again.profileId("salt")));
        check(!profile.equals(again.profileId("different")));
        reject(() -> again.profileId(""));
        int connections = Mock.connections;
        try (ChatPlanConversation chat = new ChatPlanConversation(again, "chat", "test", System::currentTimeMillis)) {
            reject(() -> client.answer(again, "other", "hello", chat, "chat", () -> true));
            reject(() -> client.answer(again, "test", "hello", chat, "other", () -> true));
            reject(() -> client.answer(again, "test", "hello", chat, "chat", () -> false));
            check(Mock.connections == connections);
            Mock.beforeWrite = chat::close;
            reject(() -> client.answer(again, "test", "hello", chat, "chat", () -> true));
            check(Mock.connections == connections + 1 && Mock.lastBody.size() == 0);
            Mock.beforeWrite = null;
        }
        Mock.status = 503;
        reject(() -> client.refresh(again));
        check(!again.usable() && again.canRetryRefresh() && again.needsRefresh());
        reject(() -> client.answer(again, "test", "hello"));
        Mock.status = 200;
        Mock.refreshIdentity = jwt("RS256", claims(null));
        Session refreshed = client.refresh(again);
        check(refreshed.usable() && refreshed.sessionId.equals(again.sessionId));
        blocked(client, again);

        Mock.signInSubject = "another";
        reject(() -> client.authorize(HOST, CLIENT, previous.subject, false, null, true, browser));
        Session other = client.authorize(HOST, null, null, false, null, true, browser);
        check(!profile.equals(other.profileId("salt")));
        Mock.signInSubject = "person";
        String valid = jwt("RS256", claims(null));
        int signature = valid.lastIndexOf('.') + 1;
        String damaged = valid.substring(0, signature) + (valid.charAt(signature) == 'A' ? "B" : "A")
            + valid.substring(signature + 1);
        for (String invalid : Arrays.asList(
                jwt("RS256", claims(null).put("sub", "another")),
                jwt("RS256", claims(null).put("aud", "different")),
                jwt("RS256", claims(null).put("iss", "https://invalid.test")),
                jwt("RS256", claims(null).put("exp", NOW - 1)),
                jwt("RS256", claims("different")), damaged, "")) {
            Session current = client.authorize(HOST, CLIENT, previous.subject, false, null, true, browser);
            Mock.refreshIdentity = invalid;
            reject(() -> client.refresh(current));
            check(current.latest() == current && current.uncertainRotation);
            blocked(client, current);
        }

        // ID token and unchanged scope may both be omitted on refresh.
        Session bound = client.authorize(HOST, CLIENT, previous.subject, false, null, true, browser);
        Mock.refreshIdentity = null;
        Mock.refreshScope = null;
        Session rotated = client.refresh(bound);
        check(rotated.usable() && rotated.scope.equals(bound.scope) && rotated.sessionId.equals(bound.sessionId));
        Session limited = client.authorize(HOST, CLIENT, previous.subject, false, null, true, browser);
        Mock.refreshScope = "openid resource.invoke";
        Session denied = client.refresh(limited);
        check(limited.latest() == denied && !denied.uncertainRotation);
        blocked(client, limited);
        blocked(client, denied);
        Mock.refreshScope = SCOPES;
        check(Mock.sends == 1);
        System.out.println("PASS fresh login IDs, verified refresh identity, stale sessions and reduced scopes");
    }

    public static void main(String[] args) throws Exception {
        for (String id : Arrays.asList("app.artsoul.pulse.connected", "app.artsoul.pulse.online")) {
            String page = ChatPlanClient.callbackPage(id, true, true);
            check(page.contains("intent://signin#Intent;scheme=artsoulpulse;package=" + id + ";end"));
            check(!page.contains("<script") && !page.contains("http") && !page.contains("code="));
            check(!page.contains("state=") && !page.contains("client_id") && !page.contains("token"));
            check(ChatPlanClient.callbackPage(id, false, false).contains("Вход не завершён"));
        }
        for (String other : Arrays.asList(null, "app.artsoul.pulse.offline", "x;end", "app.artsoul.pulse.online\"")) {
            check(!ChatPlanClient.callbackPage(other, false, true).contains("href="));
        }
        System.out.println("PASS static browser return to a package-bound Connected app");
        sleepAndErrors();
        signatures();
        callbacks();
        inference();
        System.out.println("PASS PKCE + callback validation, synthetic RSA/JWKS, scopes, SSE completion");
        URL.setURLStreamHandlerFactory(protocol -> {
            if (!protocol.equals("https")) return null;
            return new URLStreamHandler() {
                @Override protected URLConnection openConnection(URL url) { return new Mock(url); }
            };
        });
        try (ChatPlanClient client = new ChatPlanClient(System::currentTimeMillis)) {
            List<Map<String,String>> launches = new ArrayList<>();
            ChatPlanClient.Browser browser = url -> {
                try {
                    Map<String,String> fields = parse(new URI(url).getRawQuery());
                    launches.add(fields);
                    Mock.nonce = fields.get("nonce");
                    Mock.challenge = fields.get("code_challenge");
                    Mock.redirect = fields.get("redirect_uri");
                    URI callback = new URI(Mock.redirect);
                    check("127.0.0.1".equals(callback.getHost()));
                    try (Socket local = new Socket(callback.getHost(), callback.getPort())) {
                        String issued = DYNAMIC.equals(fields.get("client_id")) ? "&client_id=" + CLIENT : "";
                        String request = "GET /auth/callback?state=" + fields.get("state") + "&code=demo" + launches.size() + issued
                            + " HTTP/1.1\r\nHost: " + callback.getAuthority() + "\r\n\r\n";
                        local.getOutputStream().write(request.getBytes(StandardCharsets.US_ASCII));
                    }
                } catch (Exception failure) { throw new AssertionError(failure); }
            };
            Mock.status = 400;
            ChatPlanClient.RegistrationRetry retry = firstExchangeFails(client, browser);
            check(retry.available() && retry.matches(CLIENT) && launches.size() == 1);
            reject(() -> client.authorize(HOST, CLIENT, "saved", false, retry, true, browser));
            reject(() -> client.authorize("different", null, null, false, retry, true, browser));
            check(launches.size() == 1);
            Mock.status = 200;
            Session first = client.authorize(HOST, null, null, false, retry, true, browser);
            check(first.client.equals(CLIENT) && !retry.available() && launches.size() == 2);
            check(DYNAMIC.equals(launches.get(0).get("client_id")));
            check(CLIENT.equals(launches.get(1).get("client_id")) && !launches.get(1).containsKey("agent_name_hint"));
            for (String key : Arrays.asList("state", "nonce", "code_challenge")) {
                check(!launches.get(0).get(key).equals(launches.get(1).get(key)));
            }
            reject(() -> client.authorize(HOST, null, null, false, retry, true, browser));
            check(launches.size() == 2);
            Mock.status = 400;
            ChatPlanClient.RegistrationRetry another = firstExchangeFails(client, browser);
            try {
                client.authorize(HOST, null, null, false, another, true, browser);
                throw new AssertionError("Expected failed retry");
            } catch (ChatPlanClient.HttpFailure failure) {
                check("invalid_grant".equals(failure.code) && !another.available());
            }
            long[] clock = { 0 };
            try (ChatPlanClient timed = new ChatPlanClient(() -> clock[0])) {
                ChatPlanClient.RegistrationRetry expired = firstExchangeFails(timed, browser);
                clock[0] += 600_000L;
                reject(() -> timed.authorize(HOST, null, null, false, expired, true, browser));
                check(!expired.available());
            }
            check(launches.size() == 5 && Mock.sends == 0);
            System.out.println("PASS first invalid_grant, explicit single retry, fresh PKCE/state/nonce, account isolation and expiry");
            Mock.status = 401;
            try {
                client.models(first);
                throw new AssertionError("Expected a route error");
            } catch (ChatPlanClient.HttpFailure route) {
                check(!route.terminalRefresh && "invalid_grant".equals(route.code) && "scope".equals(route.param));
                check("req_synthetic".equals(route.requestId) && !route.diagnostic().contains("private"));
            }
            Session invalid = new Session(CLIENT, "digest", new JSONObject().put("access_token", "synthetic")
                .put("refresh_token", "first").put("token_type","Bearer").put("scope", SCOPES)
                .put("expires_in", 3600), HOST, "fixture", System::currentTimeMillis);
            try {
                client.refresh(invalid);
                throw new AssertionError("Expected a terminal grant error");
            } catch (ChatPlanClient.HttpFailure grant) {
                check(grant.terminalRefresh && invalid.latest().uncertainRotation);
            }
            Mock.status = 200;
            blocked(client, invalid);
            Mock.refreshIdentity = jwt("RS256", claims(launches.get(1).get("nonce")));
            Session renewed = client.refresh(first);
            check(!renewed.refresh.equals(first.refresh) && renewed.sessionId.equals(first.sessionId));
            Map<String,String> models = client.models(renewed);
            check(models.size() == 1 && "Test".equals(models.get("test")) && Mock.sends == 0);
            check(client.answer(renewed, "test", "hello").equals("Hello") && Mock.sends == 1);
            // The UI can still hold the previous session when logout is queued.
            check(first.latest() == renewed && !first.latest().uncertainRotation);
            blocked(client, first);
            client.revoke(first);
            check(Mock.revocations == 1);
            blocked(client, renewed);
            isolation(client, browser, first);
            Mock.identityOnly = true;
            Session local = client.authorize(HOST, null, null, false, null, true, browser);
            check(local.subject.equals(first.subject) && local.client.equals(CLIENT));
            check(local.access == null && local.refresh == null && !local.usable());
            blocked(client, local);
            Mock.signInSubject = "another";
            reject(() -> client.authorize(HOST, CLIENT, local.subject, true, null, true, browser));
            Mock.signInSubject = "person";
            Mock.identityOnly = false;
            Session upgraded = client.authorize(HOST, CLIENT, local.subject, true, null, true, browser);
            Map<String,String> request = launches.get(launches.size() - 1);
            check("consent".equals(request.get("prompt")) && CLIENT.equals(request.get("client_id")));
            check(!request.containsKey("agent_name_hint") && SCOPES.equals(request.get("scope")));
            check(upgraded.usable() && !upgraded.sessionId.equals(local.sessionId));
            check(upgraded.profileId("salt").equals(local.profileId("salt")));
            int before = Mock.connections;
            client.revoke(local);
            check(Mock.connections == before && Mock.sends == 1);
            System.out.println("PASS verified identity-only sign-in and explicit same-profile consent upgrade");
        }
        System.out.println("PASS local loopback + mocked HTTPS exchange, model catalog, rotation, single response, revocation");
    }
}
