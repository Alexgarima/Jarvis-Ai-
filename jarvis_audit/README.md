<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/500d0a32-a8bf-4dc3-a130-06dadb824308

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Copy `.env.local.example` to `.env.local` and set your private `GEMINI_API_KEY` there. The server loads `.env.local` at startup; never commit or share this file.
3. Run the app:
   `npm run dev`

## Android voice wake update

See `VOICE-BACKGROUND-TEST-HI.md` for the native Android wake service, offline speech-pack limitations, Vivo testing steps, and Windows APK build instructions. Run `BUILD-JARVIS-WINDOWS.bat` from the extracted project folder to build a debug APK.



### Price monitoring
Android APK uses native WorkManager to check active watches approximately every 6 hours, even when JARVIS is closed. This is not exact-time guaranteed and requires network plus notification permission. The web/PWA version checks while open.

## Gemini / AI coding assistant guide

Before asking Gemini to edit this repository, read `GEMINI.md` and the Hindi guides in `docs/`. They describe the architecture, existing feature status, privacy rules, Android-vs-PWA behavior, and the required verification/reporting process.

Run `npm run verify:source` for a structural source audit. This audit checks important feature files and integration markers; it is not a substitute for `npm run lint`, `npm run build`, an Android APK build, or real-device testing.
