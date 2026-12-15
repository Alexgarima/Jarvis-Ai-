
## Live conversation + Android background wake follow-up (2026-11-12)

- Increased live speech silence completion to 1150 ms and added a 320 ms final-result grace period when Android WebView recognition ends, reducing clipped final words.
- Removed synthetic/random audio-level updates when no real analyser sample exists.
- Added native Android `SpeechRecognizer` use inside the microphone foreground service. It prefers on-device recognition when Android reports it available and sets `EXTRA_PREFER_OFFLINE`; a compatible offline speech pack is still required for reliable offline recognition.
- Added native wake phrase handling for `Hey Jarvis`, `Hello Jarvis`, `Jarvis`, plus Hindi transcription variants and the configured custom wake phrase.
- Native wake phrase plus inline command, or a second utterance within an 8-second command window, is sent through a notification PendingIntent to the app. User taps the notification to open JARVIS and process the captured command, respecting Android background-activity launch restrictions.
- Native listener pauses while the active WebView conversation or JARVIS TTS is using the microphone, then resumes.
- Removed synthetic voice-profile samples and false-positive pitch fallback. A live pitch test without a real sample now fails instead of claiming a match.
- Renamed Voice Match UI copy to experimental pitch comparison; explicitly disclaims speaker biometrics/security. Pitch is not reliable identity verification.
- Added Windows APK build script and Hindi device-test instructions.

### Validation and limitations

- TypeScript/TSX syntax transpilation: 66 source files, zero syntax diagnostics.
- AndroidManifest XML parse: passed; Java source brace-balance checks passed.
- Full TypeScript type-check, Android Gradle build, and Vivo device test remain pending because this environment lacks the project's installed npm dependencies and Android SDK/Gradle distribution.
- Native wake service uses Android SpeechRecognizer, not a dedicated always-on DSP hotword model. Offline operation depends on compatible installed speech packs; otherwise the system recognition provider may require internet. Wake notification tap is required to open the app; no force-open guarantee is claimed.
- Corrected a pre-existing malformed `suggestedFollowups` array/object terminator in `server.ts`; the project TypeScript compiler no longer reports that syntax error. Full `tsc --noEmit` still stops because dependencies/type packages (notably `vite/client`) are not installed in this environment.

## 2026-11-13 — Safety and reminder reliability patch

### Changed in this package
- Reminder parsing no longer invents a default five-minute time. If a reminder request has no time, JARVIS asks the user for one.
- Clock-time parsing rejects invalid hour/minute values rather than scheduling an invalid time.
- Instagram follow, unfollow, and DM actions now require explicit confirmation in the server-generated structured action. The response no longer claims a follow/DM is already completed before execution.
- Updated the AI system instructions to require confirmation before externally visible actions such as sending messages, following/unfollowing, calls, purchases, deletion, or sharing.

### Not changed / not yet verified
- A native Android microphone foreground service is present in the later 2026-11-12 implementation. It is still not proof of guaranteed continuous screen-off listening: Android SpeechRecognizer, notification permission, offline speech packs, Vivo battery policy and Android foreground-service rules affect reliability.
- No dedicated price-drop monitoring/notification engine or cross-device memory sync was added.
- No full PDF/DOCX parsing engine was added.
- Android APK was not built and the app was not tested on a physical Vivo device in this environment.
- The changes need a full dependency install, TypeScript/Vite build, Android Gradle build, and device test before release.



## 2026-11-14 — Native reminder persistence across reboot

### Changes
- Added `JarvisReminderStore` to persist native scheduled reminders in Android SharedPreferences.
- Native reminders are restored after `BOOT_COMPLETED`, manual system time changes, and time-zone changes.
- Cancelled reminders are removed from persistent storage so they are not restored later.
- Added `RECEIVE_BOOT_COMPLETED` permission and registered `JarvisBootReceiver`.

### Validation / limits
- AndroidManifest XML parses successfully.
- Source-level review completed; full Gradle/APK build and Vivo V2065 reboot/alarm test are not available in this environment.
- Exact-alarm behavior still depends on Android's exact-alarm permission; when unavailable, Android schedules an inexact alarm.


## 2026-11-14 — Price Watch and document attachment reader

### Changes
- Added `PriceWatchManager` with local persistence, target-price watches, duplicate-safe target-crossing notifications, and explicit add/list/remove/update command handling in the local AI command pipeline.
- Price watch commands: `Price alert for <product> below <amount>`, `Show my price alerts`, `Remove price alert for <product>`, and `Record price of <product> at <amount>`.
- Added `DocumentReaderManager` and expanded both chat attachment inputs to accept PDF, DOCX, TXT, MD, CSV, JSON, HTML, and XML alongside images.
- DOCX reader extracts `word/document.xml` from the ZIP container using browser stream decompression. PDF reader attempts basic text-layer extraction and warns about scanned/compressed documents.
- Extracted document text is inserted into the chat composer for the user to review and submit; it is not silently uploaded or sent.

### Validation / limits
- TypeScript/TSX transpilation syntax check passed for 72 source files with zero syntax diagnostics.
- Full `tsc --noEmit`, Vite build, Gradle APK build, and Vivo V2065 test remain unrun because this ZIP has no installed dependencies / Android SDK build environment here.
- Price Watch is target storage + notification on a newly recorded price; it does not perform autonomous retailer scraping or background checks.
- PDF extraction is best-effort and does not OCR scanned pages. DOCX layout/tables may be simplified.

## 2026-11-17 — Android incoming-file UI wiring
- Connected the native Android `jarvis-incoming-files` event to the React app.
- JARVIS now lists incoming shared-file names, MIME types and sizes in the chat when a file is explicitly shared from Android's share sheet.
- This is an incoming-share metadata flow only. It does not yet provide arbitrary outgoing file picking, cloud transfer, or reading files larger than the existing 8 MiB native bridge cap.
- Structural source audit and AndroidManifest XML parse passed. Full TypeScript/Gradle build and Vivo device test remain outstanding.

## 2026-11-17 — Native outgoing file share picker

### Changes
- Added an Android `ACTION_OPEN_DOCUMENT` picker exposed through `JarvisAndroid.pickFileAndShare()`.
- Added a JARVIS composer share button. After the user selects a file, Android opens its system share chooser so the user chooses the destination app/contact.
- Added success/failure/cancel UI status events. The flow does not upload files to a JARVIS server or send them without user selection.

### Validation / limits
- TypeScript/TSX syntax transpilation: 72 source files, zero syntax diagnostics.
- AndroidManifest XML parse and `MainActivity.java` brace-balance checks pass.
- Full dependency installation timed out in this environment; therefore no full TypeScript project check, Vite build, Android Gradle APK build, or Vivo V2065 device test is claimed.
- This is system-mediated file sharing, not automatic peer-to-peer/cloud transfer. Android URI permission and target-app compatibility govern sharing.

## 2026-11-17 – outgoing multi-file share hardening
- Added Android document picker multi-select support (up to 10 files).
- Shares one file with `ACTION_SEND`, multiple files with `ACTION_SEND_MULTIPLE`, preserving URI grants and ClipData.
- Added ClipData fallback for incoming multiple-share intents.
- Kept `onNewIntent` handling for share intents received while the `singleTask` activity is already open.
- Extended structural verifier for weather, file receive, research cross-check, and multi-share wiring.
- Build remains unverified because npm registry access timed out and dependencies are absent from the offline cache; Android Studio/device verification still required.
