package app.artsoul.pulse.preview;

import java.net.InetAddress;
import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** Only public article routes. This is intentionally narrower than a generic web hand-off. */
final class VoiceReaderPolicy {
    private static final Pattern PATH = Pattern.compile("/[\\p{L}\\p{N}.,_~()-]+(?:/[\\p{L}\\p{N}.,_~()-]+)*/?");
    private static final Pattern PRIVATE = Pattern.compile(
        "(?:^|/)(?:login|signin|sign-in|oauth|pay|wallet|account|checkout|download|auth|register)(?:/|$)"
        + "|bank|банк|сбер|тинькофф|плат[её]ж|парол|секретн|paypal|revolut|venmo|payment|transfer|password"
        + "|passphrase|passcode|secret|token|api[_-]?key|(?:\\d-?){16}");
    private static final Pattern FORBIDDEN = Pattern.compile("%(?:2f|5c|25|3f|23)", Pattern.CASE_INSENSITIVE);

    static URI article(String value) {
        if (value == null || value.length() > 512 || FORBIDDEN.matcher(value).find()) return null;
        try {
            URI uri = URI.create(value);
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || host == null || !host.equals(uri.getRawAuthority())
                    || uri.getRawQuery() != null || uri.getRawFragment() != null
                    || uri.toASCIIString().length() > 512) return null;
            String path = uri.getPath();
            if (!PATH.matcher(path).matches() || PRIVATE.matcher(path.toLowerCase(Locale.ROOT)).find()) return null;
            for (String part : path.split("/")) {
                if (part.equals(".") || part.equals("..")) return null;
            }
            if (host.equals("ru.wikipedia.org") || host.equals("en.wikipedia.org")) {
                return path.matches("/wiki/[^/]+") ? uri : null;
            }
            if (host.equals("developer.android.com")) {
                return path.matches("/(?:guide|develop|reference|training|topic|studio|design|about)/.+") ? uri : null;
            }
            if (host.equals("support.apple.com")) {
                return path.matches("/(?:guide|en-us|ru-ru)/.+") ? uri : null;
            }
        } catch (IllegalArgumentException ignored) { /* Refuse malformed URLs. */ }
        return null;
    }

    static URI resolve(URI base, String location) {
        if (location == null || location.isEmpty() || location.length() > 512) return null;
        try {
            URI target = article(base.resolve(location).toASCIIString());
            return target != null && target.getHost().equals(base.getHost()) ? target : null;
        } catch (IllegalArgumentException invalid) { return null; }
    }

    static boolean publicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] raw = address.getAddress();
        int a = raw[0] & 255, b = raw[1] & 255, c = raw[2] & 255;
        if (raw.length == 16) {
            // Global unicast only. Exclude transition and documentation ranges.
            return (a & 224) == 32 && !(a == 32 && (b == 2 || b == 1 &&
                    (c < 2 || c == 13 && (raw[3] & 255) == 184))) && !(a == 63 && b == 255);
        }
        return a > 0 && a < 224 && !(a == 100 && b >= 64 && b < 128)
            && !(a == 192 && (b == 0 || b == 88 && c == 99))
            && !(a == 198 && (b == 18 || b == 19 || b == 51 && c == 100))
            && !(a == 203 && b == 0 && c == 113);
    }

    enum Command { UP, DOWN, TOP, BOTTOM, BACK, FORWARD, STOP, UNKNOWN }

    static Command command(String text) {
        if (text == null || text.length() > 120) return Command.UNKNOWN;
        String s = text.toLowerCase(Locale.ROOT).replace('ё', 'е').trim()
            .replaceFirst("[.!?]+$", "").replaceAll("\\s+", " ")
            .replaceFirst("^(?:please|пожалуйста)[ ,]+", "");
        switch (s) {
            case "вниз": case "листай вниз": case "прокрути вниз": case "страница вниз":
            case "прокрути страницу вниз": case "scroll down": case "down": case "page down":
                return Command.DOWN;
            case "вверх": case "листай вверх": case "прокрути вверх": case "страница вверх":
            case "прокрути страницу вверх": case "scroll up": case "up": case "page up":
                return Command.UP;
            case "в начало": case "в начало страницы": case "наверх": case "к началу":
            case "top": case "to the top": case "go to the top": case "scroll to the top":
                return Command.TOP;
            case "в конец": case "в конец страницы": case "до конца": case "в самый низ":
            case "bottom": case "to the bottom": case "go to the bottom": case "scroll to the bottom":
                return Command.BOTTOM;
            case "назад": case "вернись назад": case "предыдущая страница": case "back": case "go back":
                return Command.BACK;
            case "вперед": case "следующая страница": case "forward": case "go forward":
                return Command.FORWARD;
            case "стоп": case "остановись": case "хватит": case "stop": case "stop listening":
                return Command.STOP;
            default: return Command.UNKNOWN;
        }
    }

    private VoiceReaderPolicy() {}
}
