package app.artsoul.pulse.preview;

import android.content.Context;
import android.content.res.Configuration;

import java.util.Locale;

/** Localized prompts follow the UI language even before the next WebView load. */
final class NativeLanguage {
    private static final String PREFERENCES = "pulse-interface";
    final String code;
    final Locale locale;
    private final Context translated;

    static String deviceLocale(Context context) {
        return context.getResources().getConfiguration().getLocales().get(0).toLanguageTag();
    }

    static NativeLanguage read(Context context) {
        String fallback = deviceLocale(context).startsWith("ru") ? "ru" : "en";
        String code = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString("language", fallback);
        return new NativeLanguage(context, code);
    }

    static NativeLanguage save(Context context, String code) {
        if (!"en".equals(code) && !"ru".equals(code)) throw new IllegalArgumentException();
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit().putString("language", code).apply();
        return new NativeLanguage(context, code);
    }

    NativeLanguage(Context context, String code) {
        this.code = code;
        Locale device = Locale.forLanguageTag(deviceLocale(context));
        locale = code.equals(device.getLanguage()) && !device.getCountry().isEmpty()
            ? device : Locale.forLanguageTag("en".equals(code) ? "en-US" : "ru-RU");
        Configuration config = new Configuration(context.getResources().getConfiguration());
        config.setLocale(locale);
        translated = context.createConfigurationContext(config);
    }

    // A one-turn recognition locale can differ from the language of Android prompts.
    NativeLanguage forDeviceDictation(Context context) {
        return new NativeLanguage(this, Locale.forLanguageTag(deviceLocale(context)));
    }

    private NativeLanguage(NativeLanguage ui, Locale recognitionLocale) {
        code = ui.code;
        translated = ui.translated;
        locale = recognitionLocale;
    }

    String text(int resource, Object... parts) {
        return translated.getString(resource, parts);
    }
}
