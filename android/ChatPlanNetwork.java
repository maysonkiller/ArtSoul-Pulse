package app.artsoul.pulse.preview;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.CookieHandler;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** One cancellable, anonymous lookup. The bridge owns the overall deadline. */
final class ChatPlanNetwork implements AutoCloseable {
    private static final String ENDPOINT = "https://api64.ipify.org?format=json";
    private static final int LIMIT = 256;
    private static final Pattern RESULT = Pattern.compile(
        "\\s*\\{\\s*\"ip\"\\s*:\\s*\"([0-9a-fA-F.:]{2,39})\"\\s*\\}\\s*");
    private volatile HttpsURLConnection active;
    private volatile boolean closed;

    @Override public void close() {
        closed = true;
        HttpsURLConnection connection = active;
        if (connection != null) new Thread(connection::disconnect, "pulse-network-stop").start();
    }

    private static void require(boolean ok) throws IOException {
        if (!ok) throw new IOException("Network check unavailable");
    }

    String lookup() throws Exception {
        // Never install, modify or use an application-wide HTTP cookie jar.
        require(!closed && CookieHandler.getDefault() == null);
        HttpsURLConnection connection = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        active = connection;
        try {
            require(!closed);
            connection.setInstanceFollowRedirects(false);
            connection.setAllowUserInteraction(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Cache-Control", "no-store");
            connection.setRequestProperty("User-Agent", "");
            require(connection.getResponseCode() == 200 && !closed);
            String mime = connection.getContentType();
            require(mime != null && mime.split(";", 2)[0].trim().equalsIgnoreCase("application/json"));
            require(connection.getContentLengthLong() <= LIMIT);
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            try (InputStream input = connection.getInputStream()) {
                byte[] chunk = new byte[128];
                for (int n; (n = input.read(chunk)) != -1;) {
                    require(!closed && data.size() + n <= LIMIT);
                    data.write(chunk, 0, n);
                }
            }
            Matcher result = RESULT.matcher(data.toString("US-ASCII"));
            require(!closed && result.matches());
            String address = result.group(1);
            require(address.indexOf(':') < 0 ? publicV4(address) : publicV6(address));
            return address;
        } finally {
            active = null;
            connection.disconnect();
        }
    }

    // Parse numeric literals only. Never hand a server-provided string to a resolver.
    private static boolean publicV4(String address) {
        String[] parts = address.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) return false;
            octets[i] = Integer.parseInt(parts[i]);
            if (octets[i] > 255) return false;
        }
        int a = octets[0], b = octets[1], c = octets[2];
        return !(a == 0 || a == 10 || a == 127 || a >= 224 ||
            a == 100 && b >= 64 && b < 128 || a == 169 && b == 254 ||
            a == 172 && b >= 16 && b < 32 ||
            a == 192 && (b == 168 || b == 0 && (c == 0 || c == 2) || b == 88 && c == 99) ||
            a == 198 && (b == 18 || b == 19 || b == 51 && c == 100) ||
            a == 203 && b == 0 && c == 113);
    }

    private static boolean publicV6(String address) {
        // Global unicast only. Reject mapped, mixed, scoped, tunnel and documentation forms.
        String[] halves = address.split("::", -1);
        if (halves.length > 2 || halves[0].isEmpty()) return false;
        String[] left = halves[0].split(":", -1);
        int count = 0;
        for (String half : halves) {
            if (half.isEmpty()) continue;
            for (String word : half.split(":", -1)) {
                if (!word.matches("[0-9a-fA-F]{1,4}")) return false;
                count++;
            }
        }
        if (halves.length == 1 ? count != 8 : count >= 8) return false;
        int a = Integer.parseInt(left[0], 16), b = left.length > 1 ? Integer.parseInt(left[1], 16) : 0;
        return a >= 0x2000 && a < 0x4000 && a != 0x2002 && a != 0x3ffe &&
            !(a == 0x2001 && (b < 0x200 || b == 0xdb8)) && !(a == 0x3fff && b < 0x1000);
    }
}
