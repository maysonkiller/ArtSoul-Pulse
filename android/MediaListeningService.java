package app.artsoul.pulse.preview;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.RecognizerIntent;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;
import android.widget.Toast;

import org.json.JSONObject;

import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.function.Consumer;

/**
 * An explicitly started, bounded microphone session. Android provides short
 * recognition turns, not continuous wake detection. A missing local model
 * ends the session. No transcript or audio is persisted or sent to the UI.
 */
public final class MediaListeningService extends Service {
    private static final String CHANNEL = "pulse_media_voice";
    private static final int NOTICE = 34;
    private static final int TURN_LIMIT_MS = 35000;
    private static final int CHECK_INTERVAL_MS = 1500;
    private static final int RESTART_GAP_MS = 360;
    private static MediaListeningService current;
    private static Session pending;
    private static int sequence;
    private static boolean available;
    private static volatile String state = "{}";
    static Consumer<String> observer;

    static final class Session {
        final String name;
        final int minutes;
        final int id;

        Session(String name, int minutes) {
            if (!VoiceCommand.validName(name) || minutes < 1 || minutes > 30) throw new IllegalArgumentException();
            this.name = name;
            this.minutes = minutes;
            this.id = ++sequence;
        }
    }

    static boolean available(Context context) {
        boolean previous = available;
        try {
            available = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context);
        } catch (RuntimeException missing) { available = false; }
        if ("{}".equals(state) || (previous != available && !running())) publish(available ? "idle" : "unsupported");
        return available;
    }

    static boolean unlocked(Context context) {
        KeyguardManager keyguard = context.getSystemService(KeyguardManager.class);
        PowerManager power = context.getSystemService(PowerManager.class);
        return power != null && power.isInteractive() && keyguard != null &&
            !keyguard.isKeyguardLocked() && !keyguard.isDeviceLocked();
    }

    static boolean notifications(Context context, NativeLanguage language) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        NotificationChannel channel = new NotificationChannel(CHANNEL, language.text(R.string.background_channel),
            NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        NotificationChannel created = manager.getNotificationChannel(CHANNEL);
        return created != null && created.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static String state() { return state; }
    static boolean running() { return pending != null || current != null; }

    private static void publish(String reason) {
        boolean active = current != null;
        long until = active ? System.currentTimeMillis() + Math.max(0, current.deadline - SystemClock.elapsedRealtime()) : 0;
        state = "{\"available\":" + available + ",\"active\":" + active + ",\"until\":" + until +
            ",\"reason\":" + JSONObject.quote(reason) + "}";
        if (observer != null) observer.accept(state);
    }

    static void start(Context context, Session request) {
        if (running()) return;
        pending = request;
        publish("starting");
        try {
            Intent intent = new Intent(context, MediaListeningService.class).putExtra("request", request.id);
            if (context.startForegroundService(intent) == null) stop("error");
        } catch (RuntimeException unavailable) { stop("error"); }
    }

    static void stop(String reason) {
        pending = null;
        if (current != null) current.end(reason);
        else publish(reason);
    }

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { end("locked"); }
    };
    private Session session;
    private NativeLanguage language;
    private VoiceCommand commands;
    private SpeechRecognizer recognizer;
    private WakePrompt prompt;
    private boolean registered, followupVisible;
    private long deadline, started;
    private int consecutiveFastErrors, turn;
    private boolean capturing;
    private final Runnable timeout = () -> end("error");

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        // The in-memory request disappears on process death. Never resume from an old intent.
        if (pending == null || intent == null || intent.getIntExtra("request", -1) != pending.id) {
            if (!running()) stopSelf(startId);
            return START_NOT_STICKY;
        }
        session = pending;
        pending = null;
        current = this;
        language = NativeLanguage.read(this);
        deadline = SystemClock.elapsedRealtime() + session.minutes * 60000L;
        try {
            if (!available(this)) end("unsupported");
            else if (!notifications(this, language)) end("notifications");
            else if (safe()) {
                startForeground(NOTICE, notification(false), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, Context.RECEIVER_NOT_EXPORTED);
                else registerReceiver(screen, filter);
                registered = true;
                commands = new VoiceCommand(session.name);
                prompt = new WakePrompt(this, language);
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
                ui.postDelayed(() -> end("timeout"), session.minutes * 60000L);
                ui.postDelayed(this::monitor, CHECK_INTERVAL_MS);
                publish("listening");
                listen();
            }
        } catch (RuntimeException unavailable) { end("error"); }
        return START_NOT_STICKY;
    }

    private Notification notification(boolean followup) {
        PendingIntent stop = PendingIntent.getBroadcast(this, session.id, new Intent(this, StopListeningReceiver.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String time = Instant.ofEpochMilli(System.currentTimeMillis() + deadline - SystemClock.elapsedRealtime())
            .atZone(ZonedDateTime.now().getZone()).format(DateTimeFormatter.ofPattern("HH:mm"));
        String body = followup ? language.text(R.string.background_followup)
            : language.text(R.string.background_text, session.name, time);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_microphone)
            .setContentTitle(language.text(R.string.background_mic)).setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body)).setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(true)
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            .setCategory(Notification.CATEGORY_SERVICE).setDeleteIntent(stop)
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null,
                language.text(R.string.background_stop), stop).build()).build();
    }

    private boolean safe() {
        if (this != current) return false;
        if (!unlocked(this)) end("locked");
        else if (SystemClock.elapsedRealtime() >= deadline) end("timeout");
        else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) end("microphone");
        return this == current;
    }

    private void monitor() {
        if (!safe()) return;
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            boolean visible = false;
            for (android.service.notification.StatusBarNotification notice : manager.getActiveNotifications()) {
                if (notice.getId() == NOTICE) { visible = true; break; }
            }
            if (!visible || !manager.areNotificationsEnabled() || channel == null ||
                    channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                end("notifications");
                return;
            }
        } catch (RuntimeException unavailable) { end("notifications"); return; }
        ui.postDelayed(this::monitor, CHECK_INTERVAL_MS);
    }

    private void listen() {
        if (!safe()) return;
        started = SystemClock.elapsedRealtime();
        final int token = ++turn;
        capturing = true;
        try {
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle p) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float db) {}
                @Override public void onBufferReceived(byte[] bytes) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partial) {}
                @Override public void onEvent(int type, Bundle event) {}
                @Override public void onResults(Bundle data) {
                    if (!finishTurn(token)) return;
                    try {
                        consecutiveFastErrors = 0;
                        String phrase = SpeechInput.first(data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION));
                        act(commands.parse(phrase, SystemClock.elapsedRealtime()));
                    } catch (RuntimeException invalid) { end("error"); }
                }
                @Override public void onError(int code) {
                    if (!finishTurn(token)) return;
                    switch (code) {
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                        case SpeechRecognizer.ERROR_NO_MATCH:
                            // Too many instant failures mean the recognizer cannot sustain this session.
                            if (SystemClock.elapsedRealtime() - started < 900) consecutiveFastErrors++;
                            else consecutiveFastErrors = 0;
                            if (consecutiveFastErrors > 3) end("busy");
                            else act("");
                            break;
                        case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                        case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: end("language"); break;
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: end("microphone"); break;
                        case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                        case SpeechRecognizer.ERROR_TOO_MANY_REQUESTS: end("busy"); break;
                        default: end("error");
                    }
                }
            });
            ui.postDelayed(timeout, TURN_LIMIT_MS);
            recognizer.startListening(SpeechInput.request(language)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true));
        } catch (RuntimeException unavailable) { end("error"); }
    }

    private boolean finishTurn(int token) {
        if (!capturing || token != turn || !safe()) return false;
        capturing = false;
        ui.removeCallbacks(timeout);
        return true;
    }

    private void display(boolean followup) {
        if (followupVisible == followup) return;
        followupVisible = followup;
        try {
            getSystemService(NotificationManager.class).notify(NOTICE, notification(followup));
            publish(followup ? "awaiting" : "listening");
        } catch (RuntimeException unavailable) { end("notifications"); }
    }

    private void act(String action) {
        if (!safe()) return;
        if ("stop".equals(action)) { end("stopped"); return; }
        if ("wake".equals(action)) {
            display(true);
            if (!safe()) return;
            prompt.signal(() -> {
                if (!safe()) return;
                commands.armFollowup(SystemClock.elapsedRealtime());
                ui.postDelayed(() -> {
                    if (safe() && !commands.awaiting(SystemClock.elapsedRealtime())) display(false);
                }, VoiceCommand.FOLLOWUP_MS);
                listen();
            });
            return;
        }
        if (!action.isEmpty()) MediaKeys.send(this, action);
        if (!commands.awaiting(SystemClock.elapsedRealtime())) display(false);
        if (safe()) ui.postDelayed(this::listen, RESTART_GAP_MS);
    }

    private void end(String reason) {
        if (current != this) return;
        current = null;
        capturing = false;
        ui.removeCallbacksAndMessages(null);
        if (registered) unregisterReceiver(screen);
        if (recognizer != null) {
            try { recognizer.cancel(); } catch (RuntimeException ignored) {}
            try { recognizer.destroy(); } catch (RuntimeException ignored) {}
        }
        if (prompt != null) prompt.close();
        stopForeground(STOP_FOREGROUND_REMOVE);
        publish(reason);
        if ("language".equals(reason) || "error".equals(reason) || "busy".equals(reason)) {
            Toast.makeText(this, language.text(R.string.background_interrupted), Toast.LENGTH_LONG).show();
        }
        stopSelf();
    }

    @Override public void onDestroy() {
        if (current == this) end("stopped");
        super.onDestroy();
    }
}
