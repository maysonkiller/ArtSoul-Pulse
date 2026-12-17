package app.artsoul.pulse.preview;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

/** In-process HTTP fixtures. The test JVM cannot open real HTTP(S) connections. */
public final class ChatPlanNetworkTest {
    private static final String ENDPOINT = "https://api64.ipify.org?format=json";
    private static final String JSON = "application/json";
    private static final String V4 = "8.8.8.8", V6 = "2606:4700:1:2:3:4:5:6";
    private static int status = 200, requests;
    private static String type = JSON, body;

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("Unexpected network check result");
    }

    private static final class Mock extends HttpsURLConnection {
        Mock(URL url) {
            super(url);
            check(ENDPOINT.equals(url.toExternalForm()));
        }
        @Override public void connect() {}
        @Override public void disconnect() {}
        @Override public boolean usingProxy() { return false; }
        @Override public String getCipherSuite() { return ""; }
        @Override public Certificate[] getLocalCertificates() { return null; }
        @Override public Certificate[] getServerCertificates() { return null; }
        @Override public int getResponseCode() {
            requests++;
            check("GET".equals(getRequestMethod()) && !getDoOutput());
            check(!getInstanceFollowRedirects() && !getUseCaches());
            check(getConnectTimeout() > 0 && getConnectTimeout() <= 5000);
            check(getReadTimeout() > 0 && getReadTimeout() <= 5000);
            for (String name : new String[] {"Authorization", "Proxy-Authorization", "Cookie", "Referer"}) {
                String value = getRequestProperty(name);
                check(value == null || value.isEmpty());
            }
            return status;
        }
        @Override public String getContentType() { return type; }
        @Override public String getHeaderField(String key) {
            return "Content-Type".equalsIgnoreCase(key) ? type : null;
        }
        @Override public InputStream getInputStream() throws IOException {
            if (body == null) throw new IOException("Synthetic connection loss");
            // No advertised content length. The reader must enforce the limit itself.
            return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static String document(String value) { return "{\"ip\":\"" + value + "\"}"; }

    private static void accept(String value) throws Exception {
        body = document(value);
        int before = requests;
        try (ChatPlanNetwork network = new ChatPlanNetwork()) {
            check(value.equals(network.lookup()));
        }
        check(requests == before + 1);
    }

    private static void reject(String response) {
        body = response;
        try (ChatPlanNetwork network = new ChatPlanNetwork()) {
            network.lookup();
            throw new AssertionError("Invalid response accepted");
        } catch (Exception expected) { /* Fail closed. */ }
    }

    public static void main(String[] args) throws Exception {
        URL.setURLStreamHandlerFactory(protocol -> {
            if (!"https".equals(protocol) && !"http".equals(protocol)) return null;
            return new URLStreamHandler() {
                @Override protected URLConnection openConnection(URL url) { return new Mock(url); }
            };
        });
        accept(V4);
        type = JSON + "; charset=utf-8";
        accept(V6);
        type = "text/html";
        reject(document(V4));
        type = JSON;
        for (int code : new int[] {204, 301, 302, 307, 401, 429, 503}) {
            status = code;
            reject(document(V4));
        }
        status = 200;
        for (String invalid : new String[] {
                "", "localhost", "example.invalid", "127.1", "010.0.0.1", "256.0.0.1", "1.2.3.4:80",
                "0.0.0.0", "10.1.1.1", "100.64.0.1", "127.0.0.1", "169.254.1.1", "172.31.0.1",
                "192.168.0.1", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.1",
                "224.1.1.1", "255.255.255.255", "::", "::1", "fc00::1", "fe80::1", "ff02::1",
                "::ffff:8.8.8.8", "::ffff:808:808", "2001:db8::1", "2606::1::2", "2606::1%lo"
        }) reject(document(invalid));
        for (String invalid : new String[] {null, "", "{", "{}", "{\"ip\":123}", "{\"ip\":null}",
                "{\"ip\":\"" + V4 + "\",\"extra\":1}"}) reject(invalid);
        char[] spaces = new char[257 - document(V4).length()];
        Arrays.fill(spaces, ' ');
        reject(new String(spaces) + document(V4));

        body = document(V4);
        ChatPlanNetwork closed = new ChatPlanNetwork();
        closed.close();
        int before = requests;
        try {
            closed.lookup();
            throw new AssertionError("Closed check accepted");
        } catch (Exception expected) { check(before == requests); }
        System.out.println("PASS offline HTTPS checks, public address filters, response limits and cancellation");
    }
}
