package app.artsoul.pulse.preview;

import android.content.Context;
import android.media.AudioManager;
import android.os.SystemClock;
import android.view.KeyEvent;

/** Android routes transport keys to its active media session. No player state is read. */
final class MediaKeys {
    private MediaKeys() {}

    static boolean send(Context context, String command) {
        if (command == null) return false;
        AudioManager audio = context.getSystemService(AudioManager.class);
        if (audio == null) return false;
        int key;
        try {
            switch (command) {
                case "louder": case "quieter":
                    if (audio.isVolumeFixed()) return false;
                    audio.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                        "louder".equals(command) ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER,
                        AudioManager.FLAG_SHOW_UI);
                    return true;
                case "play": key = KeyEvent.KEYCODE_MEDIA_PLAY; break;
                case "pause": key = KeyEvent.KEYCODE_MEDIA_PAUSE; break;
                case "toggle": key = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE; break;
                case "next": key = KeyEvent.KEYCODE_MEDIA_NEXT; break;
                case "previous": key = KeyEvent.KEYCODE_MEDIA_PREVIOUS; break;
                default: return false;
            }
            long when = SystemClock.uptimeMillis();
            audio.dispatchMediaKeyEvent(new KeyEvent(when, when, KeyEvent.ACTION_DOWN, key, 0));
            audio.dispatchMediaKeyEvent(new KeyEvent(when, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, key, 0));
            return true;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }
}
