package app.artsoul.pulse.preview;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.math.BigInteger;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.RSAPublicKeySpec;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.LongSupplier;

/** Android-independent validation and serialization for the direct public client. */
final class ChatPlanProtocol {
    static final String ISSUER = "https://auth.openai.com";
    static final String RESOURCE = "https://api.openai.com/v1";
    static final String DYNAMIC = "dynamic_agent_client";
    static final String SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
    static final String USAGE_LIMIT = "subscription_sharing_usage_limit_exceeded";
    private static final SecureRandom RANDOM = new SecureRandom();

    static void require(boolean valid) throws IOException {
        if (!valid) throw new IOException("Invalid ChatGPT plan response");
    }

    private static String base64(byte[] value) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }

    static String digest(String value) throws Exception {
        return base64(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    private static String random() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return base64(bytes);
    }

    private static boolean same(String a, String b) {
        return a != null && b != null && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8),
            b.getBytes(StandardCharsets.UTF_8));
    }

    static String form(String... fields) throws Exception {
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < fields.length; i += 2) {
            if (fields[i + 1] == null) continue;
            if (body.length() > 0) body.append('&');
            body.append(fields[i]).append('=').append(URLEncoder.encode(fields[i+1], "UTF-8"));
        }
        return body.toString();
    }

    static final class Denied extends IOException {}
    static final class UsageLimit extends IOException {}
    static final class Attempt {
        final String state = random(), nonce = random(), verifier = random();
        final String redirect, client, authorization;
        final LongSupplier elapsed;
        final long started;
        private boolean consumed;

        Attempt(int port, String host, String savedClient, boolean consent) throws Exception {
            this(port, host, savedClient, consent, System::currentTimeMillis);
        }

        Attempt(int port, String host, String savedClient, boolean consent, LongSupplier elapsed) throws Exception {
            this.elapsed = elapsed;
            started = elapsed.getAsLong();
            require(port > 0 && port <= 65535 && host.matches("urn:uuid:[a-f0-9-]{36}"));
            require(savedClient == null || issued(savedClient));
            redirect = "http://127.0.0.1:" + port + "/auth/callback";
            client = savedClient;
            authorization = ISSUER + "/api/accounts/authorize?" + form(
                "client_id", client == null ? DYNAMIC : client,
                "agent_name_hint", client == null ? "ArtSoul Pulse" : null,
                "ext_agent_host_id", host, "response_type", "code", "redirect_uri", redirect,
                "scope", SCOPES, "resource", RESOURCE, "state", state, "nonce", nonce,
                "code_challenge_method", "S256", "code_challenge", digest(verifier),
                "prompt", consent && client != null ? "consent" : null);
        }

        boolean consumed() { return consumed; }
        boolean expired() { return elapsed.getAsLong() - started >= 600_000L; }

        private boolean issued(String id) {
            return id != null && !id.equals(DYNAMIC) && id.matches("[a-zA-Z0-9._~-]{1,256}");
        }

        // Host and path are checked independently of the untrusted callback parameters.
        Grant callback(String target, String authority) throws Exception {
            require(!consumed && !expired() && target.length() <= 8192);
            URI uri = new URI(target);
            require(uri.getScheme() == null && uri.getRawAuthority() == null && uri.getFragment() == null
                && "/auth/callback".equals(uri.getRawPath()) && uri.getRawQuery() != null
                && new URI(redirect).getRawAuthority().equals(authority));
            Map<String,String> params = new HashMap<>();
            for (String item : uri.getRawQuery().split("&")) {
                int split = item.indexOf('=');
                require(split > 0);
                String key = URLDecoder.decode(item.substring(0, split), "UTF-8");
                String value = URLDecoder.decode(item.substring(split + 1), "UTF-8");
                require(params.put(key, value) == null);
            }
            require(same(state, params.get("state")));
            consumed = true;
            if (params.containsKey("error")) throw new Denied();
            String id = params.containsKey("client_id") ? params.get("client_id") : client;
            require(issued(id) && (client == null || same(id, client)));
            String code = params.get("code");
            require(code != null && !code.isEmpty() && code.length() <= 4096);
            return new Grant(id, form("grant_type", "authorization_code", "client_id", id,
                "code", code, "code_verifier", verifier, "redirect_uri", redirect, "resource", RESOURCE));
        }
    }

    static final class Grant {
        final String client, body;
        Grant(String client, String body) { this.client = client; this.body = body; }
    }

    static String string(JSONObject object, String key) throws Exception {
        Object value = object.get(key);
        require(value instanceof String && !((String) value).trim().isEmpty());
        return (String) value;
    }

    static long integer(JSONObject object, String key) throws Exception {
        Object value = object.get(key);
        require(value instanceof Integer || value instanceof Long);
        return ((Number) value).longValue();
    }

    private static JSONObject jwtPart(String encoded) throws Exception {
        return new JSONObject(new String(Base64.getUrlDecoder().decode(encoded), StandardCharsets.UTF_8));
    }

    /** Return a host-bound subject digest. No email, ID token or raw subject enters preferences. */
    static String identity(String token, JSONObject jwks, String client, String nonce, String host, long now)
            throws Exception {
        return identity(token, jwks, client, nonce, host, now, false);
    }

    private static String identity(String token, JSONObject jwks, String client, String nonce, String host,
            long now, boolean refresh) throws Exception {
        require(token.length() <= 65536);
        String[] parts = token.split("\\.", -1);
        require(parts.length == 3);
        JSONObject header = jwtPart(parts[0]);
        require("RS256".equals(header.getString("alg")) && !header.has("crit"));
        String kid = string(header, "kid");
        JSONArray keys = jwks.getJSONArray("keys");
        JSONObject key = null;
        for (int i = 0; i < keys.length(); i++) {
            JSONObject candidate = keys.getJSONObject(i);
            if (!kid.equals(candidate.optString("kid"))) continue;
            require(key == null && "RSA".equals(candidate.getString("kty"))
                && "RS256".equals(candidate.optString("alg","RS256"))
                && "sig".equals(candidate.optString("use","sig")));
            key = candidate;
        }
        require(key != null);
        BigInteger n = new BigInteger(1, Base64.getUrlDecoder().decode(string(key, "n")));
        BigInteger e = new BigInteger(1, Base64.getUrlDecoder().decode(string(key, "e")));
        require(n.bitLength() >= 2048 && n.bitLength() <= 8192 && e.bitLength() <= 32);
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initVerify(KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(n, e)));
        signature.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        require(signature.verify(Base64.getUrlDecoder().decode(parts[2])));
        JSONObject claims = jwtPart(parts[1]);
        // OIDC Core 12.2 allows a refreshed ID token to omit the original nonce.
        if (!refresh || claims.has("nonce")) require(same(nonce, string(claims, "nonce")));
        require(ISSUER.equals(string(claims,"iss"))
            && integer(claims, "exp") > now && integer(claims, "iat") <= now + 60
            && (!claims.has("nbf") || integer(claims, "nbf") <= now));
        JSONArray audiences = claims.optJSONArray("aud");
        if (audiences == null) require(client.equals(string(claims, "aud")));
        else {
            boolean found = false;
            for (int i = 0; i < audiences.length(); i++) found |= client.equals(audiences.get(i));
            require(found && (audiences.length() == 1 || claims.has("azp")));
        }
        if (claims.has("azp")) require(client.equals(string(claims, "azp")));
        return digest(host + "\n" + client + "\n" + string(claims, "sub"));
    }

    static boolean permitted(String scopes) {
        String scope = " " + scopes + " ";
        return scope.contains(" chatgpt.tokens.use.direct ") && scope.contains(" resource.invoke ");
    }

    static final class Session {
        final String client, subject, access, refresh, scope, sessionId;
        private final String host, nonce;
        private final LongSupplier elapsed;
        private final long expires;
        // The serialized network queue publishes the successor before the UI callback.
        // Sign-out can therefore revoke the most recent grant even with a stale UI snapshot.
        private volatile Session successor;
        private volatile boolean revoked, refreshDeferred;
        volatile boolean uncertainRotation;
        Session(String client, String subject, JSONObject response, String host, String nonce,
                LongSupplier elapsed) throws Exception {
            this(client, subject, response, host, nonce, elapsed, null);
        }
        private Session(String client, String subject, JSONObject response, String host, String nonce,
                LongSupplier elapsed, Session previous) throws Exception {
            this.elapsed = elapsed;
            this.client = client;
            this.subject = subject;
            this.host = host;
            this.nonce = nonce;
            sessionId = previous == null ? UUID.randomUUID().toString() : previous.sessionId;
            scope = response.has("scope") ? string(response, "scope")
                : previous == null ? "" : previous.scope;
            // An ID token is already verified for this client, nonce, issuer,
            // subject and host before authorize() constructs this session. A
            // declined plan permission is still a valid local sign-in.
            if (!permitted(scope)) {
                access = null;
                refresh = response.has("refresh_token") ? string(response, "refresh_token") : null;
                expires = 0;
                return;
            }
            require("Bearer".equalsIgnoreCase(string(response, "token_type")));
            access = string(response, "access_token");
            require(access.matches("[A-Za-z0-9._~+/=-]+"));
            refresh = string(response, "refresh_token");
            long seconds = integer(response, "expires_in");
            require(seconds > 0 && seconds <= 86400);
            expires = elapsed.getAsLong() + seconds * 1000L;
        }
        boolean needsRefresh() { return refreshDeferred || expires - elapsed.getAsLong() < 60_000L; }
        String profileId(String installSalt) throws Exception {
            // subject is already a digest of the host, issued workspace client and verified subject.
            require(installSalt != null && !installSalt.isEmpty());
            return digest("pulse-plan-profile-v1\n" + ISSUER + "\n" + installSalt + "\n" + subject);
        }
        boolean usable() {
            return successor == null && !uncertainRotation && !revoked && permitted(scope);
        }
        boolean canRetryRefresh() { return refreshDeferred && successor == null && !revoked && permitted(scope); }
        void deferRefresh() { refreshDeferred = true; }
        synchronized void beginRotation() throws IOException {
            require(usable() || canRetryRefresh());
            refreshDeferred = false;
            uncertainRotation = true;
        }
        void markRevoked() { revoked = true; }
        Session rotate(JSONObject tokens, JSONObject jwks, long now) throws Exception {
            require(successor == null && uncertainRotation && !revoked);
            // A refresh need not return an ID token. If present, verify before installing any credentials.
            if (tokens.has("id_token")) {
                String binding = identity(string(tokens, "id_token"), jwks, client, nonce, host, now, true);
                require(same(subject, binding));
            }
            successor = new Session(client, subject, tokens, host, nonce, elapsed, this);
            return successor;
        }
        Session latest() {
            Session current = this;
            while (current.successor != null) current = current.successor;
            return current;
        }
    }

    static Map<String,String> catalog(JSONObject document) throws Exception {
        JSONArray models = document.getJSONArray("models");
        Map<String,String> result = new LinkedHashMap<>();
        for (int i = 0; i < models.length(); i++) {
            JSONObject model = models.getJSONObject(i);
            if (!"list".equals(model.optString("visibility"))) continue;
            String slug = string(model, "slug"), name = string(model, "display_name");
            require(slug.matches("[a-zA-Z0-9._:-]{1,128}") && name.length() <= 150);
            result.put(slug, name);
        }
        require(!result.isEmpty());
        return result;
    }

    static String request(String slug, String text) throws Exception {
        return request(slug, text, new JSONArray());
    }

    static String request(String slug, String text, JSONArray history) throws Exception {
        require(!text.trim().isEmpty() && text.length() <= 8192);
        JSONObject turn = new JSONObject().put("role", "user").put("content", text);
        return new JSONObject().put("model", slug).put("input", history.put(turn))
            .put("store", false).put("stream", true).toString();
    }

    /** Accept only complete text responses. Intermediate fragments never reach the bridge. */
    static String response(BufferedReader reader) throws Exception {
        StringBuilder data = new StringBuilder(), answer = new StringBuilder();
        for (String line; (line = reader.readLine()) != null;) {
            if (line.startsWith("data:")) data.append(line.substring(5).trim()).append('\n');
            if (!line.isEmpty() || data.length() == 0) continue;
            JSONObject event = new JSONObject(data.toString());
            data.setLength(0);
            String type = event.getString("type");
            switch (type) {
                case "response.output_text.delta":
                    answer.append(event.getString("delta"));
                    require(answer.length() <= 65536);
                    break;
                case "response.completed":
                    require(!answer.toString().trim().isEmpty());
                    return answer.toString();
                case "error":
                case "response.failed":
                case "response.incomplete":
                    JSONObject response = event.optJSONObject("response");
                    JSONObject error = (response == null ? event : response).optJSONObject("error");
                    if (USAGE_LIMIT.equals((error == null ? event : error).optString("code"))) throw new UsageLimit();
                    throw new IOException();
                default: break;
            }
        }
        throw new IOException();
    }
}
