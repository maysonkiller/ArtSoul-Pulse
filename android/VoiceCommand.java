package app.artsoul.pulse.preview;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

/** No free-form actions, partial recognition, URLs or intent payloads in the background. */
final class VoiceCommand {
    static final long FOLLOWUP_MS = 8000;
    private static final Pattern NAME = Pattern.compile("[\\p{L}][\\p{L}\\p{M}]{1,19}(?:[ -][\\p{L}][\\p{L}\\p{M}]{0,15})?");
    private static final Pattern RESERVED = Pattern.compile("пауза|громче|тише|да|нет|отмена|открой|стоп|start|stop|yes|no|play|pause|next|back|open|cancel|позвони|phone|пароль|password|pin|пин");
    private final String wake;
    private long followupUntil;

    VoiceCommand(String name) {
        if (!validName(name)) throw new IllegalArgumentException();
        wake = normalize(name);
    }

    static boolean validName(String name) {
        return name != null && name.length() <= 48 && name.codePointCount(0, name.length()) <= 24
            && NAME.matcher(name).matches() && !RESERVED.matcher(name.toLowerCase(Locale.ROOT)).matches();
    }

    private static String normalize(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFC).toLowerCase(Locale.ROOT)
            .replace('ё', 'е').replaceAll("[\\s,:;.!?—–-]+", " ").trim();
    }

    void armFollowup(long now) { followupUntil = now + FOLLOWUP_MS; }
    boolean awaiting(long now) { return now < followupUntil; }

    String parse(String transcript, long now) {
        boolean followup = awaiting(now);
        followupUntil = 0;
        if (transcript == null || transcript.length() > 160) return "";
        String words = normalize(transcript);
        String addressed = words.replaceFirst("^(?:hey|hi|окей|эй|слушай|привет) ", "");
        if (addressed.equals(wake)) return "wake";
        if (addressed.startsWith(wake + " ")) words = addressed.substring(wake.length() + 1);
        else if (!followup) return "";
        words = words.replaceFirst("^(?:пожалуйста|please) ", "").replaceFirst(" (?:пожалуйста|please)$", "");
        switch (words) {
            case "сними с паузы": case "играй": case "продолжи видео": case "продолжи музыку":
            case "continue playing": case "resume music": case "resume video":
            case "play": case "resume": case "resume playback": case "play music":
            case "продолжай": case "продолжи": case "включи": case "воспроизведи":
            case "включи музыку": case "продолжи воспроизведение": return "play";
            case "поставь видео на паузу": case "останови видео": case "останови воспроизведение":
            case "приостанови": case "pause the music": case "pause video": case "pause the video":
            case "pause": case "pause music": case "pause playback": case "stop music":
            case "пауза": case "на паузу": case "поставь на паузу": case "останови музыку":
            case "поставь музыку на паузу": return "pause";
            case "переключи паузу":
            case "toggle": case "toggle playback": case "play pause":
            case "переключи воспроизведение": case "пуск пауза": return "toggle";
            case "толкни вперед": case "включи вперед": case "переключи вперед": case "переключи видео": case "дальше":
            case "толкни": case "переключи": case "следующее видео": case "вперед":
            case "включи следующий трек": case "включи следующую песню": case "включи другую музыку":
            case "другую музыку": case "другую песню": case "другой трек": case "другое видео":
            case "поставь следующую песню": case "переключи на следующий трек":
            case "next video": case "skip track": case "play next": case "play the next song":
            case "next": case "next track": case "next song": case "skip":
            case "следующая": case "следующий": case "следующий трек": case "следующая песня": return "next";
            case "повтори этот трек что играл только что": case "повтори трек который играл только что":
            case "переключи назад": case "прошлый трек": case "верни прошлую песню":
            case "предыдущее видео": case "верни предыдущий трек": case "play previous":
            case "previous video": case "play the previous song":
            case "previous": case "previous track": case "previous song": case "go back":
            case "предыдущая": case "предыдущий": case "предыдущий трек": case "предыдущая песня": return "previous";
            case "прибавь звук": case "turn the volume up":
            case "louder": case "volume up": case "turn it up":
            case "громче": case "сделай громче": case "прибавь громкость": return "louder";
            case "убавь звук": case "turn the volume down":
            case "quieter": case "volume down": case "turn it down":
            case "тише": case "сделай тише": case "убавь громкость": return "quieter";
            case "останови ожидание": case "stop standby": case "стоп": case "stop":
            case "stop listening": case "turn off microphone": case "microphone off":
            case "отключи микрофон": case "выключи микрофон": case "перестань слушать": return "stop";
            default: return "";
        }
    }

    /** Compare visible labels only. Never treat a spoken phrase as a package, URI or class. */
    static String appLabel(String label) {
        if (label == null || label.length() > 100) return "";
        String normalized = Normalizer.normalize(label, Normalizer.Form.NFKC).trim().toLowerCase(Locale.ROOT);
        if (!normalized.matches("[\\p{L}\\p{M}\\p{N} &+_.’'()!-]{1,80}")) return "";
        return normalized.replaceAll(" +", " ");
    }
}
