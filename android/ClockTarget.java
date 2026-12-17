package app.artsoul.pulse.preview;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZonedDateTime;

/** AlarmClock accepts no date or UTC offset, so only forward an unambiguous next occurrence. */
final class ClockTarget {
    static boolean accepts(int hour, int minute, long expectedMillis, ZonedDateTime now) {
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return false;
        LocalTime time = LocalTime.of(hour, minute);
        LocalDate day = now.toLocalDate();
        if (!time.isAfter(now.toLocalTime())) day = day.plusDays(1);
        LocalDateTime target = LocalDateTime.of(day, time);
        return now.getZone().getRules().getValidOffsets(target).size() == 1
            && target.atZone(now.getZone()).toInstant().equals(Instant.ofEpochMilli(expectedMillis));
    }

    private ClockTarget() {}
}
