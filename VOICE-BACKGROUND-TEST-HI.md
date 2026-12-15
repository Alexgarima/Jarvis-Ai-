# JARVIS Voice & Background Wake — Build and Test (Hindi)

## Is update mein kya badla

- Live speech auto-complete ka silence wait 950 ms se 1150 ms kiya, taaki aakhri shabd jaldi cut na ho.
- Android WebView ke recognition session khatam hone par final transcript ke liye 320 ms ka grace period diya.
- Jab actual audio analyser available nahi hota, fake/random microphone level dikhana band kiya.
- Android APK ke liye native `SpeechRecognizer` foreground service add ki. Yeh installed Android recognition service use karti hai aur on-device recognizer available ho to usse prefer karti hai.
- `Hey Jarvis`, `Hello Jarvis`, `Jarvis` aur kuch Hindi-transcribed wake variants ko recognize karne ka support add kiya.
- Wake phrase ke baad same sentence mein command ho to notification mein command attach hoti hai. Sirf wake phrase ho to agle 8 second mein boli gayi command capture hoti hai.
- Android background-activity restrictions ke kaaran wake detect hone par notification aayegi; notification tap karne par JARVIS khulega aur command process karega. Service ko chupke se screen ke upar app kholne ki permission assume nahi ki gayi.
- Active conversation ya JARVIS TTS ke dauran native wake microphone pause hota hai; interaction khatam hone ke baad resume hota hai.
- Pitch profile enrollment ab sirf real microphone audio accept karti hai. Fake/synthetic sample hata diya. Live pitch sample na mile to test fail hoga, fake match nahi dega.
- Voice Pitch Comparison ko experimental label kiya hai. Pitch matching asli speaker biometric verification ya secure voice lock nahi hai.

- Background service (`JarvisWakeForegroundService`) internet available hone par Google ke online speech recognizer ko prefer karta hai taaki Hindi, Hinglish aur English clear samjhe, aur offline hone par hi `EXTRA_PREFER_OFFLINE` use karta hai.
- Android 12+ (`ForegroundServiceStartNotAllowedException`) aur microphone permission guards ke saath 35-second `speakingWatchdogRunnable` add kiya gaya hai taaki TTS event miss hone par bhi listener atke nahi.

## Important limitations

1. Native Android wake listener Android ke SpeechRecognizer par based hai, dedicated low-power DSP wake-word chip/model par nahi. Battery use zyada ho sakta hai.
2. Offline speech recognition tabhi reliable hoti hai jab phone mein compatible Hindi/English offline language pack downloaded ho. Internet ON hone par service online recognizer use karti hai.
3. Screen off / deep doze mein har Android phone par continuous listening guaranteed nahi hoti; Vivo Funtouch OS battery optimization, lock-screen policy, aur microphone foreground-service limits ise rok sakte hain.
4. Wake phrase detect hone ke baad agar "Display over other apps" permission off ho to notification aayegi aur user tap se JARVIS khulega (Android 10+ background activity restrictions ka palan karte hue).
5. Is environment mein Android SDK/Gradle dependencies available nahi the; isliye APK build aur Vivo par real-device test abhi pending hain.

## Windows PC par APK kaise banayein

1. ZIP ko Windows PC par ek simple folder mein Extract karein.
2. Internet ke liye PC ko phone ke USB tethering se connect kar sakte hain.
3. Node.js 22 LTS ya newer, JDK 17, aur Android SDK/Android Studio installed hone chahiye.
4. `BUILD-JARVIS-WINDOWS.bat` par double-click karein.
5. Build successful hone par isi project folder mein `JARVIS-debug.apk` milega.
6. APK phone mein copy karke install karein. Agar Android permission pooche to microphone aur notifications allow karein.

## Vivo V2065 par test

1. JARVIS kholein aur login karein.
2. Settings → Wake Word mein Wake-Up ON karein.
3. Android Settings → Apps → JARVIS mein Microphone aur Notifications allow hon.
4. Vivo ke Battery/Background power settings mein JARVIS ko background mein chalne dein. Menu ka naam Funtouch OS version ke hisaab se badal sakta hai.
5. JARVIS ko background mein bhejein aur bolen: `Hey Jarvis, time batao`.
6. Notification aani chahiye. Us notification ko tap karein; JARVIS ko `time batao` command process karni chahiye.
7. Alag test: sirf `Hey Jarvis` bolen, phir 8 second ke andar `WhatsApp kholo` bolen. Notification tap karke command verify karein.
8. Pehle mobile data ON rakhkar test karein. Phir offline language pack available ho to Wi-Fi/mobile data OFF karke dobara test karein.
9. Live conversation test: mic se ek poora sentence bolkar aakhri shabd ke baad normal pause dein. Transcript mein duplicate words ya cut-off note karein.

## Agar kaam na kare

- Persistent notification mein “Speech recognition service is unavailable” aaye to phone ke Google/Speech Services app ko update karein.
- “needs network or a downloaded offline language pack” aaye to internet ON karke test karein ya Android speech settings mein Hindi/English offline pack download karein (agar device par available ho).
- Notification na aaye to Android Settings → Apps → JARVIS → Notifications check karein.
- Screen lock ke baad listener ruk jaye to Vivo battery/background restrictions check karein. Is behavior ko APK install hone ke baad hi confirm kiya ja sakta hai.
- Build error aaye to poora error screenshot bhejein; bina error dekhe Gradle/JDK settings change na karein.
