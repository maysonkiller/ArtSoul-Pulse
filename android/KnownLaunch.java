package app.artsoul.pulse.preview;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/** Empty actions only. No package name, URI, recipient or message comes from the WebView. */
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

    Intent resolve(Context context) {
        if (this == SMS) {
            return new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }
        Intent launch = LauncherApp.mainForPackage(context, primary);
        if (launch == null && alternative != null) launch = LauncherApp.mainForPackage(context, alternative);
        return launch;
    }
}
