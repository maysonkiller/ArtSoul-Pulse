package app.artsoul.pulse.preview;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;

import java.util.LinkedHashMap;
import java.util.Map;

/** Resolve only an exact launcher label, excluding disabled, private and suspended components. */
final class LauncherApp {
    final String label;
    final ComponentName component;

    private LauncherApp(String label, ComponentName component) {
        this.label = label;
        this.component = component;
    }

    Intent launch() {
        return Intent.makeMainActivity(component).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }

    private static boolean eligible(Context context, ActivityInfo info) {
        return info != null && info.exported && info.enabled && info.permission == null
            && info.applicationInfo != null && info.applicationInfo.enabled
            && (info.applicationInfo.flags & ApplicationInfo.FLAG_SUSPENDED) == 0
            && !context.getPackageName().equals(info.packageName);
    }

    static Intent mainForPackage(Context context, String packageName) {
        Intent query = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            .setPackage(packageName);
        for (ResolveInfo item : context.getPackageManager().queryIntentActivities(query, 0)) {
            ActivityInfo info = item.activityInfo;
            if (eligible(context, info) && packageName.equals(info.packageName)) {
                return Intent.makeMainActivity(new ComponentName(info.packageName, info.name))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            }
        }
        return null;
    }

    static LauncherApp resolve(Context context, String spoken) {
        String wanted = VoiceCommand.appLabel(spoken);
        if (wanted.isEmpty()) return null;
        PackageManager manager = context.getPackageManager();
        Intent query = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        Map<ComponentName, LauncherApp> matches = new LinkedHashMap<>();
        for (ResolveInfo item : manager.queryIntentActivities(query, 0)) {
            ActivityInfo info = item.activityInfo;
            if (!eligible(context, info)) continue;
            CharSequence title = item.loadLabel(manager);
            if (title == null || !wanted.equals(VoiceCommand.appLabel(title.toString()))) continue;
            ComponentName name = new ComponentName(info.packageName, info.name);
            matches.put(name, new LauncherApp(title.toString().trim(), name));
        }
        if (matches.size() > 1) throw new IllegalArgumentException("Ambiguous label");
        return matches.isEmpty() ? null : matches.values().iterator().next();
    }
}
