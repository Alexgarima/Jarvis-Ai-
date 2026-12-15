# JARVIS Project Architecture — Hindi/Hinglish Guide

## JARVIS ka overall design

JARVIS ek React + TypeScript application hai jo Vite se web assets banata hai aur Capacitor ke through Android app mein chalti hai. Android APK ke andar Java `MainActivity` ek `JarvisAndroid` JavaScript bridge deta hai. AI chat aur web search ke liye Express backend (`server.ts`) Gemini API ko server-side call karta hai.

```text
User (text / microphone / image)
             |
          App.tsx
             |
     AIManager.processCommand()
       /             \
Local command        Online request
       |                  |
CommandManager       server.ts -> Gemini
       |
ActionExecutor / UniversalActionEngine
       |
AppManager / ReminderManager / DeviceControlManager / OfflineMusicManager
       |
Browser APIs OR window.JarvisAndroid
       |
Android MainActivity.java -> Android OS APIs
```

## Main feature managers

| Feature | Main source files | Current implementation |
|---|---|---|
| App open / installed app detection | `AppManager.ts`, `MainActivity.java`, `AIManager.ts`, `App.tsx` | Known apps plus Android PackageManager discovery; missing app offers Play Store choice |
| Smart memory | `PersonalMemoryManager.ts`, `AIManager.ts` | Explicit save/query/delete; localStorage persistence; up to 15 memories injected into online AI context |
| Reminders | `ReminderManager.ts`, `JarvisReminderReceiver.java`, `JarvisReminderStore.java`, `JarvisBootReceiver.java` | Relative/clock time parser; AlarmManager native reminder in APK; foreground timer fallback |
| Offline commands | `AIManager.ts`, `CommandManager.ts`, `DeviceControlManager.ts`, `OfflineMusicManager.ts` | Some deterministic local commands and local media work without Gemini; general AI/search does not |
| Hindi/Hinglish voice | `VoiceManager.ts`, `SpeechManager.ts`, `BackgroundWakeManager.ts`, `MainActivity.java` | System/native TTS voice selection and speech recognition; availability depends on installed Android voice data |
| PDF OCR | `DocumentReaderManager.ts` | PDF.js text extraction; scanned page OCR via Tesseract Hindi/English CDN assets |
| Price monitoring | `PriceWatchManager.ts`, `JarvisPriceWatchWorker.java`, `MainActivity.java` | Foreground checks in web/PWA; Android WorkManager approx. 6-hour interval |

## Local command vs online AI

`AIManager.processCommand()` has deterministic local handlers before it sends a request to `/api/jarvis/chat`. This is important: a command that maps to a local device API may work without internet, but open-ended conversation, current facts, price search and live web research need internet/backend access.

Do not move local deterministic actions into the LLM-only path. Do not make the LLM invent whether a native action succeeded.

## Android bridge notes

`MainActivity.java` exposes `JarvisAndroid` using `@JavascriptInterface`. Existing methods include installed-app discovery/capability inspection, app launch, exact-alarm checks/settings, reminder scheduling/cancellation, music access, native TTS and price-watch worker sync. Before adding a bridge method, search for an existing equivalent and check Android permissions/SDK guards.

## Important limitations

- Personal memory is currently local to this WebView/device; do not call it cloud-synced memory.
- Browser/PWA app cannot enumerate arbitrary Android installed packages.
- PWA reminder timers are not reliable when the page/app is closed; Android APK uses native AlarmManager.
- WorkManager's 6-hour interval is approximate and can be delayed by Doze, network, Vivo battery management or backend availability.
- OCR requires internet to load PDF.js/Tesseract CDN resources; scan quality affects accuracy.
- Voice availability depends on Android's installed TTS/speech recognition engines and voice packs.
