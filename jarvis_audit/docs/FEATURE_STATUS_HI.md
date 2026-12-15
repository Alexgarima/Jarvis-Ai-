# JARVIS Feature Status — Current Source Audit

This document distinguishes existing source implementation from verified device behavior. Source presence is not proof that the feature works on every phone.

## Requested features

### 1. Voice App Control — source implementation present
- `AppManager.ts` contains a known app catalogue and Android dynamic package discovery.
- Android `MainActivity.java` uses PackageManager to discover launchable installed apps and exposes launch/capability methods.
- `AIManager.ts` checks installation and creates a Play Store install offer when an app is missing; the UI asks the user before proceeding.
- Limitation: arbitrary package discovery is Android APK-only, not browser preview. Package visibility and OEM/Android restrictions may affect results.

### 2. Smart Memory — source implementation present
- `PersonalMemoryManager.ts` supports explicit save, list/query, search, delete and clear operations.
- `AIManager.ts` routes explicit memory commands and adds saved memory context to online prompts.
- Limitation: memory is stored in localStorage on the current WebView/device. This source does not establish cross-device or account cloud sync. User must explicitly ask JARVIS to remember something.

### 3. Smart Reminders / Native Alarm — source implementation present
- `ReminderManager.ts` parses explicit clock times and relative durations; it does not guess a missing time.
- Android `MainActivity.java` schedules reminders with AlarmManager; `JarvisReminderReceiver.java` shows notifications; `JarvisReminderStore.java` stores native reminders; `JarvisBootReceiver.java` restores them after reboot.
- Limitation: exact alarm permission may be required; without it Android may schedule inexactly. Notification permission, OS battery policy and OEM behavior can affect delivery. PWA timers are foreground-only.

### 4. Offline Phone Commands — partial source implementation present
- `AIManager.ts` contains deterministic local handlers for selected commands, including time/date, flashlight, battery, screen wake lock, game mode, settings and other local flows.
- `OfflineMusicManager.ts` handles local/MediaStore music and IndexedDB file persistence.
- Limitation: only commands implemented locally/native-side can work offline. General conversation, Gemini answers, current information, web search, price lookup and remote services need internet.

### 5. Natural Hindi/Hinglish Voice — source implementation present
- `VoiceManager.ts` enumerates system/native voices and prioritizes suitable Indian Hindi/English voices; it has male-voice selection logic.
- `SpeechManager.ts` handles speech recognition; `MainActivity.java` initializes Android native TextToSpeech.
- Limitation: voice gender, Hindi pronunciation, offline availability and quality depend on installed Android TTS engine/voice packs. Wake word is a separate foreground-service flow and must be tested on device.

## Previously added features

### PDF OCR
- `DocumentReaderManager.ts` extracts selectable PDF text with PDF.js and uses Tesseract.js for scanned Hindi/English pages.
- OCR/PDF.js assets are loaded from CDN; internet is required. Scan quality affects accuracy. Verify names, amounts and tables manually.

### Automatic Price Watch
- `PriceWatchManager.ts` handles watch records and foreground checking.
- Android `JarvisPriceWatchWorker.java` is scheduled with WorkManager at an approximate six-hour interval and posts native notifications when a verified target match is found.
- Web/PWA checks only while the app is visible/open. WorkManager can be delayed by Android Doze, Vivo battery restrictions, network or backend availability. Retailer search results may not always expose a verifiable exact price.

## Validation status for this archive

- ZIP archive integrity: checked separately by `unzip -t`.
- Source-level feature files and integration references: inspected.
- Full `npm install` dependency resolution timed out; Gradle wrapper could not download Gradle because network DNS access to services.gradle.org was unavailable. TypeScript project check, Vite production build, Android Gradle APK build and Vivo V2065 device tests are not completed.
- Therefore this archive must be described as an updated source package, not a verified APK or fully device-tested release.

### 2026-11-17 incremental update
- Android share-sheet se aayi hui files ka event React app me receive hota hai. Supported images attach hoti hain; supported documents read hokar summary prompt ke liye input box me aate hain.
- Composer me Android system document picker ke through outgoing file-share button hai. User file select karta hai aur Android share chooser me destination khud chunta hai.
- Native incoming file content read abhi 8 MiB tak limited hai. Ye system-mediated share hai; JARVIS cloud upload, peer-to-peer transfer, automatic file sending, ya large-file streaming nahi hai.
- Live weather ke liye Open-Meteo API integration add hua. Weather question par Android location permission maangi jaati hai (sirf app ke local WebView origin ke liye); permission/network fail hone par live values invent na karne ka instruction AI ko diya jata hai.
- TypeScript/TSX transpilation syntax check (71 files) aur AndroidManifest XML parse pass. Full npm install timeout hua; Vite build, Gradle APK build aur Vivo device test pending hain.


## समेकित स्थिति — 17 नवंबर 2026

| फीचर | सोर्स में स्थिति | जरूरी सावधानी |
|---|---|---|
| Rahul जैसे नाम से कॉल | Contacts/Call native flows मौजूद | सही contact चुनने और कॉल से पहले confirmation का Vivo पर परीक्षण बाकी |
| Hindi/English बातचीत | भाषा बदलने का local handler मौजूद | सभी conversational follow-ups का end-to-end परीक्षण बाकी |
| Live web research | Google Search grounding के बाद second independent cross-check pass और merged source links का source integration मौजूद | API quota, search quality और दोनों passes का live end-to-end test बाकी |
| Weather | Open-Meteo live forecast + Android geolocation permission source integration मौजूद | Vivo पर permission/GPS/API test बाकी; long-range forecast अभी नहीं |
| File receive | Android share intent से supported image/document content पढ़ने का source integration मौजूद | native read cap 8 MiB; multiple-file UX और large-file transfer नहीं |
| File send | Android system document picker + share chooser और browser attachment input मौजूद | cloud/device-to-device transfer, large-file streaming और Vivo पर वास्तविक परीक्षण बाकी |
| 5 voices / JARVIS-FRIDAY | voice profiles and system voices support मौजूद | उपलब्ध Android TTS voices/voice-pack पर निर्भर; exact 5 voices device पर verify नहीं |
| Screen-off wake word | native microphone foreground service मौजूद | guaranteed always-on hotword नहीं; notification tap app खोलता है |
| Cross-device chat backup | Firebase/auth integration मौजूद | chat history sync completeness अलग से verify नहीं; local memory cross-device sync नहीं |
| Build / APK | source checks only | npm dependencies install, Vite/TypeScript build, Gradle APK build और Vivo V2065 test बाकी |

**ईमानदार रिलीज़ स्थिति:** यह updated source ZIP है, tested APK या production-ready complete release नहीं।
