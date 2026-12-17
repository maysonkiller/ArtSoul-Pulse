# ArtSoul Pulse 0.11.0

A voice assistant prototype for Android, iOS and the web. [Русское руководство](README.md) · [MIT](LICENSE)

## Voice and device routing in 0.11

1. On the phone, use Safari or Chrome to open the **private Pulse site** under the same ChatGPT account. Open **ChatGPT → Linked devices** (`?open=devices`), unlock your journal, choose the device type and a non-personal label, then select **Link device**. The first phone becomes the default unless another destination has already been selected. Each browser has its own link. This feature requires the private queue.
2. Choose **Go to Remote**, optionally enable auto-open, then select **Enable for 10 minutes**. Keep the tab visible and focused. Pulse auto-lock pauses while Remote is active. Switching tabs or locking the phone ends reception. Tap requests to open them manually. Auto-open applies only to new player requests less than a minute old.
3. Enable Pulse in [Dot](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) or [ChatGPT Live](https://help.openai.com/en/articles/20001274-chatgpt-voice). On the PC say “Use ArtSoul Pulse to open YouTube Music on my iPhone and check the result.” You can also use **Send to device** or **Voice conversation** on the private Pulse site. For multiple phones, select a default or copy the exact instruction from the device list. Requests wait up to 30 minutes for the selected receiver.
4. Pulse requests the installed YouTube, YouTube Music or Apple Music app first on iOS and Android. Support varies by system and app version. A tap may be needed. Opening the website is a separate choice. The `launch_requested` status confirms a launch request only. Playback is unknown. An addressed alarm opens its date and countdown directly when selected. On Android hand it off to the installed Pulse app and verify Clock. See below for iPhone confirmation.

For multiple turns choose **Voice conversation → Start conversation** (`?open=chat`). **One phrase** captures one utterance. Basic mode handles commands and short replies. If system recognition stops, try **Voice setup → Enable voice → Hands-free chat** where Vosk is provided. Speech recognition runs on this device. Grant the site microphone permission if needed. Say “Stop” to end the session. Hiding the tab stops listening. For background AI conversations use the ChatGPT mobile app's voice settings. Account limits and plugin permissions apply.

`pulse_devices` lists labels, device types, public IDs and last contact. `pulse_prepare` accepts a `target` of `default`, `phone`, `iphone`, `android`, `pc`, `tablet`, `browser` or an exact ID. The random installation key is encrypted locally. The server stores its owner-scoped hash. Unlinking cancels outstanding requests. After clearing browser storage, revoke the old entry and link again. Keep keys, passphrases and PINs out of chat. For optional local speech, configure `PULSE_SPEECH_BASE` to an HTTPS GitHub Pages directory containing the pinned `v10/speech/` release. The server fetches assets without user headers and verifies scripts. The browser verifies the models.

## Results in a conversation

Use a private Pulse plugin with the database and queue enabled. A standalone preview link or the stateless Dot starter cannot receive results. Ask Dot or Live to save a test note using Pulse. On your phone, follow the plugin link, unlock the journal and choose **Save and report**. The browser reads the encrypted note back before reporting `saved_local`.

For alarms use signed Pulse 0.10 on iOS 26+. Review the time in the browser, open Pulse and check the destination. On first use remember the 8-character code from the native dialog. Choose **Set and report** and enter the code on your own site. This pairs one key per owner until unlinked. The signature proves possession of the paired key without Apple attestation. The challenge lasts up to ten minutes, within the 30-minute task lifetime. Retry using the original link before it expires. Verify the schedule before retrying.

Return to the conversation and say “Check the Pulse result” if needed. `pulse_status` takes the original `id` and optional `waitSeconds` from 0 to 12. A request cannot initiate a new voice turn. Only `scheduled` confirms a signed observation of the iPhone schedule at the recorded time. Later changes and ringing are unknown. Android Clock does not return this proof.

## Get started

[Voice chat](https://maysonkiller.github.io/ArtSoul-Pulse/v10/?open=chat) · [My ChatGPT](https://maysonkiller.github.io/ArtSoul-Pulse/v10/?open=account) · [Protect local history](https://maysonkiller.github.io/ArtSoul-Pulse/v10/?open=protect) · [Voice setup](https://maysonkiller.github.io/ArtSoul-Pulse/v10/?open=listen)

| Platform | How to start |
| --- | --- |
| [Web edition](https://maysonkiller.github.io/ArtSoul-Pulse/v10/) in Safari or Chrome | For local commands, select **Voice setup → Enable voice → Hands-free chat**. For a personal profile, select **My ChatGPT → Continue with ChatGPT**. |
| [Android 11+](android/README.en.md) | Choose **Connected** to use your ChatGPT account or **Offline** to run without internet permission. Before installing an APK, verify the version and checksum. Keep Play Protect on. |
| [iPhone and iPad](docs/iphone-install.md#english) | To add the web app, choose **Share → Add to Home Screen** in Safari. To sign in to ChatGPT inside Pulse, build **Connected** with Xcode 26 on a Mac for iOS or iPadOS 17+. A free [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account/) lets you test on your own device with a seven-day provisioning profile. |

## Sign in on the web

Open [My ChatGPT](https://maysonkiller.github.io/ArtSoul-Pulse/v10/?open=account) and tap **Continue with ChatGPT**. This opens a separate Pulse site hosted on ChatGPT Sites. Check the selected account and use your usual sign-in method on OpenAI’s page. Set up a separate passphrase and PIN for this local journal. Basic sign-in does not require Pro. Access to Sites depends on the account and workspace.

The Pulse profile uses a verified user identifier and contains no email address. Each account’s journal stays separate from the guest web app, other users and native installations. A changed account or a failed session check requires verification again. Select **My ChatGPT → Sign out of this site** to leave. Web sign-in verifies identity only. It grants no permission to spend your ChatGPT allowance.

## Talk to Dot or ChatGPT Live

In the ChatGPT mobile app, open your [Dot](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) profile and check **Customize → Plugins**. Connect Pulse if it is available to your account. Start a call with your dot or ask [ChatGPT Live](https://help.openai.com/en/articles/20001274-chatgpt-voice) to use the available plugin. For background conversations in ChatGPT, enable **Settings → Voice → Background conversations**.

Say “Use Pulse to prepare a 5 AM alarm for tomorrow and give me the link.” Open the [example preview](https://maysonkiller.github.io/ArtSoul-Pulse/v10/#alarm?time=05%3A00&day=tomorrow) on your phone. The phone resolves “tomorrow” when you open the link. Check the date and countdown. If you have Pulse 0.10 installed, select **Open in the installed Pulse app** and confirm there. Opening a link alone does not schedule an alarm.

Plugins require separate setup. If you don’t have one, select **My ChatGPT → Talk with Dot or ChatGPT Live → Copy for Dot** and paste the instructions into your chat. You can [create a personal plugin](dot-starter/) on your own Site. Sharing a Site link does not share the plugin.

## Your ChatGPT account in Connected

In **Connected** for Android and iOS, everyone signs in with their own ChatGPT account. Availability depends on your plan, region and workspace policy. You don’t need an API key. Requests can use your plan allowance or credits. [Manage usage in ChatGPT](https://chatgpt.com/settings/usage).

1. Unlock your phone and choose **My ChatGPT → Continue with ChatGPT**. Sign in on OpenAI’s page in the system browser. If OpenAI verifies identity without granting plan access, you can still use the local profile and commands. To ask the model a question, tap **Allow ChatGPT plan usage** and review the permission request. You may need to sign in again after closing the app completely. Select the same registration.
2. Return to Pulse and create or unlock this profile’s local journal. Select **My ChatGPT → Voice chat with ChatGPT**. Tap **Speak** or type your question. Review the text and choose a model.
3. For a single question, leave the checkbox clear on Android or choose **Send once** on iPhone. Only the displayed text goes to OpenAI. To authorize follow-ups without another prompt, choose **For this conversation** on Android or **Allow for this conversation** on iPhone. Consent ends after **10 minutes or 20 questions**, whichever comes first. The first question counts. Each follow-up can include up to three prior exchanges from this conversation.
4. Tap **Stop**, close the conversation or leave the app to end automatic sending. To switch accounts, choose **Sign out of ChatGPT** and sign in again. **Forget connections** removes registrations from the phone. A new registration may lose access to the previous local journal.

Questions go directly from the phone to OpenAI. Pulse can read replies aloud and handles your phone commands locally. Model output cannot trigger a command. External apps use the accounts already active on your device. Check the recipient and profile before sending anything.

Pulse does not import your ChatGPT history or memory, or add this conversation to your list of chats. To continue with existing chat history, [open that conversation in ChatGPT](https://chatgpt.com/) and use voice mode there.

## Local history and quick unlock

Choose **Settings → Set up passphrase and PIN**. Use a separate passphrase of at least 12 characters and a six-digit PIN. Enter them only on the Pulse unlock screen. There is no recovery. Each Connected registration has its own encrypted local journal. Pulse does not sync these journals through the cloud. On a new phone, sign in, set up protection and grant permissions again.

- **Trust this device** is optional on the static voice site, in your Sites profile and in Connected. It lets you unlock local history on the same device with the same public IP for up to **30 days**. Pulse keeps a protected journal key locally. It does not save the passphrase, PIN or raw IP address.
- At setup, unlock, return and once per minute while active, Pulse checks with **ipify**. The service sees your public IP. Pulse sends no passphrase, PIN, ChatGPT account or journal contents to ipify. A changed address, failed check or expired trust requires both secrets again. Choose **Settings → Lock Pulse** to turn off quick unlock.
- **Leave this off on a shared device.** Many people can share one public IP through a router, mobile carrier or VPN. Anyone with access to this unlocked device on that network may be able to open your journal. Keep the device screen lock enabled.

## Test your voice

1. In the web edition, open **Voice setup** (`?open=listen`). Tap **Record 5 seconds**, allow microphone access, say a few words and select **Play recording → Erase recording**. Leaving this section or hiding the page also clears the clip from memory. Speech recognition is a separate step.
2. If **On-device voice** is available, tap **Enable voice**. The first download needs a connection. The separate Vosk pack matches the interface language, about 47 MB for English or 51 MB for Russian. Vosk transcribes speech on the device. When ready, choose **Start a conversation** for a single turn or **Hands-free chat** for repeated listening. Keep Pulse open.
3. For system dictation, choose **Enter command**, tap the keyboard microphone, dictate and tap **Go**. You can also select **Try system voice input** when available. The system provider may process audio online. The APKs use Android speech recognition.
4. On the home screen select **Voice chat → Speak**. Say “Create a note”. After the follow-up question, tap **Speak** again and say “Buy paint”. Review the card and save the note. When **Voice chat** is available it resumes listening after replies. Tap **Stop** to finish. You can always type instead.

## Hand a task to ChatGPT

Open **AI task** (`?open=workspace` on the web), select **Phone**, **PC** or **Website**, and dictate or type a task such as “Compare two versions of the document and list the changes.” Remove personal information and links. Select **Review prompt → Copy prompt**, paste it into your chosen chat and send it yourself. Pulse prepares text. Access to files, sites or devices depends on the tools connected to that chat. This screen does not open a remote connection to your PC.

## Try it

1. Open **Settings**. Pulse selects Russian or English from the device or browser preferences and falls back to English. Choose a wake name or leave it blank for Iskra.
2. If prompted, enable on-device voice first. With automatic listening available, keep Pulse visible and choose **Listen for my wake name**. Say “Iskra”, wait for the reply, then say “Scroll down” within 12 seconds. You can also say “Iskra, scroll up”. Say “Stop” to end the session. It also ends on silence, lock, backgrounding or after ten minutes.
3. Select multiple tracks in **Audio**, then activate wake listening again. Try “Iskra, next song”, “Iskra, repeat on”, “Iskra, previous track” and “Iskra, rewind”. System player commands on Android depend on the receiving app. Repeat, shuffle and seek work in the Pulse player. “Show my YouTube recommendations” opens YouTube Home. Pulse cannot read the feed or guarantee automatic playback.
4. Under **My phrases and dictation language**, map up to 16 local phrases to specific playback or scroll actions. Save the phrase without the name. You can use device-language dictation even when the interface is English, subject to your speech provider. Background service commands stay in Russian or English. Local preferences are separate from the encrypted journal.
5. Try “Wake me up at seven AM” and “How much time is left?” Confirm the date before handing off to Android Clock. Check the switch and sound in Clock. On iOS 26+, a signed build uses AlarmKit after explicit review. In Safari, configure the [Pulse Alarm shortcut](docs/iphone-alarm-shortcut.md) once and check the result in Clock.
6. Try an ordinary conversation. Basic mode uses short scripts. Free-form chat needs a supported browser model, a [local GGUF file](inference/README.md) or an eligible ChatGPT account in Connected for Android or iOS.

## Wake up on the right date

[iPhone installation](docs/iphone-install.md#english) · [Safari fallback](docs/iphone-alarm-shortcut.md)

Say “Set an alarm for 5 AM tomorrow”. On December 17, 2026 at 21:30 the target is December 18, 2026 at 05:00 with 7 hours and 30 minutes remaining. At 04:55 on December 17 the same request means 24 hours and 5 minutes. Phone-local calendar dates and elapsed seconds are computed separately. Reviewing a chat card after midnight keeps its original date. Explicit dates can use YYYY-MM-DD HH:mm.

AlarmKit schedules one fixed instant. After the system confirms a future alarm, the home screen shows **Next Pulse alarm** with a countdown. Tap **View all** to review Pulse alarms. The Clock shortcut only receives HH:mm and is offered for the next unambiguous occurrence. Browser previews by themselves never schedule an alarm. Test your own device with a backup alarm before relying on it.

## Choose a build

- [Android 11+](android/README.en.md) has two packages. Offline has no internet permission. System speech providers and external apps can still use their own connections. Both packages can coexist with separate journals and permissions. Uninstalling a package deletes its local data.
- **Android Connected** adds [ChatGPT plan access](chatgpt-plan/README.md) and a [text reader](reader-tests/README.md) for selected articles in English and Russian Wikipedia and supported Apple and Android help sections.
- [iOS 17+](ios/README.en.md) includes Siri actions for reviewing tasks, opening chat and previewing an alarm. Build and sign on macOS with Xcode. For supported cross-app commands see [system voice controls](docs/voice-access.md).
- Web runs on the visible page. Keyboard dictation is a fallback. Only a configured web backend supports the optional authenticated MCP task queue and one-time sharing of selected images.

On Android 12+ with local recognition, start **Background media** in settings and check the visible notification. While the screen stays on and unlocked, test “Iskra, pause”, “Iskra, next track” or “Iskra, volume down”. Saying just the name opens an eight-second window for one command. Stop from the notification, by locking the phone or after the 15-minute limit. Recognition cycles can miss words or briefly lower playback volume. Anyone nearby can say the name. Set up and test while parked.

## Build and verify

Use Node.js 24 and npm. Run `npm ci --ignore-scripts`, then `npm test` and `npm run dev`. Open the local server at `127.0.0.1:4173`. Keep this synthetic single-user server on loopback. Use `python3 tests/phone.py` with Python Playwright and Chromium for the narrow-screen scenarios. Screenshots from the previous release use simulated OS events and account state. The published sign-in page redirected to OpenAI’s authorization service. We have not tested a real ChatGPT sign-in, plan usage, a Dot call or voice commands on a physical iPhone in this review. Check the microphone, Clock, playback and native authorization on your own phone.

The static build shows the Sites sign-in button only when you configure `PULSE_PUBLIC_LOGIN` with the published URL of your Site. Without that setting, a standalone build runs in guest mode.

The public worker defaults to no trusted identity. For a private deployment, set your hosted URL in worker/index.js, bind DB, apply drizzle/0000_pulse.sql + drizzle/0001_receipt.sql + drizzle/0002_devices.sql and require an identity-verifying gateway that replaces the user header and prevents direct access. Only then enable the boolean TRUSTED_INGRESS flag. Queue tasks expire after 30 minutes and selected image codes after ten minutes. Later requests clean up expired data. Shared images may remain in chat. Your passphrase and PIN protect the local journal only. Never provide real payment details, passwords or codes in commands. Review links, phone numbers and draft recipients on the device.
