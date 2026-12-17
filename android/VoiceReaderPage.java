package app.artsoul.pulse.preview;

import android.text.Html;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.URLSpan;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/**
 * Downloads one anonymous public document. Never pass the original markup to
 * WebView. Only escaped text and explicitly validated links reach the renderer.
 */
final class VoiceReaderPage {
    private static final int LIMIT = 2 * 1024 * 1024;
    private static final Pattern SKIP = Pattern.compile(
        "<(head|script|style|template|noscript|nav|footer|svg|iframe|form)\\b", Pattern.CASE_INSENSITIVE);
    final URI url;
    final String html;

    private VoiceReaderPage(URI url, String html) {
        this.url = url;
        this.html = html;
    }

    static VoiceReaderPage load(URI start) throws IOException {
        URI current = VoiceReaderPolicy.article(start.toASCIIString());
        for (int attempt = 0; attempt < 4 && current != null; attempt++) {
            if (Thread.currentThread().isInterrupted()) throw new IOException();
            InetAddress[] addresses = InetAddress.getAllByName(current.getHost());
            if (addresses.length == 0) throw new IOException();
            for (InetAddress address : addresses) {
                if (!VoiceReaderPolicy.publicAddress(address)) throw new IOException();
            }
            HttpsURLConnection connection = (HttpsURLConnection) current.toURL().openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(6000);
                connection.setReadTimeout(8000);
                connection.setRequestProperty("User-Agent", "ArtSoulPulseReader/1.0 (Android; public articles)");
                connection.setRequestProperty("Accept", "text/html");
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    current = VoiceReaderPolicy.resolve(current, connection.getHeaderField("Location"));
                    continue;
                }
                String type = connection.getContentType();
                if (status != HttpURLConnection.HTTP_OK || type == null ||
                        !"text/html".equalsIgnoreCase(type.split(";", 2)[0].trim()) ||
                        connection.getHeaderField("Content-Disposition") != null ||
                        connection.getContentLengthLong() > LIMIT) throw new IOException();
                try (InputStream input = connection.getInputStream()) {
                    ByteArrayOutputStream data = new ByteArrayOutputStream();
                    byte[] block = new byte[8192];
                    int size;
                    while ((size = input.read(block)) >= 0) {
                        if (Thread.currentThread().isInterrupted() || data.size() + size > LIMIT) throw new IOException();
                        data.write(block, 0, size);
                    }
                    String source = new String(data.toByteArray(), StandardCharsets.UTF_8);
                    return new VoiceReaderPage(current, render(current, source));
                }
            } finally { connection.disconnect(); }
        }
        throw new IOException();
    }

    // Discard common non-article regions for legibility. Security does not
    // depend on this pass: every character is escaped again after parsing.
    private static String body(String source) {
        Matcher skip = SKIP.matcher(source);
        StringBuilder text = new StringBuilder();
        int from = 0;
        while (skip.find(from)) {
            text.append(source, from, skip.start());
            String tag = skip.group(1).toLowerCase(Locale.ROOT);
            Pattern end = Pattern.compile("</" + tag + "\\s*>", Pattern.CASE_INSENSITIVE);
            Matcher closing = end.matcher(source);
            if (!closing.find(skip.end())) return text.toString();
            from = closing.end();
        }
        return text.append(source, from, source.length()).toString();
    }

    private static String render(URI base, String source) throws IOException {
        Spanned text = Html.fromHtml(body(source), Html.FROM_HTML_MODE_COMPACT);
        if (text.toString().trim().isEmpty()) throw new IOException();
        StringBuilder out = new StringBuilder("<!doctype html><meta charset=utf-8>"
            + "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; "
            + "style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">"
            + "<meta name=viewport content=\"width=device-width, initial-scale=1\">"
            + "<style>body{margin:20px auto;max-width:38em;padding:0 18px;"
            + "white-space:pre-wrap;overflow-wrap:anywhere;background:#10161e;color:#edf2f7;"
            + "font:19px/1.58 sans-serif}a{color:#76efd5}</style><body>");
        String plain = text.toString();
        URLSpan[] links = text.getSpans(0, text.length(), URLSpan.class);
        if (links.length < 5000) {
            Arrays.sort(links, (a,b) -> Integer.compare(text.getSpanStart(a), text.getSpanStart(b)));
            int from = 0;
            for (URLSpan link : links) {
                URI destination = VoiceReaderPolicy.resolve(base, link.getURL());
                if (destination == null) continue;
                int start = text.getSpanStart(link), end = text.getSpanEnd(link);
                if (start < from || start >= end) continue;
                out.append(TextUtils.htmlEncode(plain.substring(from, start))).append("<a href=\"")
                    .append(TextUtils.htmlEncode(destination.toASCIIString())).append("\">")
                    .append(TextUtils.htmlEncode(plain.substring(start, end))).append("</a>");
                from = end;
            }
            out.append(TextUtils.htmlEncode(plain.substring(from)));
        } else {
            out.append(TextUtils.htmlEncode(plain));
        }
        return out.append("</body>").toString();
    }
}
