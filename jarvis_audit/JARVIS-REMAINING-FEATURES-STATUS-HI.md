# JARVIS – Remaining Features Update (17 Nov 2026)

## Is update mein kiye gaye source changes

### Android file receive/share foundation
- Android manifest mein `ACTION_SEND`, `ACTION_SEND_MULTIPLE` aur `content://` `ACTION_VIEW` intent filters add kiye.
- `MainActivity` ab Android share sheet/file manager se aane wale content URIs capture karta hai (maximum 10 pending items).
- JavaScript bridge methods add: `consumeIncomingSharedFiles()`, `readIncomingSharedFileBase64(index)` (8 MiB safety cap), `shareIncomingFile(index, title)` and `shareContentUri(...)`.
- `src/modules/NativeFileTransferManager.ts` add kiya; incoming shared file metadata, explicit read-to-File aur share-again methods provide karta hai.
- App file content ko background mein silently read nahi karta; user ko Android Share sheet se JARVIS select karna hota hai.

## Jo abhi bhi complete / device-verified nahi hai

1. **Full File Transfer UI:** Native receive/share bridge available hai, lekin chat UI mein polished attachment picker, progress, cancel, upload/download, cloud sync aur arbitrary large ZIP/APK transfer workflow abhi integrate nahi hua. Base64 read 8 MiB tak limited hai. Isliye is feature ko complete file-transfer product na samjhein.
2. **Background Wake Word:** Native foreground microphone service aur Web Speech fallback pehle se source mein hain. Android/Vivo background mic restrictions, speech provider, language pack, notification permission, battery optimisation aur lock-screen behaviour ke karan 100% always-on guarantee nahi di ja sakti. Force-stop ke baad Android service ko restart nahi karne deta. User ko wake toggle on, mic + notification permissions grant, aur Vivo battery settings mein unrestricted/background allow karna hoga. Device test required.
3. **Weather:** Follow-up source integration now uses Open-Meteo and device geolocation. Runtime location permission, GPS, API connectivity and Vivo device behavior still need testing; no live result is guaranteed until those checks pass.
4. **Deep Research:** The general web-search endpoint now makes a second grounded cross-check pass and merges its grounding source links when the second pass succeeds. Live backend/API behavior and source quality still need end-to-end testing; if the second pass times out, the first grounded answer is retained without claiming independent verification.

## Verification
- Android manifest XML parsed successfully.
- Source verifier executed separately; result recorded in release report.
- ZIP integrity test executed after packaging.
- Full Gradle/APK build and Vivo V2065 test were not available in this environment; do not install as a certified release until built and tested.

## 17 Nov 2026 – follow-up code integration

### Live weather (new source integration)
- Added `src/modules/WeatherManager.ts` using Open-Meteo's public forecast endpoint; no API key is required.
- Weather questions now request device geolocation, fetch current conditions plus today/tomorrow summary, and pass the returned measurements to the AI prompt.
- Android manifest now declares coarse/fine location. `MainActivity` enables WebView geolocation and requests Android runtime permission only for the local Capacitor `localhost` origin. Approximate location is accepted.
- If permission or network fails, the prompt explicitly tells JARVIS not to invent current weather.
- Limitation: actual permission prompt, GPS availability, API connectivity and weather accuracy still need testing on Vivo V2065.

### Incoming file content (new source integration)
- After the user explicitly shares a file to JARVIS, the app now attempts to read image files and attach them for analysis, or extract supported document text and prepare a summary prompt.
- Supported document formats follow `DocumentReaderManager` (PDF, DOCX, TXT, MD, CSV, JSON, HTML, XML); native incoming file reads remain capped at 8 MiB.
- Unsupported formats, unreadable files and files over the cap are reported instead of being treated as successfully analyzed.
- Limitation: multiple-file UX, large-file streaming, upload/download and cloud/device-to-device transfer are still not implemented.

### Deep research follow-up integration
- General web research now runs a second Google Search-grounded pass that is asked to independently verify dates, numbers, eligibility, prices and changing claims against primary/independent sources.
- Source URLs from both passes are deduplicated and safety-checked before they are returned.
- The verification pass has a 14-second timeout; if it fails, the first grounded result is returned without an independent cross-check section.
- Limitation: live API quota, search quality, and the final answer/source accuracy have not been tested in this offline build environment.

## 17 Nov 2026 – additional outgoing multi-file share fix
- Android document picker now enables multi-selection (up to 10 selected URIs are passed to the Android share chooser).
- One selected file uses `ACTION_SEND`; multiple selected files use `ACTION_SEND_MULTIPLE` with `EXTRA_STREAM` and `ClipData` URI grants.
- Incoming `ACTION_SEND_MULTIPLE` now falls back to `ClipData` when providers omit `EXTRA_STREAM`.
- `onNewIntent` continues to route incoming share intents when JARVIS is already running (`singleTask` activity).
- The app's share control tooltip now says one or more files.
- Source verifier now checks the incoming-file bridge, weather integration, research cross-check, app-already-open handling, and multi-file picker/share wiring.

### Important limits (unchanged)
- Multi-file share uses Android's share chooser; it is not a cloud sync or peer-to-peer transfer service.
- Large incoming files remain limited to 8 MiB for JS content reading. Files may still be shared by URI to other Android apps.
- Android wake-word detection relies on the phone's installed speech-recognition service. It can notify and open JARVIS when tapped; it is not a guaranteed hands-free, offline, always-listening hotword engine.
- No build or Vivo device test is claimed. `npm install` could not complete in this environment (registry request timed out; offline cache has no Capacitor package), so Vite/TypeScript and Gradle builds remain unverified.
- After opening this source on a PC with internet, run `npm install`, `npm run build`, `npx cap sync android`, then build the APK from Android Studio or `cd android && gradlew.bat assembleDebug`. Do not install the stale bundled WebView assets without running the build/sync steps first.
