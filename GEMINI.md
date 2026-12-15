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
- `src/modules/AIManager.ts`: local command handling, explicit memory/reminder command routing, online AI SSE streaming orchestration (`/api/jarvis/chat/stream` with full multi-turn history — routing greetings and mood chats online instead of local canned interception, with optional already-granted `coords`, 25s chat timeout, 404/auth-gate diagnostics, direct Open-Meteo weather & Wikipedia knowledge fallbacks, and offline casual/history/weather guards), structured action responses, grounded web/price flows.
- `src/modules/CommandManager.ts`: Hindi/Hinglish normalization and deterministic command-to-action parsing (with informational vs actionable WhatsApp/message guards).
- `src/modules/IntentClassifier.ts`: intent routing for fast/travel/metro/shopping vs tech troubleshooting and general chat.
- `src/modules/ActionExecutor.ts`: executes structured actions and calls AppManager/native bridge.
- `src/modules/UniversalActionEngine.ts`: capability-aware in-app actions through supported intents/accessibility.
- `src/modules/AppManager.ts`: known app catalogue, installed-app discovery, capability inspection, package launch, missing-app resolution.
- `src/modules/PersonalMemoryManager.ts`: user-explicit memory stored locally in WebView `localStorage`; memory context is appended to online AI prompts.
- `src/modules/ReminderManager.ts`: reminder parsing, local persistence, foreground timers, and native AlarmManager scheduling bridge.
- `src/modules/VoiceManager.ts` & `src/utils/speechText.ts`: unified Web & Android APK Gemini Neural Voice priority (`/api/jarvis/tts` via `v1beta`, `18.5s` timeout synchronized above server `14.5s` budget, APK `nativeHttpRequestViaBridge` fallback when WebView CORS strips responses, barge-in `AbortController` cleanup without tripping cooldown, auth/quota/offline-aware fallback gating), Android APK `JarvisAndroid.playNeuralAudioBase64` (`MediaPlayer`) neural WAV playback + safe mobile `unlockAudio()` + `Blob` ObjectURL HTMLAudio fallback before WebView `AudioContext`, gapless Promise-deduplicated prefetch + bounded cache, progressive SSE sentence speech queue (`startStreamingSpeechSession` / `pushStreamingTextDelta` / `finishStreamingSpeechSession`), no silent fallback to robotic OS TTS unless user opts into `allowOfflineDeviceFallback` or selects an explicit device voice URI, global complete-response resolution (`resolveFullSpokenText`), Hinglish normalization (`Wi-Fi`/`&`/`hn`/`btao`), unlimited-length sequential sentence chunking (`splitIntoSpeechChunks` <= 220 chars), and voice notices (`onVoiceNotice`).
- `src/modules/SpeechManager.ts`: 3-tier speech recognition pipeline — (1) Android Native `SpeechRecognizer` bridge (`jarvis-native-stt` with `busy` + transient `audio-capture` retry), (2) Browser `SpeechRecognition` with `activeMode` race guards, and (3) `MediaRecorder` + RMS silence VAD -> `POST /api/jarvis/transcribe` (`13s` timeout, `gemini-3.5-transcribe`) fallback, with acoustic level emission, safe `inactive` recorder cleanup, and mic beep suppression.
- `src/modules/AudioFocusManager.ts`: reference-counted transient audio focus coordinator (`listening` / `speaking` / `processing`) that pauses `OfflineMusicManager`, in-page media elements, and Android third-party audio via `JarvisAndroid.requestTransientAudioFocus`, then gracefully resumes/abandons focus afterward.
- `src/modules/LiveVoiceSessionManager.ts`: persistent Continuous Live Voice Mode state machine (`listening` / `thinking` / `executing` / `speaking` / `paused`), multi-command context memory (`lastApp`, `lastChannel`, `lastVideoQuery`, `lastContact`, `lastSinger`, `playedVideoIds`, `recentSongQueries`), 2200ms duplicate-utterance suppression, confirmation-gated WhatsApp/UI send state (`pendingConfirmation`), and WebView <-> `JarvisAndroid` native live sync.
- `src/modules/BackgroundWakeManager.ts`: wake-word/background voice coordination (`setEnabled`, `setFloatingOrbEnabled`, Hindi/Hinglish/English wake boundaries, native `jarvis-native-wake` event handling, foreground/background mic isolation while WebView is `visible`, and `jarvis-native-resume` microphone permission revocation sync) synchronized from `App.tsx` on mount and Settings changes.
- `src/modules/OfflineMusicManager.ts`: local audio/MediaStore playback, IndexedDB persistence and media-session integration.
- `src/modules/DeviceControlManager.ts`: supported local device controls (for example flashlight via native `CameraManager.setTorchMode` first, Android settings pages via `executeUniversalInAppActionJson`, battery, wake lock, game mode) via available APIs.
- `src/modules/DocumentReaderManager.ts`: PDF text extraction and scanned-page OCR.
- `src/modules/PriceWatchManager.ts`: price watch storage, offline-aware manual `checkNow()`, foreground checks, and native worker synchronization.
- `src/modules/WhatsAppNotificationManager.ts`: phone/WhatsApp notification storage, unread reading (`buildNotificationReadResponse`), and mark-read/clear actions surfaced in `SettingsModal.tsx` (`Notifications` tab).
- `src/components/AutomationBuilderModal.tsx` & `src/modules/AutomationManager.ts`: custom commands and multi-step routines (`Wake Lock`, `Torch`, `DND`, `Play Music`, `15m Reminder`, `Settings`, `Voice Message`).
- `src/components/SettingsModal.tsx`: directory-style settings including `Voice` (`Background Live Listening` ON/OFF toggle, `Offline Device Voice Fallback` opt-in toggle, inline neural voice error notice + Jarvis/Friday Neural presets), `Notifications` (Price Watch Alerts & Phone Notification Reader), `Connected Apps` (Gmail OAuth, Installed Apps, and APK/Remote `AI Server Connection` health probe & custom origin configuration), and `Data & Privacy` (confirmed `Reset Preferences to Defaults`).
- `src/modules/PermissionManager.ts`: unified Web/PWA and Android native permission tracking (`call_phone`, `contacts_call`, `call_assistant`, `microphone`, `overlay_display`, `default_assistant`, `accessibility`, battery exemption) plus `setBackgroundLiveListeningEnabled` / `isBackgroundLiveListeningEnabled`, `hasNativeAccessibilityPermission()`, `openAccessibilitySettings()`, `jarvis-permission-result`, and `jarvis-native-resume` synchronization.
- `src/modules/IncomingCallAssistantManager.ts` & `src/components/IncomingCallAssistantModal.tsx`: incoming call detection subscriber (`jarvis-incoming-call`), contact + memory enrichment, optional spoken caller announcement, strictly explicit permission-gated answering (`answerCallWithPermission`) and declining (`declineOrEndCallWithPermission`), Speakerphone toggle, quick Hindi/Hinglish & Gemini AI scripts, confirmed busy/callback SMS, and call-note saving.
- `src/modules/SelfHealingManager.ts` & `src/components/ErrorBoundary.tsx`: captures React render crashes, uncaught `error`/`unhandledrejection` events, `/api/jarvis/*` 5xx/network failures, corrupted `localStorage` JSON, and stuck speech synthesis queues; applies deterministic runtime repairs and AI root-cause diagnosis (`/api/jarvis/self-heal`).
- `src/modules/DynamicFeatureManager.ts`, `src/components/SelfEvolutionModal.tsx` & `src/components/DynamicWidgetModal.tsx`: voice/text self-coding feature builder (`/api/jarvis/self-code` with offline widget templates) that installs custom sandboxed interactive widgets (`<iframe sandbox="allow-scripts">`) and workflows in WebView runtime storage without modifying native APK binaries.
- `src/modules/ApkEngineManager.ts`, `src/utils/axmlParser.ts` & `src/components/ApkModificationStudioModal.tsx`: complete No-Root APK Modification Engine (`open_apk_studio` command + Tools menu / Settings entry) providing Storage Access Framework APK inspection, binary AXML decoding, AI architecture/permission analysis (`/api/jarvis/apk/analyze`), security-guardrailed plaintext asset/resource patching (`/api/jarvis/apk/generate-patch`) with unified diff approval, strictly allowlisted non-shell Terminal (`apk`, `patch`, `shizuku`, `help`, `clear`), memory-safe ZIP rebuild + `STORED` alignment, original untouched backup & rollback, official Android `PackageInstaller` install + signature-conflict explanation, and optional Shizuku detection.
- `android/app/src/main/java/com/jarvis/assistant/MainActivity.java`: JavaScript bridge named `JarvisAndroid`, `nativeHttpRequestAsync` (`jarvis-native-http-result` via `apkEngineExecutor`) CORS-bypass diagnostic/proxy bridge, Android intents (`Settings.ACTION_SETTINGS` + normalized alias launching), persisted JARVIS/FRIDAY voice + background live listening preferences (`jarvis_voice_prefs` `SharedPreferences`, `setBackgroundLiveListeningEnabled` / `isBackgroundLiveListeningEnabled`, `syncVoicePreferencesJson`), foreground native `SpeechRecognizer` STT (`hasNativeSpeechRecognition`, `startNativeSpeechRecognition`, `stopNativeSpeechRecognition`, `jarvis-native-stt` event) with `skipMusic` STT-to-TTS stream unmute protection, foreground & background Neural TTS `MediaPlayer` playback (`FileInputStream.getFD()` data source, `playNeuralAudioBase64` with MediaTek Android 12 `PlaybackParams` guard / `stopNativeNeuralAudio` dispatching `jarvis-native-neural-tts-*`, plus chunked sequential `speakBackgroundLiveTts` -> `/api/jarvis/tts` -> `splitSpeechChunksForNative`), Continuous Live Mode bridge (`startContinuousLiveMode`, `stopContinuousLiveMode`, `pauseContinuousLiveMode`, `resumeContinuousLiveMode`, `updateLiveModeState`, `bringJarvisToFront`, `syncLiveContextJson`, `setLiveApiOrigin`, `executeAccessibilityCommandJson`, `readVisibleScreenJson`, `getLiveAccessibilityReportJson`, background `handleBackgroundLiveUtterance()` with music & follow-up routing, and `jarvis-live-background-sync` / `jarvis-live-mode-control` events), Digital Assistant handoff (`jarvis-native-assist`, `isDefaultDigitalAssistant`, `openDefaultAssistantSettings` via `RoleManager.ROLE_ASSISTANT` / `ACTION_VOICE_INPUT_SETTINGS`), hardware flashlight (`setFlashlightTorchJson`), native Clock (`setNativeClockAlarm`, `setNativeClockTimer`), `openNativeCamera`, overlay & battery optimization helpers (`hasOverlayPermission`, `openOverlaySettings`, `isIgnoringBatteryOptimizations`, `requestIgnoreBatteryOptimization`, `setWakeFloatingOrbEnabled`), transient `AudioManager` focus (`requestTransientAudioFocus` / `abandonTransientAudioFocus`), runtime `CALL_PHONE` + `READ_CONTACTS` permissions (`requestCallAndContactsPermissions`), Incoming Call Assistant permissions & Telecom controls (`requestCallAssistantPermissions`, `hasPhoneStatePermission`, `hasAnswerCallsPermission`, `hasCallLogPermission`, `getCurrentCallStateJson`, `answerIncomingCall`, `rejectOrEndCall`, `setCallSpeakerphone`, `sendBusySmsDirect`), reminders, installed-app discovery, music, price-watch, and No-Root APK Studio SAF/builder/signer/installer/Shizuku bridge methods (`pickApkWithSaf`, `listInstalledUserApksJson`, `importInstalledApkAsync`, `inspectApkPathJson`, `readApkEntryJson`, `buildAndSignApkAsync`, `listApkBackupsAndBuildsJson`, `restoreApkBackupJson`, `installBuiltApkJson`, `getShizukuStatusJson`, `openShizukuApp`, `inspectPackageWithShizukuJson`).
- `JarvisApkEngine.java`, `JarvisApkInstallReceiver.java`, & `JarvisShizukuBridge.java`: native Android 12+ (`minSdk 24`+, Vivo V2065 safe) streaming APK Inspector, untouched original backup manager, RSA-2048 v1 (`MANIFEST.MF` + `JARVIS.SF` + ASN.1 DER PKCS#7 `JARVIS.RSA`) & streaming 1MB-chunk APK Signature Scheme v2 (`APK Sig Block 42`) builder/signer preserving `STORED` 4-byte aligned `resources.arsc`/`.so` + `PackageManager.getPackageArchiveInfo` verification, official `PackageInstaller` session receiver (`FLAG_MUTABLE` on Android 12+), and pure-SDK optional Shizuku availability diagnostics.
- `JarvisCallStateReceiver.java` & `JarvisNotificationListenerService.java`: native `PHONE_STATE` broadcast monitoring (`RINGING`/`OFFHOOK`/`IDLE`), `ContactsContract.PhoneLookup` caller resolution, Dialer/Truecaller notification fallback caller-ID capture, and explicit-consent incoming call notification (`jarvis_call_assistant_open`) without ever silently auto-answering calls.
- `JarvisVoiceInteractionService.java`, `JarvisVoiceInteractionSessionService.java`, `JarvisVoiceInteractionSession.java`, `JarvisRecognitionService.java` (with `@xml/interaction_service` and `@xml/recognition_service`): Android Digital Assistant registration (`BIND_VOICE_INTERACTION`, `ASSIST`/`VOICE_COMMAND` filters) and non-self speech recognizer delegation so JARVIS never recursively binds to itself.
- `JarvisReminderReceiver.java`, `JarvisReminderStore.java`, `JarvisBootReceiver.java`: native reminder notification, persistence and reboot rescheduling.
- `JarvisPriceWatchWorker.java`: WorkManager-based periodic background price check.
- `JarvisWakeForegroundService.java`: foreground wake & Continuous Live Mode voice service (`ACTION_START_LIVE_MODE`, `ACTION_STOP_LIVE_MODE`, `ACTION_TOGGLE_PAUSE`, `ACTION_UPDATE_LIVE_STATE`), notification controls (Pause/Resume, Open JARVIS, Stop Live), Android 12+ `RECORD_AUDIO` checks inside `ACTION_START_LIVE_MODE` / `togglePauseState()` & FGS `IllegalStateException`/`SecurityException` guards, `6500ms` `recognitionStartWatchdogRunnable` preventing stuck recognizer starts, API 24+ `ConnectivityManager.NetworkCallback` auto-recovery + bounded backoff when offline/network returns, network-aware recognizer selection (online Hindi/Hinglish vs offline fallback), 54dp color-coded `TYPE_APPLICATION_OVERLAY` Floating Mini-Orb, TTS echo-lock + 420ms cooldown + 35s `speakingWatchdogRunnable` (`notifySpeakingStateFromNative`), 2200ms duplicate utterance guard, and continuous outside-app Live command routing (`MainActivity.handleBackgroundLiveUtterance`).
- `JarvisAccessibilityService.java`: real Android Accessibility Service (`accessibility_service_config.xml`) supporting `executeUiAutomationJson`, `readVisibleScreenSnapshotJson`, `getLiveAccessibilityStatusJson`, real YouTube controls (`open`, `search`, `play_query`, `play`, `pause`, `fullscreen`, `seek_forward`, `seek_backward`, `open_channel`, `play_latest_video`, `open_comments`, `close`), real confirmation-gated WhatsApp controls (`open`, `search_chats`, `open_chat`, `read_visible_messages`, `draft_message`, confirmed `send_confirmed_message`, `navigate_back`), and general Android UI interactions (`OPEN_APP`, `CLICK_TEXT`, `ENTER_TEXT`, `SCROLL`, `GLOBAL_BACK`, `GLOBAL_HOME`, `RECENTS`, `READ_SCREEN`, `DISMISS_UNEXPECTED_POPUP`). Never bypasses password fields or user send confirmation.
- `server.ts`: Express backend with genuine multi-turn Gemini conversation history (`contents`), model-safe `ThinkingLevel` (`MINIMAL` mapped to `LOW` on `gemini-4-hydrogen`, `MINIMAL` kept for `gemini-3.1-flash-lite`) + SSE streaming (`/api/jarvis/chat/stream`), Gemini `v1beta` Neural TTS (`/api/jarvis/tts`, `14.5s` budget + honest classified error JSON), Gemini Audio Transcribe (`/api/jarvis/transcribe`), Open-Meteo live weather & Google News India RSS routes, YouTube `excludeIds`/honest `searchOnly` resolution (no hardcoded fallback videos), classified `auth`/`quota`/`timeout`/`server` errors instead of fabricated local chat replies (`/api/jarvis/chat`, `/api/jarvis/research`, `/api/jarvis/self-heal`, `/api/jarvis/self-code`), and security-guardrailed APK inspection/patching endpoints (`/api/jarvis/apk/analyze`, `/api/jarvis/apk/generate-patch` blocking auth/DRM/licensing/integrity bypasses and compiled binary targets). Keep provider secrets server-side.
- `src/utils/apiOrigin.ts`: resolves backend API origin (`VITE_API_ORIGIN` optional override, `DEFAULT_REMOTE_API_ORIGIN` for Capacitor/APK, `setCustomApiOrigin`, `nativeHttpRequestViaBridge`, `probeServerHealth` with `aiConfigured`, and `classifyApiFailure` including HTTP 404/302 auth/cleartext HTTP detection) without prompting users for missing env variables.

## 5. Important user flows

### Text/voice command
1. UI receives text or speech in `App.tsx`.
2. `AIManager.processCommand()` first handles deterministic local commands where available.
3. `CommandManager` parses a structured action (skipping informational/ambiguous questions).
4. `AppManager`/`ActionExecutor`/`UniversalActionEngine` execute supported actions cleanly without double-launching.
5. Only general knowledge/research tasks that need the model are sent to `/api/jarvis/chat` with multi-turn alternating history.
6. Online requests can include explicit saved-memory context; do not send private data unnecessarily.

### Opening an app
- `AppManager.syncDynamicallyDiscoveredAndroidApps()` asks `JarvisAndroid.discoverInstalledAppsJson()` for launchable installed packages, and `AIManager` uses read-only `checkAndLaunchOnAndroid(..., false)` so `ActionExecutor` performs the single real launch.
- `MainActivity` supports `Settings.ACTION_SETTINGS` fallback and normalized app alias resolution (`yt`, `wa`, `chrome`, etc.).
- If a requested Android app is missing, `AIManager`/`ActionExecutor` returns a pending Play Store install offer; if installed yet OS launch failed, `ActionExecutor` reports launch failure honestly.
- PWA preview cannot enumerate arbitrary Android packages; it can only use known web fallbacks.

### Memory
- Supports both explicit user memory commands (`remember that...` / `yaad rakhna...`) and opt-out **Auto-Learn from Conversations** (`jarvis_auto_memory_enabled_v1`) for durable personal facts, preferences, relationships, and key dates (`extractedMemories` + `extractSafeLocalMemories`).
- Current persistence is device/WebView `localStorage`, with JSON **Backup Export & Import** (`PersonalMemoryManager.exportMemories` / `importMemories` with sensitive-content filtering and semantic deduplication) plus live **Memory Search** in `Settings → Memory`.
- The user can disable Memory or Auto-Learn independently, add/search/export/import/delete/clear any item (`Auto-learned` vs `Saved`), through `Settings → Memory` and `Settings → Data & Privacy`.
- Never save sensitive secrets (passwords, OTPs, PINs, CVVs, Aadhaar/PAN, bank/card numbers, tokens) — enforced via `PersonalMemoryManager.isSensitiveMemoryContent()`.

### Reminders and alarms
- `ReminderManager` parses explicit time/duration and refuses to invent a missing time.
- Android APK schedules a native `AlarmManager` receiver through `JarvisAndroid.scheduleNativeReminderJson()`.
- Exact alarms depend on OS permission/settings; Android can schedule inexact alarms otherwise.
- `JarvisBootReceiver` restores stored reminders after reboot. Notification permission and OEM battery settings may affect delivery.
- Web/PWA timers are foreground-only and are not reliable closed-app alarms.

### Default Digital Assistant (Android)
- `AndroidManifest.xml` declares `ASSIST`, `VOICE_COMMAND`, and `VOICE_SEARCH_HANDS_FREE` on `MainActivity` plus `.JarvisVoiceInteractionService`, `.JarvisVoiceInteractionSessionService`, and `.JarvisRecognitionService` (`@xml/interaction_service`, `@xml/recognition_service`).
- `SettingsModal.tsx` (Voice & Permissions sections) and `"Jarvis ko default assistant banao"` open Android's `RoleManager.ROLE_ASSISTANT` / `ACTION_VOICE_INPUT_SETTINGS` picker; `MainActivity` dispatches `jarvis-native-assist` so `App.tsx` opens Live Voice (`SpeakingChatView`) or executes an inline query immediately.
- Browser/PWA preview cannot register as Android's system Digital Assistant; requires an installed APK and user selection in `Settings → Apps → Default apps → Digital assistant app` on Vivo Android 12.

### Offline behavior
- Deterministic local commands can work without Gemini/server connectivity if they use local/native APIs.
- General conversation, live weather/news, live web search, current prices, server-side Gemini and OCR CDN assets require internet.
- Offline music can play local tracks after media/storage access has been granted and tracks are available.
- Do not describe the entire assistant as fully offline.

### Always-On Continuous Live Voice & Real Android App Control
- `LiveVoiceSessionManager.ts` + `SpeakingChatView.tsx` + `AIOrb.tsx` maintain a persistent Live Voice session (`listening` / `thinking` / `executing` / `speaking` / `paused`) with tap/mic barge-in interruption while speaking, hardened auto-resume (not aborted by words like `"internet"` inside replies), and session context (`lastApp`, `lastChannel`, `lastVideoQuery`, `lastContact`, `lastSinger`, `playedVideoIds`, `recentSongQueries`) until explicitly stopped (`"Jarvis, Live Mode band karo"`, `"Stop listening"`, `"Jarvis, sunna band karo"`, or Stop button). Users can also Pause/Resume via voice (`"Jarvis, pause"`, `"Jarvis, resume"`) or UI button, and return via `"Jarvis, wapas JARVIS par aao"`.
- On Android APK, switching to YouTube/WhatsApp/other apps keeps `JarvisWakeForegroundService` active in Live Mode (with color-coded 54dp Floating Mini-Orb, persistent notification controls, echo-lock during TTS, and 2200ms duplicate guard), executing commands in Java via `MainActivity.handleBackgroundLiveUtterance()` -> `JarvisAccessibilityService` (or `/api/jarvis/chat` HTTP fallback) and syncing transcripts back when WebView resumes (`jarvis-live-background-sync`). Voice gender/URI/pitch/rate persist across foreground and background TTS via `jarvis_voice_prefs` `SharedPreferences`.
- Real Android UI automation (`CommandManager.ts` -> `AIManager.ts` -> `ActionExecutor.ts` -> `JarvisAccessibilityService.java`) supports general UI actions, YouTube voice workflow (open, search, `play_query`, play, pause, fullscreen, seek +/- seconds, open channel, play channel's latest video, open comments, close), and WhatsApp voice workflow (open, search chats, open contact chat, read visible messages excluding password inputs, navigate back, draft message + strict explicit confirmation before sending). No hardcoded singer or video ID fallbacks are substituted on misses.
- Android **Accessibility Service is strictly optional** (default OFF; never forced or repeatedly redirected). Normal app opening, YouTube open/search/music links, WhatsApp open/direct contact links, Live Voice, AI chat, calling, alarms, weather, and news all work cleanly without Accessibility. Only advanced cross-app UI controls (`SCROLL`, `CLICK_TEXT`, `READ_SCREEN`, YouTube in-player pause/seek/fullscreen, WhatsApp in-app chat search/reading/auto-typing) require the user to opt in via Settings → Permissions → Advanced Android Accessibility (Optional), and clearly explain when disabled. Browser/PWA continues foreground Live Mode and Web URL actions cleanly without crashing or prompting endlessly.

### Incoming Call Understanding & Permission-Based AI Call Assistant (Android)
- `JarvisCallStateReceiver.java` listens to `android.intent.action.PHONE_STATE` (`RINGING` / `OFFHOOK` / `IDLE`), resolves caller names via `ContactsContract.PhoneLookup` or `JarvisNotificationListenerService.getRecentIncomingCallLabel()`, and notifies `MainActivity` + `IncomingCallAssistantManager.ts` (`jarvis-incoming-call`).
- Calls are **never** silently auto-answered. JARVIS announces caller details and waits for explicit user confirmation (button tap or explicit voice consent like `"haan uthao"` / `"call uthao"` / `"kaat do"`), then invokes `TelecomManager.acceptRingingCall()` or `TelecomManager.endCall()` in `MainActivity.java`.
- Android 12 non-root restriction: third-party apps cannot inject TTS audio directly into the private cellular call uplink; `IncomingCallAssistantModal.tsx` therefore routes AI voice replies over **Speakerphone** (`setCallSpeakerphone(true)`) so the phone's microphone carries JARVIS's voice clearly, alongside Gemini/Hinglish reply drafts, confirmed busy/callback SMS, and call-note saving to `PersonalMemoryManager`.
- Browser/PWA preview cannot monitor cellular telephony broadcasts and provides an explicitly labeled Demo/Preview mode only.

### No-Root APK Modification Engine
- Accessible via Sidebar → Tools → **APK Mod Studio (No-Root)**, **Settings → Connected Apps / Advanced Tools**, or commands like `"APK studio kholo"` / `"APK inspector kholo"`.
- Zero root required; Shizuku (`moe.shizuku.privileged.api`) integration is strictly optional (`JarvisShizukuBridge.java`).
- **Supported**: Standalone `.apk` files picked via Android Storage Access Framework (SAF) or user-installed APKs explicitly copied to app-private workspace (`filesDir/jarvis_apk_studio/`), AXML binary `AndroidManifest.xml` / `res/*.xml` decoding, AI structure & permission audit, security-guardrailed plaintext asset/config patching (`assets/*`, `res/raw/*`, `.json`/`.html`/`.js`/`.css`/`.xml`/`.properties`), unified diff review + approval, strictly allowlisted terminal commands (`help`, `clear`, `apk`, `patch`, `shizuku` — zero OS shell execution), backup & restore, per-device RSA-2048 v1+v2 signing (Android APK), and official `PackageInstaller` installation with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` signature-conflict explanation.
- **Unsupported & Blocked**: `.apks`/`.xapk`/`.apkm`/`.aab` split bundles, on-device recompilation of `classes*.dex`, `resources.arsc`, binary XML, or native `.so` libraries, and any request to bypass authentication, licensing, DRM, payments, or integrity checks.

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
