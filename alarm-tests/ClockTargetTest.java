package app.artsoul.pulse.preview;

import java.time.ZonedDateTime;
import java.time.Instant;

public final class ClockTargetTest {
    private static void test(boolean expected, int h, int m, String intended, String now) {
        long millis = Instant.parse(intended).toEpochMilli();
        if (expected != ClockTarget.accepts(h, m, millis, ZonedDateTime.parse(now))) {
            throw new AssertionError("incorrect handoff decision for " + h + ":" + m + " from " + now);
        }
    }

    public static void main(String[] args) {
        String now = "2026-03-28T23:40:53+01:00[Europe/Warsaw]";
        test(true, 0, 0, "2026-03-28T23:00:00Z", now);
        test(true, 7, 0, "2026-03-29T05:00:00Z", now);
        test(false, 7, 0, "2026-03-30T05:00:00Z", now);
        test(false, 2, 30, "2026-03-29T01:30:00Z", now);
        test(false, 24, 0, "2026-03-28T23:00:00Z", now);
        test(false, 7, -1, "2026-03-29T05:00:00Z", now);
        test(false, 7, 0, "2026-03-29T05:00:00Z", "2026-03-29T07:00:01+02:00[Europe/Warsaw]");
        test(false, 7, 0, "2026-03-29T05:00:00Z", "2026-03-29T07:00:00+02:00[Europe/Warsaw]");
        test(false, 7, 0, "2026-03-29T05:00:00Z", "2026-03-29T06:00:00+01:00[Europe/London]");
        String autumn = "2026-10-24T23:30:00+02:00[Europe/Warsaw]";
        test(false, 2, 30, "2026-10-25T00:30:00Z", autumn);
        test(false, 2, 30, "2026-10-25T01:30:00Z", autumn);
        test(true, 7, 30, "2026-10-25T06:30:00Z", autumn);
        System.out.println("PASS: native clock next occurrence, stale instant, skipped and repeated local times.");
    }
}
