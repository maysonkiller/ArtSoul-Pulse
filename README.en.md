# ArtSoul Pulse 0.7

A voice assistant prototype for Android, iOS and the web. [Русское руководство](README.md) · [MIT](LICENSE)

## Install

To open Pulse 0.7, choose **Deployments → github-pages → View deployment** in the repository. Select **Voice** or append `v07/?open=listen` to the site root. Check the version of the Android APK on **Releases** before installing.

- **iPhone and iPad.** Open the web edition in Safari and select **Share → Add to Home Screen → Add**. Enable **Open as Web App** when offered. [iPhone guide](docs/iphone-install.md#english)
- **Android 11 or later.** Choose Offline or Connected, verify the APK checksum and tap **Install**. Keep Play Protect on. Revoke any temporary installation permission afterwards.

## Test your voice

1. In the web edition, open **Voice setup** (`?open=listen`). Tap **Record 5 seconds**, allow microphone access, say a few words and select **Play recording → Erase recording**. Leaving this section or hiding the page also clears the clip from memory. Speech recognition is a separate step.
2. If **On-device voice** is available, tap **Enable voice**. The first download needs a connection. The separate Vosk pack matches the interface language, about 47 MB for English or 51 MB for Russian. Vosk transcribes speech on the device. When ready, choose **Start a conversation**.
3. For system dictation, choose **Enter command**, tap the keyboard microphone, dictate and tap **Go**. You can also select **Try system voice input** when available. The system provider may process audio online. The APKs use Android speech recognition.
4. On the home screen select **Let’s talk → Speak**. Say “Create a note”. After the follow-up question, tap **Speak** again and say “Buy paint”. Review the card and save the note. When **Voice chat** is available it resumes listening after replies. Tap **Stop** to finish. You can always type instead.

## Hand a task to ChatGPT

Open **AI task** (`?open=workspace` on the web), select **Phone**, **PC** or **Website**, and dictate or type a task such as “Compare two versions of the document and list the changes.” Remove personal information and links. Select **Review prompt → Copy prompt**, paste it into your chosen chat and send it yourself. Pulse prepares text. Access to files, sites or devices depends on the tools connected to that chat. This screen does not open a remote connection to your PC.

## Try it

1. Open **Settings**. Pulse selects Russian or English from the device or browser preferences and falls back to English. Choose a wake name or leave it blank for Iskra.
2. If prompted, enable on-device voice first. With automatic listening available, keep Pulse visible and choose **Listen for my wake name**. Say “Iskra”, wait for the reply, then say “Scroll down” within 12 seconds. You can also say “Iskra, scroll up”. Say “Stop” to end the session. It also ends on silence, lock, backgrounding or after ten minutes.
3. Select multiple tracks in **Audio**, then activate wake listening again. Try “Iskra, next song”, “Iskra, repeat on”, “Iskra, previous track” and “Iskra, rewind”. System player commands on Android depend on the receiving app. Repeat, shuffle and seek work in the Pulse player. “Show my YouTube recommendations” opens YouTube Home. Pulse cannot read the feed or guarantee automatic playback.
4. Under **My phrases and dictation language**, map up to 16 local phrases to specific playback or scroll actions. Save the phrase without the name. You can use device-language dictation even when the interface is English, subject to your speech provider. Background service commands stay in Russian or English. Local preferences are separate from the encrypted journal.
5. Try “Wake me up at seven AM” and “How much time is left?” Confirm the date before handing off to Android Clock. Check the switch and sound in Clock. On iOS 26+, a signed build uses AlarmKit after explicit review. In Safari, configure the [Pulse Alarm shortcut](docs/iphone-alarm-shortcut.md) once and check the result in Clock.
6. Try an ordinary conversation. Basic mode uses short scripts. Free-form chat needs a supported browser model, a [local GGUF file](inference/README.md) or an eligible ChatGPT account in Pulse Connected.

## Wake up on the right date

[iPhone installation](docs/iphone-install.md#english) · [Safari fallback](docs/iphone-alarm-shortcut.md)

Say “Set an alarm for 5 AM tomorrow”. On December 17, 2026 at 21:30 the target is December 18, 2026 at 05:00 with 7 hours and 30 minutes remaining. At 04:55 on December 17 the same request means 24 hours and 5 minutes. Phone-local calendar dates and elapsed seconds are computed separately. Reviewing a chat card after midnight keeps its original date. Explicit dates can use YYYY-MM-DD HH:mm.

AlarmKit schedules one fixed instant and Pulse checks the system record before showing success. The Clock shortcut only receives HH:mm and is offered for the next unambiguous occurrence. Browser previews by themselves never schedule an alarm. Test your own device with a backup alarm before relying on it.

## Choose a build

- [Android 11+](android/README.en.md) has two packages. Offline has no internet permission. System speech providers and external apps can still use their own connections. Both packages can coexist with separate journals and permissions. Uninstalling a package deletes its local data.
- **Pulse Connected** adds optional [ChatGPT plan access](chatgpt-plan/README.md) and a [text reader](reader-tests/README.md) for selected articles in English and Russian Wikipedia and supported Apple and Android help sections. Use the external browser for sign-in. A single approved prompt can use your own allowance or credits. The app cannot read your ChatGPT history. The model cannot issue device commands. Live sign-in and usage have not been tested.
- [iOS 17+](ios/README.en.md) includes source for two Siri actions. Build and sign on macOS with Xcode. For supported cross-app commands see [system voice controls](docs/voice-access.md).
- Web runs on the visible page. Keyboard dictation is a fallback. Only a configured web backend supports the optional authenticated MCP task queue and one-time sharing of selected images.

On Android 12+ with local recognition, start **Background media** in settings and check the visible notification. While the screen stays on and unlocked, test “Iskra, pause”, “Iskra, next track” or “Iskra, volume down”. Saying just the name opens an eight-second window for one command. Stop from the notification, by locking the phone or after the 15-minute limit. Recognition cycles can miss words or briefly lower playback volume. Anyone nearby can say the name. Set up and test while parked.

## Build and verify

Use Node.js 24 and npm. Run `npm ci --ignore-scripts`, then `npm test` and `npm run dev`. Open http://127.0.0.1:4173/ locally. Keep this synthetic single-user server on loopback. Use `python3 tests/phone.py` with Python Playwright and Chromium for the narrow-screen scenarios. The mobile screenshots use simulated OS events and account state. Microphone, Clock, playback and native authorization still need hardware testing.

The public worker defaults to no trusted identity. For a private deployment, set your hosted URL in worker/index.js, bind DB, apply drizzle/0000_pulse.sql and require an identity-verifying gateway that replaces the user header and prevents direct access. Only then enable the boolean TRUSTED_INGRESS flag. Queue tasks expire after 30 minutes and selected image codes after ten minutes. Later requests clean up expired data. Shared images may remain in chat. Your passphrase and PIN protect the local journal only. Never provide real payment details, passwords or codes in commands. Review links, phone numbers and draft recipients on the device.
