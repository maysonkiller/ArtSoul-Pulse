package app.artsoul.pulse.preview;

import java.net.InetAddress;
import java.net.URI;

public class VoiceReaderTest {
    private static void check(boolean okay, String message) {
        if (!okay) throw new AssertionError(message);
    }

    public static void main(String[] args) throws Exception {
        for (String page : new String[] {
            "https://en.wikipedia.org/wiki/New_York_City",
            "https://ru.wikipedia.org/wiki/%D0%9A%D0%B0%D0%B7%D0%B0%D0%BD%D1%8C",
            "https://ru.wikipedia.org/wiki/Чёрное_море",
            "https://developer.android.com/guide/components/activities/intro-activities",
            "https://developer.android.com/reference/android/view/View",
            "https://support.apple.com/guide/iphone/intro/ios",
            "https://support.apple.com/en-us/118107"
        }) check(VoiceReaderPolicy.article(page) != null, page);
        for (String blocked : new String[] {
            null, "", "http://en.wikipedia.org/wiki/Paris", "https://en.wikipedia.org:443/wiki/Paris",
            "https://en.wikipedia.org:/wiki/Paris", "https://fr.wikipedia.org/wiki/Paris",
            "https://en.wikipedia.org.evil.example/wiki/Paris", "https://en.wikipedia.org/wiki/login",
            "https://en.wikipedia.org/wiki/A?login", "https://en.wikipedia.org/wiki/A#section",
            "https://en.wikipedia.org/wiki/Special:Random", "https://en.wikipedia.org/wiki/%2e%2e",
            "https://en.wikipedia.org/wiki/A%2FB", "https://en.wikipedia.org/wiki/%5Cfoo",
            "https://en.wikipedia.org/wiki/%62ank", "https://en.wikipedia.org/wiki/PayPal",
            "https://en.wikipedia.org/wiki/%252f", "https://en.wikipedia.org/wiki/A%00",
            "https://en.wikipedia.org/wiki/A%25", "https://en.wikipedia.org/wiki/a\u202eb",
            "https://user@en.wikipedia.org/wiki/A", "https://127.0.0.1/wiki/A",
            "https://[::1]/wiki/A", "file:///tmp/x", "content://device/path",
            "javascript:alert(1)", "https://support.apple.com/account",
            "https://developer.android.com/guide/../login", "https://developer.android.com/guide/oauth/foo"
        }) check(VoiceReaderPolicy.article(blocked) == null, blocked);
        URI base = VoiceReaderPolicy.article("https://en.wikipedia.org/wiki/A");
        check(VoiceReaderPolicy.resolve(base, "/wiki/B").toString().equals("https://en.wikipedia.org/wiki/B"), "relative");
        for (String location : new String[] {
            null, "", "http://en.wikipedia.org/wiki/B", "https://ru.wikipedia.org/wiki/B",
            "//evil.example.org/wiki/A", "javascript:void(0)", "https://127.0.0.1/wiki/A", "/wiki/login"
        }) check(VoiceReaderPolicy.resolve(base, location) == null, location);
        for (String ip : new String[] {
            "127.0.0.1", "169.254.169.254", "10.0.0.1", "172.20.2.3", "192.168.3.4",
            "100.64.5.6", "192.0.2.5", "198.18.1.1", "203.0.113.1", "239.255.0.1", "::",
            "::1", "fc00::1", "fd00::2", "fe80::a", "2001:db8::1", "2002::1", "ff00::1"
        }) check(!VoiceReaderPolicy.publicAddress(InetAddress.getByName(ip)), ip);
        check(VoiceReaderPolicy.publicAddress(InetAddress.getByName("8.8.8.8")), "public IPv4");
        check(VoiceReaderPolicy.publicAddress(InetAddress.getByName("2606:4700:4700::1111")), "public IPv6");
        String[] english = {"scroll up", "please scroll down", "Top", "Bottom.", "Go back", "Forward", "Stop!"};
        String[] russian = {"Прокрути вверх", "вниз", "В начало", "В конец", "Назад", "Вперёд", "Стоп"};
        for (int i = 0; i < english.length; i++) {
            check(VoiceReaderPolicy.command(english[i]) == VoiceReaderPolicy.Command.values()[i], english[i]);
            check(VoiceReaderPolicy.command(russian[i]) == VoiceReaderPolicy.Command.values()[i], russian[i]);
        }
        for (String command : new String[] {null, "", "open", "click link", "submit", "да", "нажми", "продолжай", "down and open"}) {
            check(VoiceReaderPolicy.command(command) == VoiceReaderPolicy.Command.UNKNOWN, command);
        }
        System.out.println("Reader route, redirect, IP range and bilingual command tests passed");
    }
}
