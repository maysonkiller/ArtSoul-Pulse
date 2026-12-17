package app.artsoul.pulse.preview;

import android.app.SearchManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;

/** Only predefined app destinations. Neither a package nor a URL comes from the WebView. */
enum KnownLaunch {
    TELEGRAM("telegram", "org.telegram.messenger", "org.telegram.messenger.web"),
    SMS("sms", null, null),
    YOUTUBE("youtube", "com.google.android.youtube", null),
    MUSIC("music", "com.google.android.apps.youtube.music", null),
    APPLE("apple", "com.apple.android.music", null);

    private final String kind;
    final String primary;
    final String alternative;

    KnownLaunch(String kind, String primary, String alternative) {
        this.kind = kind;
        this.primary = primary;
        this.alternative = alternative;
    }

    static KnownLaunch parse(String kind) {
        for (KnownLaunch app : values()) if (app.kind.equals(kind)) return app;
        return null;
    }

    boolean player() {
        return this == YOUTUBE || this == MUSIC || this == APPLE;
    }

    Intent resolve(Context context) {
        if (this == SMS) {
            return new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }
        Intent launch = LauncherApp.mainForPackage(context, primary);
        if (launch == null && alternative != null) launch = LauncherApp.mainForPackage(context, alternative);
        return launch;
    }

    // Keep profile boundaries in sync with validate('telegram') in www/core.js.
    // A Telegram profile can never contain a command, start parameter or message.
    String searchURL(String query) {
        if (query == null || query.length() > 400 || query.codePointCount(0, query.length()) > 200 ||
                query.matches("(?s).*[\\p{Cc}\\p{Cf}\\p{Cs}].*")) return null;
        String text = query.trim();
        if (text.isEmpty()) return null;
        if (this == TELEGRAM) {
            if (text.startsWith("@")) text = text.substring(1);
            if (!text.matches("(?i)[a-z][a-z0-9_]{3,30}[a-z0-9]") ||
                    text.matches("(?i)share|login|confirmphone|joinchat|addstickers|addemoji|addtheme|" +
                        "addlist|proxy|socks|setlanguage|settings|invoice|wallet|boost|giftcode|contact|" +
                        "auth|resolve|iv|privatepost|passport|msg_url|webapp|business|premium|stars")) return null;
            return "tg://resolve?domain=" + text;
        }
        String base;
        switch (this) {
            case MUSIC: base = "https://music.youtube.com/search?q="; break;
            case YOUTUBE: base = "https://www.youtube.com/results?search_query="; break;
            case APPLE: base = "https://music.apple.com/search?term="; break;
            default: return null;
        }
        try {
            return base + URLEncoder.encode(text, "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException impossible) { throw new AssertionError(impossible); }
    }

    Intent resolveSearch(Context context, String query) {
        if (query == null || this == SMS) return null;
        if (query.isEmpty()) return resolve(context);
        String url = searchURL(query);
        if (url == null) return null;
        Intent launch = resolve(context);
        if (launch == null) return null;
        // Restrict both routes to the launcher package even if a browser is
        // configured for all https links. Never open a website as a fallback.
        String target = launch.getComponent().getPackageName();
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url))
            .setPackage(target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (view.resolveActivity(context.getPackageManager()) != null) return view;
        if (!player()) return null;
        Intent search = new Intent(Intent.ACTION_SEARCH).setPackage(target)
            .putExtra(SearchManager.QUERY, query.trim()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return search.resolveActivity(context.getPackageManager()) != null ? search : null;
    }
}
