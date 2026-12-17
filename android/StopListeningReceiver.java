package app.artsoul.pulse.preview;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Only an immutable app-created PendingIntent reaches this non-exported receiver. */
public final class StopListeningReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        MediaListeningService.stop("stopped");
    }
}
