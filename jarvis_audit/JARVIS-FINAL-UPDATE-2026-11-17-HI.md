# JARVIS – Source Update 17 Nov 2026 (Follow-up)

## Is update mein code changes
1. **Live weather:** Open-Meteo forecast integration (API key ke bina) added. Weather question par Android WebView geolocation permission maangta hai; native code coarse/fine permission request karta hai aur sirf app ke localhost origin ko location grant karta hai. Current conditions aur 2-day summary AI prompt ko di jaati hai. Permission/network fail hone par model ko current values invent na karne ka instruction diya jata hai.
2. **Incoming files:** Android se explicitly share ki gayi image ko image analysis ke liye attach kiya jata hai. Supported documents ko read karke summary prompt input box mein stage kiya jata hai. Multiple files sequentially process hote hain. Native read limit 8 MiB hai.
3. **Duplicate share guard:** Native share batch ID add ki gayi hai taaki mount-time event aur later event se same incoming file baar-baar process na ho.
4. **Deep research:** General web-search route mein first Google Search-grounded answer ke baad second independent grounded cross-check attempt add hua. Dono passes ke safe source URLs deduplicate karke return hote hain. Second pass 14 sec mein fail ho to first grounded result hi return hota hai; cross-check success ka false claim nahi hota.
5. **Outgoing files:** Android system document picker + Android share chooser already integrated; destination app user khud select karta hai.

## Is environment mein verification
- Source verifier: PASS.
- TypeScript/TSX + server.ts syntax transpilation: 72 files, zero syntax diagnostics.
- AndroidManifest XML parse: PASS.
- ZIP integrity: must be checked after packaging.
- Full `tsc --noEmit`: BLOCKED – `vite/client` dependency is missing.
- `npm install`: timed out; dependencies could not be resolved.
- Gradle APK build: BLOCKED – Gradle 8.14.3 download failed because `services.gradle.org` DNS/network is unavailable.
- Vivo V2065 runtime test: NOT PERFORMED.

## Still not a completed/verified release
- Native calling/contact selection and mandatory confirmation need device tests.
- All five voice profiles depend on installed Android TTS voices; exact voice availability and pronunciation are not verified.
- Screen-off wake word uses Android SpeechRecognizer foreground service, not a dedicated always-on hotword model. Vivo battery policy and microphone restrictions may stop/restrict it.
- File transfer is Android share-sheet based, not JARVIS cloud sync or peer-to-peer transfer; large-file streaming is not implemented.
- Cross-device chat backup, deep research quality and weather permission/API must be verified against the real Firebase/Gemini setup and on the target phone.

**Release status:** Updated source ZIP only. It is not an APK and is not certified as fully working until dependencies install, production build succeeds, and the Vivo V2065 tests pass.
