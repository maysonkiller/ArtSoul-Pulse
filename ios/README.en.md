# ArtSoul Pulse 0.11.0 for iPhone and iPad

[Русская инструкция](README.md)

This source package targets iOS and iPadOS 17 or newer. It includes a foreground app, three Siri actions and a local WebKit interface. It does not include a signed IPA.

## Build and test

On a Mac with Xcode 26 or newer for AlarmKit, an iOS simulator and [XcodeGen](https://github.com/yonaskolb/XcodeGen), keep `ios` and `www` side by side. From `ios`, run

```sh
python3 check_localizations.py
xcodegen generate
xcodebuild -project Pulse.xcodeproj -scheme Pulse -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
open Pulse.xcodeproj
```

Select a simulator and run **Product → Test**. Repeat with the scheme language set to English and Russian. For a personal device, choose your development team and a unique bundle identifier under **Signing & Capabilities**. Select your iPhone and press **Run**. Set a device passcode before testing unlock.

GitHub Actions builds both the unsigned iPhone archive and Simulator app. [Install a downloaded project](../docs/iphone-install.md#english). Check XCTest results for the selected commit. Device signing, permissions and ringing still need on-device verification.

## Personal ChatGPT account

The default signed build includes experimental [ChatGPT sign-in on iPhone](../docs/ios-account.md). Tap **Continue with ChatGPT**, select your saved connection or register one in Safari, then unlock your local journal. Tap **Voice chat with ChatGPT**, select a model and review your question. Choose **Send once** to share only the current text. **Allow for this conversation** shares the current and subsequent questions with up to three prior exchanges for context, for up to 10 minutes or 20 questions in total. Leaving the conversation or backgrounding Pulse clears this permission. Usage can consume your ChatGPT allowance or credits.

You can sign in without agreeing to use your plan. To enable model replies later, grant access on OpenAI’s sign-in screen for the same account. Each profile sees a separate usage notice.

The app keeps registration details in device-only Keychain storage and session credentials in memory. Signing out requests revocation. Forgetting registrations can make an earlier journal inaccessible. Optional quick unlock checks your public IP using ipify when unlocking, on return and about once a minute while active. Other people who can unlock this device on the same network may be able to open a trusted journal. To build without ChatGPT integration and IP checks, add `PULSE_FEATURES=""` to the build command.

## Check what your iPhone supports

Open the device check in Pulse to see the current microphone, speech recognition and alarm permissions. Checking does not request access or start recording. AlarmKit requires iOS 26 or later.

For calls, Pulse checks whether iOS can open a phone link. Connectivity and call completion depend on your device and carrier. The system contact picker shares only the number you select. Pulse needs no access to the rest of your address book.

To change permissions, open the app’s system settings from Pulse. Pulse locks before opening Settings. Unlock Pulse when you return and run the check again.

## One-time alarms in Pulse

Scheduling through [Apple AlarmKit](https://developer.apple.com/documentation/alarmkit/scheduling-an-alarm-with-alarmkit) requires a signed native build using SDK 26 or newer, iOS or iPadOS 26 or newer and user authorization. Safari, Home Screen websites and iOS 17–18 do not expose this interface. They can still show the time left. Set the alarm separately in Clock there.

1. With Pulse open, type or say “Set an alarm for five AM tomorrow.” On 17 December 2026 local time, this gives 18 December 2026 at 05:00. At 22:40 that leaves six hours and twenty minutes.
2. Review the date and time in Pulse. Confirm the full date, year, time and UTC offset in the native dialog. The first approval may open the system permission prompt. If you decline, review the permission in Settings.
3. Open Pulse alarms to check upcoming entries. Select a time and confirm to remove it. Pulse alarms are separate from Apple Clock. A [fixed schedule](https://developer.apple.com/documentation/alarmkit/alarm/schedule-swift.enum/fixed(_:)) keeps the original instant when you change time zones. Cancel and reschedule if you want a different local wake-up time.
4. The sleep countdown runs inside Pulse. iOS delivers the alarm. This version does not include a separate Lock Screen countdown Live Activity. First test an alarm a few minutes ahead with the screen locked and keep a backup alarm in Clock before relying on it.

The integration checks the ID and instant against pending Pulse alarms after a write. Repeating the same date and time reuses the pending alarm. If the screen closes during a request or its result is uncertain, reopen the list. A saved record confirms the schedule at the time of the check. Audible delivery still needs a device test.

The local WKWebView sets `PulseIOSAlarmKit` when runtime and build support it. Send `{id, at}` to `pulseSetAlarm` with a fresh UUID string and the target epoch milliseconds aligned to a whole minute. The `pulse-alarm` event returns that pair plus a status of `scheduled`, `cancelled`, `denied`, `stale` or `failed`. Only a matching `scheduled` reply verifies a pending record. `pulseShowAlarms.postMessage(null)` displays a native list. Confirmed removal emits `pulse-alarm-removed` with `{at}`. Matching request IDs never substitute for native approval.

The PulseAlarmTests XCTest cases cover the 18 December 2026 target, stale or malformed input, time zone changes, duplicates, system mismatches and removal using a fake store.

## Return a checked alarm to ChatGPT

Use the installed app on iOS 26+ and your own private Site with the plugin. Ask ChatGPT to prepare an alarm, open the review link, verify the date and choose the installed Pulse app with reporting.

1. Check the time, UTC offset and full destination host in the native dialog. Remember the eight-character first connection code. Cancel if the host is unfamiliar.
2. Tap **Set and report**. Pulse reads the schedule again. When a matching alarm is present it opens your browser. Use the same account there and enter the code on the first connection. Keep that code out of the chat.
3. Return to your conversation and ask to check the task. If the screen locks or the connection drops, check the Pulse alarms list first. Retry the original task at the same instant while still available. A matching alarm is reused.

The check describes the schedule at that moment. It can change later. Each Site gets a separate signing key in passcode-protected device-only Keychain storage. The URL fragment contains a single-use ticket, the alarm instant and UTC offset, check time, public key and signature. Keep the link private. The signature identifies a paired key. The prototype does not use Apple app attestation.

## Language and voice

The installed app uses iOS speech recognition. On the Pulse website in Chrome on iPhone, speech input depends on browser support. If the microphone button fails, tap the command field and use the iOS keyboard microphone. If the icon is missing, check **Settings → General → Keyboard → Enable Dictation**. Review the text before running the command.

Tap **Language and Permissions** on the Pulse unlock screen. This opens the app’s system settings. Select English or Russian there for native prompts. If iOS hides the language setting, add both languages under **General → Language & Region**. Siri’s language is a separate iOS setting.

The bundled interface can follow the app language or use the manual selection in Pulse. Ordinary dictation uses the selected locale. English supports multiple regional variants with US English as a fallback. Russian uses `ru-RU`.

In **My phrases and dictation language**, select **Device language** to use the first entry in the iOS language list. For example, you can dictate a phrase in Polish when Polish is first, while keeping Pulse in English. Pulse checks [Apple Speech support](https://developer.apple.com/documentation/speech/sfspeechrecognizer/supportedlocales%28%29) and prefers an exact regional match. Another region is allowed only within the same language and script. If none is supported, use the keyboard. This mode does not translate phrases or change the app language, Siri, spoken replies or ordinary dictation.

Tap the microphone and confirm dictation. By default, consent lasts until Pulse locks. You can choose to remember your dictation preference for future sessions. Listening for your assistant’s name and conversation mode each require separate confirmation.

iOS manages speech recognition and microphone access separately. Pulse asks only for permissions that are still undecided. If you have denied either one, Pulse skips the other prompt. Use the keyboard or change permissions in Settings.

Say a short request such as “Weather in Warsaw.” One utterance lasts at most 15 seconds. Only the final text reaches the UI. Pulse requires local speech recognition where supported. Apple may process the audio otherwise. Pulse does not store a dictation audio file. Keep credentials and sensitive information out of voice commands.

In conversation mode, you can separately opt in to listening again after a spoken reply. Tap **Stop** to end it. Recording stops when Pulse becomes inactive. Backgrounding closes the session.

## Siri and Shortcuts

Open the installed app and unlock it. Find ArtSoul Pulse in Shortcuts and try all three actions.

| Say to Siri | What to expect |
| --- | --- |
| “Prepare a task in ArtSoul Pulse” or “Send a task to ArtSoul Pulse” | Siri asks for the task. Try “Note buy bread.” After unlocking Pulse, review the text in the input field. No action is approved by dictation. |
| “Talk to Iskra in ArtSoul Pulse” or “Open Iskra in ArtSoul Pulse” | Pulse opens the conversation screen after unlock. Tap the microphone to start speaking. |
| “Prepare an alarm in ArtSoul Pulse” | Siri asks for a time. Try “Tomorrow at five in the morning.” Unlock Pulse, check the date and time, and confirm in iOS. |

Open `artsoulpulse://alarm?time=05%3A00&day=tomorrow` on a device with Pulse installed to preview a local alarm. Use HH:mm for the time and `today`, `tomorrow` or `next` for the day. The last option selects the next occurrence. The link `artsoulpulse://talk` only opens the conversation screen. The user starts the microphone. Any app can invoke a URL scheme, so never include secrets. Pulse holds the preview for up to 90 seconds from receipt, within the same calendar day. On iOS 26+, Pulse can query AlarmKit again for upcoming Pulse alarm times on this device. The interface only receives future timestamps.

The registered phrases stay the same if you rename your assistant in Pulse. If Siri misses the phrase, run the action from Shortcuts or put it in a shortcut with your own name. To share text from another app, add **Prepare a task in ArtSoul Pulse** to a shortcut, turn on **Show in Share Sheet**, allow text and set the task description to **Shortcut Input**.

iOS handles Siri activation. Pulse has no background listener. All three actions require local device authentication and open Pulse in the foreground. Before delivery to the interface, one in-memory slot retains the latest suggestion for up to 90 seconds. A request can contain up to 4096 UTF-8 bytes. Closing the process can discard it. An explicit navigation action can only open the conversation screen. Plain text, even if it says “pulse-talk,” stays a proposal.

## What to check on a device

Try “Open Telegram,” “Open Messages,” “Open YouTube,” “Open YouTube Music” or “Open Apple Music.” Pulse locks and requests the installed app without sending a recipient or message. Each app must support its launch link. Test with the app installed and removed. Where a website is available, Pulse offers it as a separate choice. Cancelling must leave the website closed. Pulse cannot read chats or send messages.

- Try all three Siri actions after a cold launch, while locked, and with Pulse open. Check that the input stays editable and the companion waits for an explicit microphone action.
- Deny each permission, cancel a turn, interrupt with a call and background the app. Check that returning does not restart the microphone. Try the opposite language inside Pulse and confirm that the next dictation follows it. Dictate a personal command with a different first iOS language, then confirm ordinary dictation still follows the app setting.
- Select a contact with two numbers. Only the chosen number should reach Pulse. Cancel the call and leave a message or email draft without sending.
- For a YouTube, YouTube Music or Apple Music search, review the query and select the app or the website. Choosing the app sends the search only through a [verified universal link](https://developer.apple.com/documentation/uikit/uiapplication/openexternalurloptionskey/universallinksonly). The explicit website action uses [Safari Services](https://developer.apple.com/documentation/safariservices/sfsafariviewcontroller). Check playback in the player.
- Check the exact recipient or domain before opening a link. The app allows one phone or mail recipient, ordinary HTTPS addresses and specific search, map, translation, Telegram and X routes. iOS chooses the external app or browser for other links. A link can expose its query to the destination.
- Use test photos and local media. Try cancelling capture and exporting a PNG frame to Files. Capture and sharing depend on device support. The app uses a private temporary file when saving a frame and clears it after export, cancellation or lock, with cleanup on the next launch after interruption.

The web interface is served from the app bundle. During ChatGPT sign-in only, a temporary listener bound to 127.0.0.1 receives the browser callback. The native app and Safari use separate storage. App switching hides the interface, but an active screen can still be recorded. This prototype has no independent security audit. Revoking ChatGPT access does not remotely lock another device’s journal.

## Device checks and dictation bridge

For an explicit local command, call `window.webkit.messageHandlers.pulseLaunch.postMessage({kind})` with `telegram`, `sms`, `youtube`, `music` or `apple`. The optional `value` field must be an empty string. Without a WebKit user gesture or a just-completed dictation turn, the shell emits `pulse-launch` with `{kind, status: "blocked"}`. Recipients, queries and Telegram usernames still require separate review and approval.

The `pulse-voice-progress` event contains only `id` and `phase` in its `detail`. The phase is `starting`, `listening`, `hearing` or `processing`. The event contains no partial transcript or audio.

From the device check screen, call `window.webkit.messageHandlers.pulseCapabilities.postMessage({})`. The `pulse-capabilities` event contains `platform: "ios"`, permission states `mic`, `speech`, `alarm` and booleans `call`, `contacts`, `settings` in its `detail`. Permission states are `granted`, `prompt`, `denied`, `unavailable` or `unknown`. The `contacts` flag indicates system phone picker support. When the user taps the settings button, call `window.webkit.messageHandlers.pulseSettings.postMessage({})`. Both handlers accept only an empty object.

Check `window.PulseIOSVoiceTurns === true` and send `pulseListen.postMessage({id, locale})` with a fresh ID for each utterance. Use a short string or a nonnegative safe integer. For ordinary speech, use the app locale. With `locale: 'device'`, Swift reads only `Locale.preferredLanguages.first` and matches it against `SFSpeechRecognizer.supportedLocales()`. The `pulse-voice` event carries `detail: {id, text}` with an empty string on failure. Ignore any event with a mismatched ID. Stop only the active turn with `pulseStopListening.postMessage({id})`. Passing null cancels the current turn unconditionally. Older string requests keep string replies. IDs provide correlation only.

For requests with an ID, denied access returns empty text with `error: "denied"` in `detail`. If recognition cannot start, the error is `"unavailable"`. Stop listening for further turns on either error.

[Apple App Intents](https://developer.apple.com/videos/play/wwdc2025/244/) · [Shortcut localization](https://developer.apple.com/videos/play/tech-talks/10168/?time=902) · [Speech recognition](https://developer.apple.com/documentation/speech/sfspeechrecognizer) · [On-device support](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition)
