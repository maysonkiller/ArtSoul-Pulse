# ArtSoul Pulse 0.6

A voice assistant prototype for Android, iOS and the web. [Русское руководство](README.md) · [MIT](LICENSE)

[Open the installation guide](https://maysonkiller.github.io/ArtSoul-Pulse/?open=install) · [Android APKs and downloads](https://github.com/maysonkiller/ArtSoul-Pulse/releases/tag/v0.6.0-preview) · [iPhone and iPad](docs/iphone-install.md#english) · [TestFlight setup](docs/testflight.md#english)

On iPhone, open the guide in Safari and select **Share → Add to Home Screen → Add**. On Android 11+, download the signed Connected or Offline APK and tap **Install**. Keep Play Protect on. The standalone web edition caches the public interface after a successful load. It doesn't connect to a private inbox. Use the personal hosted edition for ChatGPT queue access, or paste a command locally.

Select **Device check** to inspect available features. Status checks never request permission or access contacts. The optional dictation switch only remembers Pulse's own prompt. System permissions and wake listening are separate. Say “Testing” to check the microphone. The test does not execute what you say.

## Try it

1. Open **Settings**. Pulse selects Russian or English from the device or browser preferences and falls back to English. Choose a wake name such as Luna, or leave it blank for Iskra.
2. While Pulse is visible, choose **Listen for my wake name**. Say “Luna”, wait for the reply, then say “Scroll down” within 12 seconds. You can also say “Luna, scroll up”. Say “Stop” to end the session. It also ends on silence, lock, backgrounding or after ten minutes.
3. Select multiple tracks in **Audio**, then activate wake listening again. Try “Luna, next song”, “Luna, repeat on”, “Luna, previous track” and “Luna, rewind”. System player commands on Android depend on the receiving app. Repeat, shuffle and seek work in the Pulse player. “Show my YouTube recommendations” opens YouTube Home. Pulse cannot read the feed or guarantee automatic playback.
4. Under **My phrases and dictation language**, map up to 16 local phrases to specific playback or scroll actions. Save the phrase without the name. You can use device-language dictation even when the interface is English, subject to your speech provider. Background service commands stay in Russian or English. Local preferences are separate from the encrypted journal.
5. Try “Wake me up at seven AM” and “How much time is left?” Confirm the date before handing off to Android Clock. Check the switch and sound in Clock. On iOS 26+, a signed build uses AlarmKit after explicit review. In Safari, configure the [Pulse Alarm shortcut](docs/iphone-alarm-shortcut.md) once and check the result in Clock.
6. Try an ordinary conversation. Basic mode uses short scripts. Free-form chat needs a supported browser model, a [local GGUF file](inference/README.md) or an eligible ChatGPT account in Pulse Connected.

## Wake up on the right date

[iPhone installation](docs/iphone-install.md#english) · [Safari fallback](docs/iphone-alarm-shortcut.md)

Say “Set an alarm for 5 AM tomorrow”. On December 17, 2026 at 21:30 the target is December 18, 2026 at 05:00 with 7 hours and 30 minutes remaining. At 04:55 on December 17 the same request means 24 hours and 5 minutes. Phone-local calendar dates and elapsed seconds are computed separately. Reviewing a chat card after midnight keeps its original date. Explicit dates can use YYYY-MM-DD HH:mm.

AlarmKit schedules one fixed instant and Pulse checks the system record before showing success. The Clock shortcut only receives HH:mm and is offered for the next unambiguous occurrence. Browser previews by themselves never schedule an alarm. Test your own device with a backup alarm before relying on it.

## Choose a build

- [Android 11+](android/README.en.md) has two packages. Offline has no internet permission. System speech providers and external apps can still use their own connections. Both 0.6 packages use a shared release certificate and coexist with the 0.5 preview. Uninstalling an older copy deletes its local data.
- **Pulse Connected** adds optional [ChatGPT plan access](chatgpt-plan/README.md) and a [text reader](reader-tests/README.md) for selected articles in English and Russian Wikipedia and supported Apple and Android help sections. Use the external browser for sign-in. A single approved prompt can use your own allowance or credits. ChatGPT history and personal Dot conversations are separate. The model cannot issue device commands. Live sign-in and usage have not been tested.
- [iOS 17+](ios/README.en.md) includes source for two Siri actions. Build and sign on macOS with Xcode. For supported cross-app commands see [system voice controls](docs/voice-access.md).
- Web runs on the visible page. Keyboard dictation is a fallback. Only a configured web backend supports the optional authenticated MCP task queue and one-time sharing of selected images.

On Android 12+ with local recognition, start **Background media** in settings and check the visible notification. While the screen stays on and unlocked, test “Luna, pause”, “Luna, next track” or “Luna, volume down”. Saying just the name opens an eight-second window for one command. Stop from the notification, by locking the phone or after the 15-minute limit. Recognition cycles can miss words or briefly lower playback volume. Anyone nearby can say the name. Set up and test while parked.

## Build and verify

Use Node.js 24 and npm. Run `npm ci --ignore-scripts`, then `npm test` and `npm run dev`. Open http://127.0.0.1:4173/ locally. Keep this synthetic single-user server on loopback. Use `python3 tests/phone.py` with Python Playwright and Chromium for the narrow-screen scenarios. The mobile screenshots use simulated OS events and account state. Microphone, Clock, playback and native authorization still need hardware testing.

The public worker defaults to no trusted identity. For a private deployment, set your hosted URL in worker/index.js, bind DB, apply drizzle/0000_pulse.sql and require an identity-verifying gateway that replaces the user header and prevents direct access. Only then enable the boolean TRUSTED_INGRESS flag. Queue tasks expire after 30 minutes and selected image codes after ten minutes. Later requests clean up expired data. Shared images may remain in chat. Your passphrase and PIN protect the local journal only. Never provide real payment details, passwords or codes in commands. Review links, phone numbers and draft recipients on the device.
