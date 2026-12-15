# JARVIS Complete Repair Report (Hindi / Hinglish)

> Yeh report **JARVIS COMPLETE REPAIR — EXISTING PROJECT ONLY** ke antargat maujooda Android + Web codebase par kiye gaye sabhi verified sudhaar, runtime checks, aur Vivo V2065 (Android 12) ke liye zaroori constraints ko darshati hai. Koi naya app nahi banaya gaya; JARVIS ki identity, dark ChatGPT-style UI, AIOrb, logo, aur sabhi existing modules surakshit rakhe gaye hain.

---

## 1. Pre-Repair Backup & Suraksha

Har badlav se pehle purani files ka safe snapshot **`.backup/pre-repair/`** mein save kiya gaya (aur `.gitignore` + `tsconfig.json` mein `.backup/` exclude kiya gaya taaki repo/build clean rahe):
- `.backup/pre-repair/server.ts`
- `.backup/pre-repair/src/`
- `.backup/pre-repair/android/`
- `.backup/pre-repair/scripts/`
- `.backup/pre-repair/docs/`
- `.backup/pre-repair/GEMINI.md`
- `.backup/pre-repair/VOICE-BACKGROUND-TEST-HI.md`

---

## 2. Kya-Kya Bugs Sahi Kiye Gaye (Workstream-wise)

### A. AI Intelligence Engine (`/server.ts`, `/src/modules/AIManager.ts`, `/src/utils/apiOrigin.ts`)
1. **Valid ThinkingConfig Guard (`buildConfigWithThinking`)**:
   - `gemini-4-hydrogen` ko `ThinkingLevel.MINIMAL` bhejne par 400 error aane ka risk tha; ab `gemini-4-hydrogen` ke liye `MINIMAL` automatically `LOW` par map hota hai jabki `gemini-3.1-flash-lite` par `MINIMAL` barkarar rehta hai.
2. **Honest Error Handling (No Fake Local Answers on Real Failures)**:
   - `/api/jarvis/chat` aur `/api/jarvis/chat/stream` ab AI failure par kabhi bhi `generateLocalJarvisResponse()` ka nakli/canned jawab return nahi karte.
   - Real questions par error aane par `AIManager` typed `{ isError: true, errorType }` (`auth`, `quota`, `timeout`, `not_found`, `server`, `offline`) aur saaf Hindi/Hinglish message return karta hai.
3. **Structured Error Classification & Fast Fail**:
   - `classifyGeminiApiError` (server) aur `classifyApiFailure` (client) 401/403 (`AI_AUTH_ERROR`), missing `GEMINI_API_KEY` (`AI_KEY_NOT_CONFIGURED`), 429 (`AI_QUOTA_EXCEEDED`), 504/408 (`AI_TIMEOUT`), 404 (`REMOTE_ENDPOINT_NOT_FOUND`), 5xx (`AI_SERVER_UNAVAILABLE`), aur offline (`NETWORK_OFFLINE`) ko alag-alag pehchante hain.
   - `AIManager` ab `auth` ya `quota` errors par bekaar retries nahi karta aur `App.tsx` mein `SelfHealingManager` unnecessary repair storms nahi chalata.
4. **Multi-Turn Context & Stream Reliability**:
   - `generateStreamWithFallback()` mein 9.5s stream-open timeout aur safe fallback models (`gemini-4-hydrogen` → `gemini-3.1-flash-lite`) lage hain.

### B. Neural Voice & Audio Synchronization (`/server.ts`, `/src/modules/VoiceManager.ts`, `/src/utils/speechText.ts`, `MainActivity.java`)
1. **Server / Client / Android Timeout Alignment**:
   - Pehle server (7s) aur client (11.5s) timeout mismatch tha jisse neural voice beech mein fail hoti thi.
   - Ab **`/api/jarvis/tts`** ka total server budget **`TOTAL_TTS_BUDGET_MS = 14_500`** (`PER_MODEL_TIMEOUT_MS = 8_500`) hai, Web/PWA client **`18500ms`** wait karta hai, aur Android Java (`MainActivity.fetchNeuralTtsWithStatus`) **`19000ms`** (`connectTimeout = 7000ms`) wait karta hai — isse server apni multi-model attempt cleanly complete kar pata hai.
2. **Retry Discipline & Zero Accidental Robotic Fallback**:
   - Transient `500`/`502` ya online network throw par sirf 1 quick retry (250ms backoff) hota hai; structured `503` par double latency/hit nahi hota.
   - `Jarvis` (`Charon` male) aur `Friday` (`Kore` female) dono Web aur APK par Neural TTS primary engine se chalte hain; device ka default/robotic TTS **sirf** tab chalta hai jab user ne explicitly `allowOfflineDeviceFallback` ON kiya ho.
3. **Barge-In Interrupt Safety**:
   - `activeTtsAbortControllers` track kiye jaate hain taaki user ke bolne ya Stop dabane (`cancelPlaybackOnly()` / `stop()`) par pending TTS network fetch turant abort ho jaaye aur user abort par cooldown penalty (`neuralTtsUnavailableUntil`) na lage.
4. **Hinglish Speech Cleanup (`src/utils/speechText.ts`)**:
   - `nhi` → `nahi`, `plz` → `please`, `thx` → `thanks` jaise safe Hinglish normalizations jode gaye taaki neural pronunciation aur clean ho.

### C. Live Voice Mode (`/src/modules/SpeechManager.ts`, `/src/components/SpeakingChatView.tsx`, `/src/modules/VoiceManager.ts`)
1. **Listen → Understand → Respond → Listen-Again Loop**:
   - `SpeakingChatView.tsx` mein `transientErrorRetryCountRef` add hua hai jo transient mic/network error par 2 automatic retries tak session bachaata hai aur sirf permission denied ya offline par cleanly rukta hai.
2. **Android `ERROR_RECOGNIZER_BUSY` Recovery & Longer Transcribe Budget**:
   - `SpeechManager.ts` mein `nativeBusyRetried` Android `ERROR_RECOGNIZER_BUSY` par 260ms ke baad 1 safe recovery attempt karta hai aur server fallback `transcribeRecordedBlob` timeout 13s rakha gaya hai.
3. **Mic / TTS Conflict & Beep Guard**:
   - `VoiceManager` TTS ke dauran `JarvisAndroid.setJsVoiceSpeaking(true/false)` sync rakhta hai aur late recognition end events par audio stream mute nahi hota.

### D. Background Assistant & Android 12 Compatibility (`MainActivity.java`, `JarvisWakeForegroundService.java`)
1. **Android 12 `ForegroundServiceStartNotAllowedException` Protection**:
   - `MainActivity.startWakeServiceSafely()` API 26+ par `startForegroundService()` ko `SecurityException | IllegalStateException` guard mein chalata hai aur `JarvisWakeForegroundService.startAsForeground()` Android 14+ (`API 34+`) par `FOREGROUND_SERVICE_TYPE_MICROPHONE` ke saath Android 12 (`API 31/32`) compatible path follow karta hai.
   - `MainActivity.onResume()` mein active Live/Wake mode hone par `ACTION_PAUSE` warm-start hota hai taaki Android 12 par background se FGS start restriction na lage.
2. **Network-Aware Hindi/Hinglish Wake Recognition**:
   - `JarvisWakeForegroundService.java` mein `hasMicrophonePermission()` aur `isNetworkConnected()` add hue hain; internet uplabdh hone par `EXTRA_PREFER_OFFLINE` force nahi hota jisse Hindi/Hinglish recognition accuracy behtar rehti hai, aur `EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS = 1300L` diya gaya hai.
3. **35s TTS Echo-Lock Watchdog & Background Context**:
   - Agar kabhi `jarvisSpeaking` completion callback miss ho jaaye to `speakingWatchdogRunnable` 35 second baad mic ko deadlock hone se bacha leta hai.
   - `MainActivity.callBackgroundChatApi()` 8-turn `bgRecentTurns` context, 22s read timeout, aur HTTP error classification (`401/403`, `429`, `504`) support karta hai.
4. **Honest Screen-Off Disclosure**:
   - Android 12 par OS privacy rules ke kaaran screen-off + Vivo deep-sleep ke dauran continuous wake listening guarantee nahi hoti; reliable wake/live mode ke liye foreground notification + battery unrestricted setting zaroori hai.

### E. Internet Monitoring, Settings UI & Security (`/src/App.tsx`, `/src/components/SettingsModal.tsx`, `/server.ts`)
1. **`/api/health` Diagnostics**:
   - `/api/health` ab `{ ok, status, service, aiConfigured, chatModels, ttsTimeoutBudgetMs }` return karta hai jisse client pehle hi samajh jaata hai ki server online hai aur Gemini key server par configured hai ya nahi.
2. **Typed Settings Badge**:
   - `SettingsModal.tsx` mein AI Backend Status pill ab `Online`, `Key Missing`, `Auth Blocked`, `404 / Not Public`, `Quota Full`, `Timeout`, `Offline`, aur `Unreachable` alag-alag dikhata hai.
3. **Zero Client Secrets**:
   - Security scan verify kar chuka hai ki `src/` aur `android/app/src/main/java/` mein koi hardcoded Gemini/Google API key literal nahi hai; sabhi keys sirf server-side `process.env` mein rehti hain.

---

## 3. Badli Gayi Files

| File | Mukhya Badlav |
| :--- | :--- |
| `server.ts` | `classifyGeminiApiError`, `ThinkingLevel.MINIMAL` guard on `gemini-4-hydrogen`, `generateWithRetryAndFallback`, 9.5s stream open timeout, honest error responses, `TOTAL_TTS_BUDGET_MS = 14_500`, `/api/health` diagnostics |
| `src/utils/apiOrigin.ts` | `classifyApiFailure`, `shouldRetryTransientFailure`, `probeServerHealth` (`aiConfigured`, `errorType`) |
| `src/modules/AIManager.ts` | `errorType` on `JarvisAIResponse`, stream/non-stream error extraction, non-fabrication on AI errors |
| `src/modules/VoiceManager.ts` | `18500ms` TTS budget, `activeTtsAbortControllers` barge-in abort, `500/502`/network 1-retry (no 503 double hit), zero cooldown on user abort |
| `src/utils/speechText.ts` | Hinglish phonetic normalizations (`nhi`, `plz`, `thx`) |
| `src/modules/SpeechManager.ts` | `ERROR_RECOGNIZER_BUSY` single retry + `13000ms` server STT timeout |
| `src/components/SpeakingChatView.tsx` | Transient Live Mode recovery (`transientErrorRetryCountRef`, max 2 auto-retries) |
| `src/App.tsx` | `verifyAiServiceHealth` classification & clean error UI handling |
| `src/components/SettingsModal.tsx` | Detailed AI Backend Status diagnostics (`Key Missing`, `Auth Blocked`, `404`, `Quota Full`, `Timeout`, `Offline`) |
| `android/app/src/main/java/com/jarvis/assistant/MainActivity.java` | `startWakeServiceSafely`, `onResume` warm FGS start, `fetchNeuralTtsWithStatus` (`19000ms`), `callBackgroundChatApi` (`bgRecentTurns`, `22000ms`, typed HTTP messages) |
| `android/app/src/main/java/com/jarvis/assistant/JarvisWakeForegroundService.java` | `hasMicrophonePermission`, `isNetworkConnected`, 35s `speakingWatchdogRunnable`, Android 12 FGS guards, non-forced offline STT when online |
| `scripts/test-jarvis-features.ts` | Test 31 (`31/31` test coverage including timeout sync, error types, barge-in abort, `502` retry vs `503` fail-fast) |
| `GEMINI.md`, `docs/FEATURE_STATUS_HI.md`, `VOICE-BACKGROUND-TEST-HI.md` | Architecture & Vivo Android 12 test documentation updated |

---

## 4. Verified Commands & Live Runtime Results

| Check | Command / Action | Result |
| :--- | :--- | :--- |
| Automated Test Suite | `npm test` | **PASS** — `31/31` tests passed (`0` failed) |
| Source Audit | `npm run verify:source` | **PASS** — All required modules, bridges, and docs verified |
| Production Web Build | `npm run build` | **PASS** — Vite bundle (`dist/`) built cleanly |
| Capacitor Android Sync | `npx cap sync android` | **PASS** — Web assets & plugins synced to `android/` |
| Java / Manifest / Secret Scan | Static brace balance, XML structure & `AIza...` secret grep | **PASS** — All 13 `.java` files balanced, `AndroidManifest.xml` valid, `0` hardcoded secrets |
| Live Health Probe | `GET http://localhost:3000/api/health` | **PASS (HTTP 200)** — `aiConfigured: true`, `ttsTimeoutBudgetMs: 14500` |
| Live Neural TTS Probe | `POST http://localhost:3000/api/jarvis/tts` (`voiceType: "jarvis"`) | **PASS (HTTP 200)** — Genuine WAV `audioBase64` (`UklGRkjRAQ...`) returned |
| Live Streaming Chat Probe | `POST http://localhost:3000/api/jarvis/chat/stream` | **PASS** — Real SSE `delta` + `done` stream in natural Hinglish |

---

## 5. Vivo V2065 (Android 12) Par APK Test Karne Ke Steps & Zaroori Permissions

Kyunki is cloud environment mein Android SDK / Gradle / ADB installed nahi hai, **APK compile aur real-device test abhi aapke Windows/Android Studio system par chalana hoga**:
1. Windows par project pull/sync karke **`BUILD-JARVIS-WINDOWS.bat`** ya **`npm run cap:build`** chalayein (Android SDK + JDK ke saath).
2. Vivo V2065 (Android 12) par APK install karne ke baad yeh settings enable karein:
   - **Microphone** & **Notifications**: Allow.
   - **Display over other apps** (Floating Mini-Orb & outside-app controls): Allow.
   - **Battery Optimization**: `Unrestricted` / `Don't optimize` (Settings → Battery → Background power consumption management mein JARVIS ke liye **Allow high background power consumption** ON karein).
   - **Accessibility Service** (YouTube / WhatsApp / screen automation ke liye): Installed apps → JARVIS → ON.
   - **Connected Apps → AI Server URL**: APK ke liye public HTTPS Express backend URL verify karein (`Online` green badge dikhega).

## 6. Imandar Seemayein (Honest Limitations)
- **Gradle APK Build & Real Vivo Device Test Pending**: Is Linux workspace mein Android SDK/Gradle/ADB available nahi tha, isliye `.apk` binary compile aur Vivo V2065 hardware test abhi locally run nahi ho saka (Java syntax, brace balance, Manifest XML, aur `npx cap sync android` verified hain).
- **Android 12 Background / Screen-Off Limits**: Screen completely lock/off hone par ya Vivo aggressive Doze mode mein continuous background wake listening Android OS dwara limit ki ja sakti hai; best experience ke liye foreground/Live Mode + battery unrestricted setup zaroori hai.
- **Neural Voice & Gemini Intelligence Need Internet**: Live Gemini reasoning, Web Search, aur Cloud Neural TTS ke liye active internet + configured server `GEMINI_API_KEY` chahiye; offline state mein user ko saaf status bataya jaata hai.
