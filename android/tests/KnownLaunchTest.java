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
        ArrayList<String> guesses = new ArrayList<>();
        if (!SpeechInput.first(guesses).isEmpty()) throw new AssertionError("Empty hypothesis");
        guesses.add("test");
        if (!"test".equals(SpeechInput.first(guesses))) throw new AssertionError("First hypothesis");
        guesses.set(0, String.join("", Collections.nCopies(4097, "a")));
        if (!SpeechInput.first(guesses).isEmpty()) throw new AssertionError("Oversized hypothesis");
        System.out.println("PASS known app allowlist, empty action boundaries and speech result limits");
    }
}
