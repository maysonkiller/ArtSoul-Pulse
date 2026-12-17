package app.artsoul.pulse.preview;

import java.time.ZonedDateTime;
import java.util.Locale;

public final class ExternalHandoffTest {
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    public static void main(String[] args) {
        String base = "artsoulpulse://alarm?";
        for (String day : new String[] {"today", "tomorrow", "next"}) {
            for (int minute = 0; minute < 1440; minute++) {
                String time = String.format(Locale.ROOT, "%02d:%02d", minute / 60, minute % 60);
                String expected = "{\"time\":\"" + time + "\",\"day\":\"" + day + "\"}";
                check(expected.equals(ExternalHandoff.preview(base + "time=" + time + "&day=" + day)));
                check(expected.equals(ExternalHandoff.preview(base + "day=" + day + "&time=" + time.replace(":", "%3A"))));
            }
        }
        String raw = "time=05%3A00&day=tomorrow";
        String valid = base + raw;
        String talk = "artsoulpulse://talk";
        String wrong = "time=05:00&day=";
        for (String invalid : new String[] {null, "", " ", "https://alarm?" + raw, "artsoulpulse://alarm/?" + raw,
                "artsoulpulse://alarm@talk?" + raw, "artsoulpulse://user@alarm?" + raw,
                "artsoulpulse://alarm:443?" + raw, "artsoulpulse://alarm.local?" + raw,
                "artsoulpulse://ALARM?" + raw, "artsoulpulse://signin", "artsoulpulse://%61larm?" + raw,
                "artsoulpulse://alarm\\?" + raw, valid + "#", valid + "#t", valid + "?", valid + "&",
                valid + "&extra=1", valid + "&day=today", valid + "&time=00:00", valid + "\n",
                valid + "%00", base + "time=12:45", base + "day=tomorrow", base + wrong, base + wrong + "Friday",
                base + wrong + "%74omorrow", base + wrong + "tomorrow+today", base + wrong + "tomorrow%26time=06:00",
                base + "day=today&day=next", base + "time=00:00&time=11:11", base + "time=00:00;day=today",
                base + "%74ime=05:00&day=today", talk + "?", talk + "/", talk + "#", talk + "?mic=1",
                talk + "@other", talk + " ", " " + talk, talk + "\n", "ARTSOULPULSE://talk"}) {
            check(ExternalHandoff.preview(invalid).isEmpty());
        }
        for (String bad : new String[]{"24:00","00:60","1:00","01:2","07:00:00","01%253A00","1%3A00",
                "01%3B00","０８:００","01\n:04","12:01%20","00+05","%300:00","08:00\u200B"}) {
            check(ExternalHandoff.preview(base + "time=" + bad + "&day=next").isEmpty());
        }
        ExternalHandoff inbox = new ExternalHandoff();
        ZonedDateTime now = ZonedDateTime.parse("2026-03-01T23:59:55+00:00");
        long millis = now.toInstant().toEpochMilli();
        check(inbox.offer(talk, 1, now));
        check(("{\"talk\":true,\"received\":" + millis + "}").equals(inbox.take(1, now)));
        check(inbox.take(1, now).isEmpty());
        check(inbox.offer(valid, 2, now));
        check(inbox.available(3));
        inbox.clear(); // sign-in, sign-out or leaving a verified Activity
        check(inbox.take(3, now).isEmpty());
        check(inbox.offer(valid, 4, now));
        check(!inbox.offer(valid + "#", 5, now));
        check(inbox.take(5, now).isEmpty());
        check(inbox.offer(valid, 6, now));
        check(inbox.take(6 + ExternalHandoff.TTL_MS, now).isEmpty());
        check(inbox.offer(talk, 7, now));
        check(inbox.take(6, now).isEmpty());
        check(inbox.offer(talk, 8, now));
        check(inbox.offer(valid, 9, now));
        check(inbox.take(10, now).equals("{\"time\":\"05:00\",\"day\":\"tomorrow\",\"received\":" + millis + "}"));
        check(inbox.take(10, now).isEmpty());
        check(inbox.offer(valid, 20, now));
        check(inbox.take(5020, now.plusSeconds(5)).isEmpty());
        check(inbox.offer(valid, 30, now));
        check(inbox.take(31, now.minusSeconds(1)).isEmpty());
        check(inbox.offer(valid, 40, now));
        check(inbox.take(41, now.withZoneSameInstant(java.time.ZoneId.of("America/New_York"))).isEmpty());
        System.out.println("PASS 4,320 alarm times, encoded links, malformed URI rejection and one-shot handoff");
    }
}
