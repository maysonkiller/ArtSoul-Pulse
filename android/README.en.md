# ArtSoul Pulse 0.7 for Android

These test builds require Android 11 or later, a current Android System WebView and a device screen lock. Check the APK checksum and use fictional test data first.

- **Pulse Offline 0.7** (`app.artsoul.pulse.offline`) runs without internet permission. Voice providers, external browsers and other apps may use their own network access.
- **Pulse Connected 0.7** (`app.artsoul.pulse.online`) adds internet permission for optional ChatGPT sign-in and supported reference pages in a separate reader. Both builds can coexist and keep separate data. The main WebView loads only packaged files.

To update 0.6, install the same variant with the same signing certificate over the existing installation. Keep the app installed during the update. Version 0.5 uses different IDs. Its journal and preferences stay in that separate installation until you uninstall it.

## Device check

Open **Device check** in Pulse. **Refresh** checks microphone permission and looks for Android speech recognition, a dialer, a phone number picker and a Clock app. The check does not record sound, request permissions, read contacts or place calls. A detected app cannot guarantee carrier service, recognition in your language or an actual alarm.

- Tap **Microphone** and say “Testing”. Pulse will not run the test phrase as a command. Android reuses an existing microphone grant while it remains valid. A denial stops standby. Tap again to retry if Android allows another prompt.
- **Manage app permissions** opens the installed app’s Android settings. Open **Permissions → Microphone**. When you return to Pulse, verify your identity and open **Device check** again.
- **Remember dictation consent** skips the Pulse speech provider warning. System permissions, owner verification and separate background consent still apply.

## Quick launch

Say “Open Telegram”, “Open YouTube”, “Open YouTube Music” or “Open Apple Music”. When Pulse is visible and unlocked, these commands can launch the installed app directly without a search query. “Open SMS” opens a composer with no recipient or message supplied by Pulse. You choose the recipient and send the message yourself. Pulse has no access to the conversation.

During dictation, Pulse shows the recognition stage. Speech providers may display tentative text that changes as you speak. Pulse processes only the final result as a command.

## Background playback controls

1. On Android 12 or later, check that your device supports on-device speech recognition for the selected language. Install the language pack using your Android speech provider if needed. Choose Russian or English in Pulse, select a wake name such as “Iskra”, start music in a player and return to Pulse.
2. In Pulse, open **Settings → Background media → Start for 15 minutes**. Allow the microphone and notifications, confirm the duration and check for the ongoing microphone notification. You may then switch apps. Leave the screen on and the phone unlocked.
3. Say “Iskra, pause”, “Iskra, resume”, “Iskra, next track”, “Iskra, previous track”, “Iskra, louder” or “Iskra, quieter”. Alternatively, say “Iskra”, wait for “Listening” or a short cue and speak one command within eight seconds. Android routes media keys to the current player. The player decides which commands work.
4. Tap **Stop** in the notification or say “Iskra, stop listening”. Screen off, device lock, timeout, loss of notification access or starting regular dictation in Pulse ends the session. A new session requires explicit opt-in.

Anyone nearby can say a command. This foreground service uses only the on-device recognizer and only controls playback, media volume or the microphone session. Pulse saves no background audio or transcripts and sends none to a server. Android speech services use short turns with gaps. They may miss words, duck playback, beep or terminate early. If local recognition is unavailable the session stops.

While Pulse is open, regular dictation uses the system speech service, which may process speech online. Avoid speaking secrets. Use keyboard dictation if microphone access is denied. A matching installed voice is required for spoken replies.

To launch another installed app, give the exact visible launcher label. Check both the app name and package in the confirmation dialog. If more than one app matches, open it manually. After separate hands-free consent while Pulse is visible, searches may open YouTube, YouTube Music or Apple Music directly. The search terms are included in the outgoing link.

## Alarm

Say “Wake me up at 7 AM” or use the alarm screen. Check the date, local time and countdown. Relative wake times round up to a whole minute. Confirm the handoff and check the alarm, sound and enabled state in Clock. Some Clock apps immediately activate an alarm after confirmation. Pulse cannot read your existing alarms or verify that the alarm will ring. Set ambiguous dates manually, including repeated hours during clock changes. Test an alarm a few minutes ahead with your screen locked before relying on it.

## Build and verification

Follow the commands in [the build guide](README.md#сборка). Set `CONNECTED=1` only for the connected variant. With no `PULSE_KEYSTORE`, each build generates and discards a test signing key and uses the old 0.5 IDs `app.artsoul.pulse.preview` and `app.artsoul.pulse.connected`. Android rejects updates with different signatures.

For the stable IDs above, use your own external PKCS12 keystore with alias `pulse` and supply `PULSE_KEYSTORE` and `PULSE_PASSWORD` through a secure build environment. Keep the key and password outside the project, with a protected backup. For updates, reuse the application ID and key, increase `android:versionCode` and compare the SHA-256 signing certificate fingerprint. Run `bash android/tests/check.sh` for the app launch, microphone and speech error tests.

The tests cover parsing, clock transitions, APK permissions, variant isolation and packaged UI behavior with mock Android events. On hardware, also check permission denial, microphone stop, timeout, screen lock, language support, app launch review, media response and an actual alarm.
