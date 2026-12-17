# ArtSoul Pulse 0.4.0 for iPhone and iPad

[Русская инструкция](README.md)

This source package targets iOS and iPadOS 17 or newer. It includes a foreground app, two Siri actions and a local WebKit interface. It does not include a signed IPA.

## Build and test

On a Mac with Xcode 16 or newer, an iOS simulator and [XcodeGen](https://github.com/yonaskolb/XcodeGen), keep `ios` and `www` side by side. From `ios`, run

```sh
python3 check_localizations.py
xcodegen generate
xcodebuild -project Pulse.xcodeproj -scheme Pulse -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
open Pulse.xcodeproj
```

Select a simulator and run **Product → Test**. Repeat with the scheme language set to English and Russian. For a personal device, choose your development team and a unique bundle identifier under **Signing & Capabilities**. Select your iPhone and press **Run**. Set a device passcode before testing unlock.

Linux checks cover Swift syntax, project paths, the icon catalog and the English and Russian string tables. Compilation with Apple SDKs, signing, XCTest and hardware validation still require a Mac and compatible hardware.

## Language and voice

Tap **Language and Permissions** on the Pulse unlock screen. This opens the app’s system settings. Select English or Russian there for native prompts. If iOS hides the language setting, add both languages under **General → Language & Region**. Siri’s language is a separate iOS setting.

The bundled interface can follow the app language or use the manual selection in Pulse. Ordinary dictation uses the selected locale. English supports multiple regional variants with US English as a fallback. Russian uses `ru-RU`.

In **My phrases and dictation language**, select **Device language** to use the first entry in the iOS language list. For example, you can dictate a phrase in Polish when Polish is first, while keeping Pulse in English. Pulse checks [Apple Speech support](https://developer.apple.com/documentation/speech/sfspeechrecognizer/supportedlocales%28%29) and prefers an exact regional match. Another region is allowed only within the same language and script. If none is supported, use the keyboard. This mode does not translate phrases or change the app language, Siri, spoken replies or ordinary dictation.

Tap the microphone. Pulse asks for consent once per unlocked session and iOS controls its own speech and microphone permissions. Say a short request such as “Weather in Warsaw.” One utterance lasts at most 15 seconds. Only the final text reaches the UI. Pulse requires local speech recognition where supported. Apple may process the audio otherwise. Pulse does not store a dictation audio file. Keep credentials and sensitive information out of voice commands.

In conversation mode, you can separately opt in to listening again after a spoken reply. Tap **Stop** to end it. Recording stops when Pulse becomes inactive. Backgrounding closes the session.

## Siri and Shortcuts

Open the installed app and unlock it. Find ArtSoul Pulse in Shortcuts and try both actions.

| Say to Siri | What to expect |
| --- | --- |
| “Prepare a task in ArtSoul Pulse” or “Send a task to ArtSoul Pulse” | Siri asks for the task. Try “Note buy bread.” After unlocking Pulse, review the text in the input field. No action is approved by dictation. |
| “Talk to Iskra in ArtSoul Pulse” or “Open Iskra in ArtSoul Pulse” | Pulse opens the conversation screen after unlock. Tap the microphone to start speaking. |

The registered phrases stay the same if you rename your assistant in Pulse. If Siri misses the phrase, run the action from Shortcuts or put it in a shortcut with your own name. To share text from another app, add **Prepare a task in ArtSoul Pulse** to a shortcut, turn on **Show in Share Sheet**, allow text and set the task description to **Shortcut Input**.

iOS handles Siri activation. Pulse has no background listener. Both actions require local device authentication and open Pulse in the foreground. Before delivery to the interface, one in-memory slot retains the latest suggestion for up to 90 seconds. A request can contain up to 4096 UTF-8 bytes. Closing the process can discard it. An explicit navigation action can only open the conversation screen. Plain text, even if it says “pulse-talk,” stays a proposal.

## What to check on a device

- Try both Siri actions after a cold launch, while locked, and with Pulse open. Check that the input stays editable and the companion waits for an explicit microphone action.
- Deny each permission, cancel a turn, interrupt with a call and background the app. Check that returning does not restart the microphone. Try the opposite language inside Pulse and confirm that the next dictation follows it. Dictate a personal command with a different first iOS language, then confirm ordinary dictation still follows the app setting.
- Select a contact with two numbers. Only the chosen number should reach Pulse. Cancel the call and leave a message or email draft without sending.
- Check the exact recipient or domain before opening a link. The app allows one phone or mail recipient, ordinary HTTPS addresses and specific search, map, translation, Telegram and X routes. iOS chooses the external app or browser. A link can expose its query to the destination.
- Use test photos and local media. Try cancelling capture and exporting a PNG frame to Files. Capture and sharing depend on device support. The app uses a private temporary file when saving a frame and clears it after export, cancellation or lock, with cleanup on the next launch after interruption.

The built-in web interface is served from the app bundle, without a network listener. The native app and Safari use separate storage. App switching hides the interface, but an active screen can still be recorded. This prototype has no independent security audit or remote session revocation.

## Dictation bridge

Check `window.PulseIOSVoiceTurns === true` and send `pulseListen.postMessage({id, locale})` with a fresh ID for each utterance. Use a short string or a nonnegative safe integer. For ordinary speech, use the app locale. With `locale: 'device'`, Swift reads only `Locale.preferredLanguages.first` and matches it against `SFSpeechRecognizer.supportedLocales()`. The `pulse-voice` event carries `detail: {id, text}` with an empty string on failure. Ignore any event with a mismatched ID. Stop only the active turn with `pulseStopListening.postMessage({id})`. Passing null cancels the current turn unconditionally. Older string requests keep string replies. IDs provide correlation only.

[Apple App Intents](https://developer.apple.com/videos/play/wwdc2025/244/) · [Shortcut localization](https://developer.apple.com/videos/play/tech-talks/10168/?time=902) · [Speech recognition](https://developer.apple.com/documentation/speech/sfspeechrecognizer) · [On-device support](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition)
