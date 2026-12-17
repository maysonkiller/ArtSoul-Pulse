package app.artsoul.pulse.preview;

import android.app.Activity;
import android.webkit.WebView;
import java.util.function.BooleanSupplier;

/** Offline build. No sign-in or reader interfaces are exposed or compiled. */
final class OptionalConnections {
    OptionalConnections(Activity host, WebView web, BooleanSupplier active, Runnable clearIncoming) {}
    void pause() {}
    void resume() {}
    void close() {}
}
