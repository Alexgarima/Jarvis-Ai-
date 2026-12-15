# JARVIS – Fixes & Verification Report (Hindi)

## Is package mein kiye gaye changes

1. **Chat backup API security:** `/api/chats/sync` aur `/api/chats/restore` ab Firebase ID token maangte hain. Server token signature ko Google Secure Token public JWK se verify karta hai aur `aud`, `iss`, `sub`, `iat`, `exp` validate karta hai. UID request body/query se nahi, verified token se liya jata hai.
2. **Notification API privacy:** `/api/notifications/sync` aur `/api/notifications/active` ab verified Firebase authentication ke peeche hain. Notification data process memory mein per-user UID ke hisaab se alag hota hai; ab global shared notification list nahi hai.
3. **Client auth headers:** ChatHistoryManager aur WhatsAppNotificationManager ab Firebase ID token Authorization Bearer header mein bhejte hain.
4. **Photo price fallback honesty:** Offline fallback mein fixed/fabricated model names aur hard-coded retailer prices hata diye gaye. Live price verify na ho to JARVIS ab clearly batata hai aur store search links deta hai.
5. **Reminder time safety:** Latest source mein reminder parser pehle se missing time par `null` return karta hai; arbitrary 5-minute reminder schedule nahi karta. Native AlarmManager, persistent reminder store aur boot/time-change restore receiver bhi source mein maujood hain.
6. **API key setup:** Server `.env.local` ko load karta hai. `.env.local.example` add kiya aur `.env.local` ko `.gitignore` mein exclude kiya.
7. **Release WebView defaults:** Capacitor cleartext traffic, mixed content aur WebView debugging defaults disable kiye gaye.
8. **Windows APK script:** Gradle ke `JARVIS.apk` output name ke saath Windows build script ka expected filename align kiya.
9. **Build scripts:** Windows ke liye `cap:build` aur Unix ke liye `cap:build:unix` alag scripts hain.

## Verification

- Source ZIP: `JARVIS-UPDATED-PRICE-DOC-ALERTS.zip` (13,384,392 bytes; 185 entries; ZIP test passed before editing).
- Is update mein existing source files preserve ki gayi hain; koi feature file delete nahi ki gayi.
- Modified TypeScript files: `server.ts`, `src/modules/ChatHistoryManager.ts`, `src/modules/WhatsAppNotificationManager.ts`, `src/modules/AIManager.ts`.
- Updated configuration/docs: `capacitor.config.ts`, `BUILD-JARVIS-WINDOWS.bat`, `package.json`, `README.md`, `.gitignore`.
- Added: `.env.local.example`, this report.
- TypeScript transpile/syntax checks for modified files: passed.
- Full `npm install` dependency resolution timed out in this environment. Therefore full `tsc`, Vite build, Gradle APK build, and device tests are **not verified**.

## Abhi bhi pending / limitations

- Price Watch currently saves targets and can notify when a price observation is recorded, but there is no confirmed always-on server scheduler/background retailer polling. Do not treat it as guaranteed automatic price-drop monitoring yet.
- Document reader supports text-like files, DOCX and basic PDF text extraction. Scanned PDFs/OCR and complex compressed PDF layouts are not guaranteed.
- Background wake-word, Hindi recognition, Android 12/Vivo battery restrictions, actual Clock alarm handoff, reboot restoration and notification permissions still need real device testing.
- Chat API token verification depends on the Firebase project ID in `firebase-applet-config.json` matching the Firebase project used by the app.
- `firebase-applet-config.json` contains a Firebase web API key, which is a client identifier and not a private Gemini key. Keep the Gemini API key only in `.env.local` or deployment secrets.

## Test status

No APK was built and no Vivo V2065 device test was performed during this update. This package is source-updated and statically checked, not device-certified.


## 2026-11-17 outgoing file sharing update

- Added native Android document picker and share chooser; user selects a file and then chooses the target app.
- Added JARVIS composer button and cancel/failure/success status feedback.
- TypeScript/TSX transpilation for 72 files: passed. AndroidManifest XML and Java brace-balance: passed.
- `npm install` timed out. `./gradlew` could not download Gradle 8.14.3 because `services.gradle.org` DNS/network was unavailable. No APK build or physical-device test is claimed.


## Follow-up changes (17 Nov 2026)
- Added Open-Meteo live weather lookup with Android WebView geolocation permission flow restricted to the app's localhost origin.
- Incoming shared image files are attached for analysis; supported shared documents are read and staged for a summary prompt (native read limit: 8 MiB).
- General web research now attempts a second Google Search-grounded verification pass and combines safe, deduplicated source URLs when available.
- TypeScript/TSX + server.ts syntax transpilation: 72 files, zero syntax diagnostics. AndroidManifest XML parse: passed. Structural source verifier: passed.
- Full TypeScript typecheck still blocked because `vite/client` is not installed. `npm install` timed out. Gradle wrapper attempted to fetch Gradle 8.14.3 but failed because `services.gradle.org` DNS/network access is unavailable. No APK or Vivo device test was produced.
