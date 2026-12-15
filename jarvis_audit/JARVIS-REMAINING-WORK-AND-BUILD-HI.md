# JARVIS – शेष काम और वास्तविक Build स्थिति

## इस Source Update में
- Android के file picker से एक या कई फाइलें चुनकर दूसरी ऐप में share करना।
- Incoming `ACTION_SEND_MULTIPLE` के लिए `ClipData` fallback।
- JARVIS पहले से खुला होने पर भी Android `onNewIntent` से incoming share handle करना।
- Live weather के लिए Open-Meteo + device location integration।
- Explicitly shared supported documents/images को read/attach करने की integration।
- Web research endpoint में दूसरा Google Search-grounded verification pass।

## अभी प्रमाणित नहीं
- Vite/TypeScript production build।
- Capacitor sync और Android APK build।
- Vivo V2065 पर calls, permissions, TTS, background wake, weather, incoming/outgoing files और Firebase login/backup का end-to-end test।
- Always-on hotword की reliability; Android/Vivo battery और speech-service restrictions इसे प्रभावित कर सकती हैं।
- Cloud/device-to-device large-file transfer।

## इस environment में build क्यों नहीं हुआ
`npm install --ignore-scripts --no-audit --no-fund` registry से package download पर timeout हुआ। `npm install --offline` भी fail हुआ क्योंकि Capacitor packages npm cache में उपलब्ध नहीं हैं। इसलिए APK build या device test का दावा नहीं किया जा रहा।

## Windows PC पर build
1. ZIP extract करें।
2. Project folder में Command Prompt खोलें।
3. `npm install`
4. `npm run build`
5. `npx cap sync android`
6. Android Studio में `android` folder खोलकर Gradle Sync और Build APK करें; या `cd android` फिर `gradlew.bat assembleDebug`।
7. बने APK को पहले अपने Vivo पर install करके file share, weather permission, calling confirmation, voice, wake notification और chat backup test करें।

**सुरक्षा:** `.env` या API keys ZIP में न डालें। Gemini API key को server-side environment variable में रखें; APK/client bundle में expose न करें।
