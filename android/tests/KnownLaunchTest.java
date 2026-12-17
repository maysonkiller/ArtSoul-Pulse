package app.artsoul.pulse.preview;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Objects;

/** Keep the bridge vocabulary closed, including case, whitespace and argument boundaries. */
public final class KnownLaunchTest {
    private static void target(String kind, String primary, String alternative) {
        KnownLaunch launch = KnownLaunch.parse(kind);
        if (launch == null || !Objects.equals(primary, launch.primary) ||
                !Objects.equals(alternative, launch.alternative)) throw new AssertionError(kind);
    }

    private static void search(KnownLaunch destination, String query, String expected) {
        String actual = destination.searchURL(query);
        if (!Objects.equals(actual, expected)) throw new AssertionError(destination + " -> " + actual);
    }

    public static void main(String[] args) {
        if (KnownLaunch.values().length != 5) throw new AssertionError("Unexpected action");
        target("telegram", "org.telegram.messenger", "org.telegram.messenger.web");
        target("sms", null, null);
        target("youtube", "com.google.android.youtube", null);
        target("music", "com.google.android.apps.youtube.music", null);
        target("apple", "com.apple.android.music", null);
        for (String invalid : new String[]{null, "", "SMS", "sms ", " sms", "telegram\n",
                "telegram/@example", "sms?body=test", "smsto:", "youtube?q=test", "music:test",
                "apple\u200B", "org.telegram.messenger", "https://example.org/", "camera", "call"}) {
            if (KnownLaunch.parse(invalid) != null) throw new AssertionError("Unexpected launch");
        }
        search(KnownLaunch.YOUTUBE, "rock & roll", "https://www.youtube.com/results?search_query=rock%20%26%20roll");
        search(KnownLaunch.MUSIC, "A+B #1", "https://music.youtube.com/search?q=A%2BB%20%231");
        search(KnownLaunch.APPLE, " джаз ", "https://music.apple.com/search?term=%D0%B4%D0%B6%D0%B0%D0%B7");
        search(KnownLaunch.MUSIC, "https://example.org/?q=a&x=b",
            "https://music.youtube.com/search?q=https%3A%2F%2Fexample.org%2F%3Fq%3Da%26x%3Db");
        search(KnownLaunch.TELEGRAM, "@Example_1", "tg://resolve?domain=Example_1");
        search(KnownLaunch.TELEGRAM, "example", "tg://resolve?domain=example");
        for (String invalid : new String[]{"@login", "Share", "proxy", "Wallet", "12345", "@test",
                "example?start=run", "test1/posts", "test1&text=send", "https://t.me/test1"}) {
            search(KnownLaunch.TELEGRAM, invalid, null);
        }
        search(KnownLaunch.SMS, "example", null);
        for (KnownLaunch app : KnownLaunch.values()) {
            if (app.player() != (app == KnownLaunch.MUSIC || app == KnownLaunch.YOUTUBE || app == KnownLaunch.APPLE))
                throw new AssertionError("Unexpected player " + app);
            for (String invalid : new String[]{null, "", "   ", "a\tb", "a\nb", "a\u200Bb", "a\uD800",
                    String.join("", Collections.nCopies(201, "a"))}) {
                search(app, invalid, null);
            }
        }
        ArrayList<String> guesses = new ArrayList<>();
        if (!SpeechInput.first(guesses).isEmpty()) throw new AssertionError("Empty hypothesis");
        guesses.add("test");
        if (!"test".equals(SpeechInput.first(guesses))) throw new AssertionError("First hypothesis");
        guesses.set(0, String.join("", Collections.nCopies(4097, "a")));
        if (!SpeechInput.first(guesses).isEmpty()) throw new AssertionError("Oversized hypothesis");
        System.out.println("PASS app selection, fixed media searches, Telegram profiles and speech result limits");
    }
}
