package app.artsoul.pulse.preview;

public final class VoiceCommandTest {
    private static void expect(String expected, String actual) {
        if (!expected.equals(actual)) throw new AssertionError("Expected «" + expected + "», got «" + actual + "»");
    }

    public static void main(String[] args) {
        VoiceCommand ru = new VoiceCommand("Коля");
        expect("wake", ru.parse("Коля!", 500));
        expect("", ru.parse("пауза", 510));  // Prompt has not finished yet.
        ru.armFollowup(1000);
        expect("pause", ru.parse("На паузу!", 2000));
        expect("", ru.parse("включи", 2100)); // Single use.
        ru.armFollowup(5000);
        expect("", ru.parse("громче", 13000)); // Expired.
        ru.armFollowup(15000);
        expect("", ru.parse("позвони", 15001));
        expect("", ru.parse("громче", 15002)); // Even an unknown phrase consumes the window.
        expect("play", ru.parse("Коля, включи музыку", 17000));
        expect("louder", ru.parse("эй, Коля, сделай громче", 17100));
        expect("quieter", ru.parse("Коля — тише", 17200));
        expect("next", ru.parse("Коля, следующий трек", 17300));
        expect("next", ru.parse("Коля, толкни", 17310));
        expect("pause", ru.parse("Коля, поставь видео на паузу, пожалуйста", 17311));
        expect("next", ru.parse("Коля, включи другую музыку", 17312));
        expect("previous", ru.parse("Коля, предыдущая песня", 17400));
        expect("stop", ru.parse("Коля, выключи микрофон", 17500));
        VoiceCommand en = new VoiceCommand("Blue Bird");
        expect("wake", en.parse("HEY BLUE BIRD!", 42));
        en.armFollowup(45);
        expect("next", en.parse("next track", 8000));
        expect("toggle", en.parse("Blue Bird, toggle playback.", 9000));
        expect("louder", en.parse("Blue Bird, volume up", 9001));
        expect("previous", en.parse("Blue bird, previous", 9002));
        expect("stop", en.parse("Blue bird, stop listening", 9003));
        for (String phrase : new String[]{null, "", "pause", "Blue birds, pause", "Blue Bird do not play",
                "Blue Bird play and call", "Blue Bird play https://example.com", "Blue Bird open Settings",
                "Blue bird log in", "not blue bird pause", "Blue bird delete alarm", "Blue bird 2029"}) {
            expect("", en.parse(phrase, 100000));
        }
        for (String invalid : new String[]{null, "", "x", "pause", "пауза", "A\nB", "a.b", "one two three", "123", "s://x"}) {
            if (VoiceCommand.validName(invalid)) throw new AssertionError("Invalid name accepted");
        }
        expect("youtube music", VoiceCommand.appLabel(" YouTube     Music "));
        expect("часы", VoiceCommand.appLabel("Часы"));
        for (String invalid : new String[]{null, "", "intent://settings", "https://example.com", "file:///x", "x\u202eapp", "foo\nbar"}) {
            expect("", VoiceCommand.appLabel(invalid));
        }
        System.out.println("PASS: wake name, single-use 8 s window, bilingual media allowlist and visible app labels");
    }
}
