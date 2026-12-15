# JARVIS — Gemini Project Guide

> This file is the entry point for Gemini (Google AI Studio, Gemini Code Assist, or another coding assistant). Read it before editing this repository. The authoritative source is the code in this repository; this guide describes the current architecture and must be updated when the code changes.

## 1. Project identity and goals

- Product name: **JARVIS**. Do not rename it to Spider AI or another name.
- Client: React 19 + TypeScript + Vite.
- Android container: Capacitor 8 + native Java Android bridge.
- AI backend: Express (`server.ts`) calling Google Gemini through `@google/genai`.
- Android application ID: `com.jarvis.assistant`.
- Main target used by the owner: Vivo V2065, Android 12. Keep Android 12 compatibility; gate newer APIs by SDK version.
- User-facing language: natural Hindi/Hinglish; code, identifiers, and technical docs may be English.

## 2. Read these documents first

1. `docs/PROJECT_ARCHITECTURE_HI.md` — component and module map, request flow, native bridge.
2. `docs/FEATURE_STATUS_HI.md` — what is already implemented and its real limitations.
3. `docs/GEMINI_CHANGE_PROMPT_HI.md` — safe workflow/prompt for future Gemini changes.
4. `README.md` — local development and build commands.
5. `VOICE-BACKGROUND-TEST-HI.md` — wake-word/background voice caveats and device testing.
6. `JARVIS-OCR-PRICE-UPDATE-REPORT-HI.md` — PDF OCR and price monitoring implementation/limitations.

## 3. Non-negotiable editing rules

- Preserve existing working features. Do not replace a manager with a simplified mock.
- Do not delete or overwrite user data, local storage keys, Firebase configuration, Android services, manifest permissions, Gradle configuration, or build scripts without a demonstrated need and explicit approval.
- Never put API keys, OAuth secrets, Firebase private credentials, tokens, or `.env.local` into source control, generated reports, logs, screenshots, or ZIP deliverables. Use `.env.local` locally and `.env.example` for placeholders only.
- Do not hardcode fake live prices, fake search results, fake installed-app status, fake alarm success, fake call completion, or fabricated notifications.
- A command is successful only after the real native/browser API reports success. Otherwise report the exact limitation/failure.
- Ask for clarification before destructive or permission-sensitive actions. Calls, SMS, messages, purchases, and external sends must keep confirmation safeguards.
- Keep browser/PWA behavior separate from Android APK behavior. `window.JarvisAndroid` exists only in the native Android WebView.
- Keep Android 12 compatibility. Any Android 13+ permission/API must be guarded by `Build.VERSION.SDK_INT` and have an Android 12 fallback.
- Use the existing managers and types. Avoid duplicating features under new names.
- Update this guide and `docs/FEATURE_STATUS_HI.md` whenever a feature's implementation changes.
- Never claim APK/device verification unless an APK was built and tested on a real device. A TypeScript syntax check is not an APK build.

## 4. Architecture at a glance

- `src/App.tsx`: application shell, screens/modals, session state, permissions, manager event subscriptions, UI action orchestration.
- `src/components/`: React UI components. Keep business logic out of components where a manager already owns it.
- `src/modules/AIManager.ts`: local command handling, explicit memory/reminder command routing, online AI request orchestration, structured action responses, grounded web/price flows.
- `src/modules/CommandManager.ts`: Hindi/Hinglish normalization and deterministic command-to-action parsing.
- `src/modules/ActionExecutor.ts`: executes structured actions and calls AppManager/native bridge.
- `src/modules/UniversalActionEngine.ts`: capability-aware in-app actions through supported intents/accessibility.
- `src/modules/AppManager.ts`: known app catalogue, installed-app discovery, capability inspection, package launch, missing-app resolution.
- `src/modules/PersonalMemoryManager.ts`: user-explicit memory stored locally in WebView `localStorage`; memory context is appended to online AI prompts.
- `src/modules/ReminderManager.ts`: reminder parsing, local persistence, foreground timers, and native AlarmManager scheduling bridge.
- `src/modules/VoiceManager.ts`: speech synthesis voice discovery/selection, Hindi/Hinglish voice choice, speaking.
- `src/modules/SpeechManager.ts`: speech recognition/microphone workflow.
- `src/modules/BackgroundWakeManager.ts`: wake-word/background voice coordination.
- `src/modules/OfflineMusicManager.ts`: local audio/MediaStore playback, IndexedDB persistence and media-session integration.
- `src/modules/DeviceControlManager.ts`: supported local device controls (for example flashlight, battery, wake lock, game mode) via available APIs.
- `src/modules/DocumentReaderManager.ts`: PDF text extraction and scanned-page OCR.
- `src/modules/PriceWatchManager.ts`: price watch storage, foreground checks and native worker synchronization.
- `android/app/src/main/java/com/jarvis/assistant/MainActivity.java`: JavaScript bridge named `JarvisAndroid`, Android intents, permissions, TTS, reminders, installed-app discovery, music and price-watch integration.
- `JarvisReminderReceiver.java`, `JarvisReminderStore.java`, `JarvisBootReceiver.java`: native reminder notification, persistence and reboot rescheduling.
- `JarvisPriceWatchWorker.java`: WorkManager-based periodic background price check.
- `JarvisWakeForegroundService.java`: foreground wake-word service.
- `JarvisAccessibilityService.java`: explicitly enabled accessibility integration; do not use it to bypass Android security or user consent.
- `server.ts`: Express backend and Gemini/web-search API routes. Keep provider secrets server-side.

## 5. Important user flows

### Text/voice command
1. UI receives text or speech in `App.tsx`.
2. `AIManager.processCommand()` first handles deterministic local commands where available.
3. `CommandManager` parses a structured action.
4. `AppManager`/`ActionExecutor`/`UniversalActionEngine` execute supported actions.
5. Only general knowledge/research tasks that need the model are sent to the server endpoint `/api/jarvis/chat`.
6. Online requests can include explicit saved-memory context; do not send private data unnecessarily.

### Opening an app
- `AppManager.syncDynamicallyDiscoveredAndroidApps()` asks `JarvisAndroid.discoverInstalledAppsJson()` for launchable installed packages.
- `inspectAppCapabilities()` checks actual installed status/capabilities.
- If a requested Android app is missing, `AIManager` returns a pending Play Store install offer. The UI handles the user's choice. Do not auto-install or claim install success.
- PWA preview cannot enumerate arbitrary Android packages; it can only use known web fallbacks.

### Memory
- Only explicit user memory commands should create saved memories.
- Current persistence is device/WebView `localStorage`, not cloud/account sync.
- The user can disable, search, delete, or clear memory through the manager/UI.
- Never silently save sensitive personal information or infer a memory from an ordinary conversation.

### Reminders and alarms
- `ReminderManager` parses explicit time/duration and refuses to invent a missing time.
- Android APK schedules a native `AlarmManager` receiver through `JarvisAndroid.scheduleNativeReminderJson()`.
- Exact alarms depend on OS permission/settings; Android can schedule inexact alarms otherwise.
- `JarvisBootReceiver` restores stored reminders after reboot. Notification permission and OEM battery settings may affect delivery.
- Web/PWA timers are foreground-only and are not reliable closed-app alarms.

### Offline behavior
- Deterministic local commands can work without Gemini/server connectivity if they use local/native APIs.
- General conversation, live web search, current prices, server-side Gemini and OCR CDN assets require internet.
- Offline music can play local tracks after media/storage access has been granted and tracks are available.
- Do not describe the entire assistant as fully offline.

### Voice
- `VoiceManager` chooses available system/native voices and prefers Indian Hindi/English and male options when available.
- Actual voice quality/language availability depends on the Android TTS engine and installed voice data.
- Wake-word behavior is distinct from ordinary speech recognition and depends on the Android foreground service, microphone permission, battery policy and device testing.

## 6. Build and validation

- Install Node.js LTS and dependencies: `npm install`.
- Web build: `npm run build`.
- Type check: `npm run lint` (uses the repository's TypeScript configuration).
- Android sync: `npm run cap:sync`.
- Windows debug APK: run `BUILD-JARVIS-WINDOWS.bat` or `npm run cap:build` from a configured Windows environment with Android SDK/JDK.
- Unix debug APK: `npm run cap:build:unix` where Android SDK/JDK/Gradle prerequisites are configured.
- Never commit `android/local.properties`, signing keys, `.env.local`, `node_modules`, build outputs or personal chat/watch data.
- After a code change, report which commands actually ran and their exit status. If build/device testing was not possible, state that clearly.

## 7. Required response format for Gemini code work

When asked to change JARVIS:
1. Summarize the exact files/features to be changed.
2. Inspect the existing implementation before editing.
3. Make the smallest compatible change; do not re-implement an existing manager.
4. Preserve all unrelated files and user data.
5. Run available validation (typecheck/build/tests) and show actual results.
6. List changed files, user-visible behavior, permissions, internet requirements, Android-vs-PWA differences, and known limitations.
7. If unable to build/test, explicitly say so. Never say “complete” just because code was written.
