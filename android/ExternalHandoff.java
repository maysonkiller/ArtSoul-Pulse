package app.artsoul.pulse.preview;

import java.time.ZonedDateTime;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Untrusted link -> one short-lived preview. Never pass a URI or command to JavaScript. */
final class ExternalHandoff {
    static final long TTL_MS = 90_000L;
    private static final String ALARM = "artsoulpulse://alarm?";
    private static final Pattern TIME = Pattern.compile("time=([01][0-9]|2[0-3])(?::|%3[Aa])([0-5][0-9])");
    private static final Pattern DAY = Pattern.compile("day=(today|tomorrow|next)");
    private String pending = "";
    private long receivedAt;
    private ZonedDateTime received;

    // Validate the entire encoded form before any decoding. Even an empty extra
    // field, path, fragment, encoded key, second authority or duplicate is invalid.
    static String preview(String raw) {
        if ("artsoulpulse://talk".equals(raw)) return "{\"talk\":true}";
        if (raw == null || raw.length() > 64 || !raw.startsWith(ALARM)) return "";
        String[] parts = raw.substring(ALARM.length()).split("&", -1);
        if (parts.length != 2) return "";
        int first = parts[0].startsWith("time=") ? 0 : 1;
        Matcher time = TIME.matcher(parts[first]);
        Matcher day = DAY.matcher(parts[1 - first]);
        if (!time.matches() || !day.matches()) return "";
        return "{\"time\":\"" + time.group(1) + ":" + time.group(2)
            + "\",\"day\":\"" + day.group(1) + "\"}";
    }

    synchronized boolean offer(String raw, long elapsed, ZonedDateTime now) {
        pending = preview(raw);
        receivedAt = elapsed;
        received = pending.isEmpty() ? null : now;
        return !pending.isEmpty();
    }

    synchronized void clear() { pending = ""; received = null; }

    synchronized boolean available(long now) {
        if (now < receivedAt || now - receivedAt >= TTL_MS) clear();
        return !pending.isEmpty();
    }

    synchronized String take(long elapsed, ZonedDateTime now) {
        if (!available(elapsed) || received == null) return "";
        ZonedDateTime start = received;
        String draft = pending;
        clear();
        // A date word belongs to its original local day and time zone. Drop
        // drafts that straddle midnight, a zone change or a wall-clock reset.
        if (!start.getZone().equals(now.getZone()) || !start.toLocalDate().equals(now.toLocalDate())
                || now.isBefore(start) || !now.isBefore(start.plusSeconds(TTL_MS / 1000))) return "";
        return draft.substring(0, draft.length() - 1) + ",\"received\":"
            + start.toInstant().toEpochMilli() + "}";
    }
}
