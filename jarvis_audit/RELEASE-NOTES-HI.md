# JARVIS — सुधार रिपोर्ट (13 नवम्बर 2026)

यह ZIP मौजूदा JARVIS-CLEANED प्रोजेक्ट पर आधारित है। पुराने प्रोजेक्ट को अलग से सुरक्षित रखा गया है; इस पैकेज में कोई APK शामिल होने का दावा नहीं है।

## इस अपडेट में किए गए वास्तविक बदलाव
1. **Reminder में गलत समय का अनुमान बंद:** यदि यूज़र समय नहीं बताता, तो JARVIS अब अपने-आप 5 मिनट बाद reminder नहीं लगाएगा; वह समय पूछेगा।
2. **समय की वैलिडेशन:** 25:90 जैसे गलत clock-time को अस्वीकार किया जाएगा।
3. **Instagram सुरक्षा:** Follow/Unfollow और DM भेजने से पहले confirmation अनिवार्य किया गया है। JARVIS अब confirmation से पहले काम पूरा होने का दावा नहीं करेगा।
4. **AI निर्देश सुरक्षा:** संदेश भेजने, follow/unfollow, कॉल, खरीदारी, डेटा हटाने और सामग्री साझा करने जैसे बाहरी असर वाले कामों के लिए स्पष्ट confirmation जरूरी बताया गया है।
5. **Restart के बाद Reminder restore:** Android अब scheduled reminders को SharedPreferences में native रूप से सुरक्षित रखता है और फोन restart, time change या time-zone change के बाद भविष्य के alarms को दोबारा schedule करता है।
6. **Cancel sync:** Reminder cancel करने पर उसका native persistent record भी हटता है, ताकि restart के बाद cancelled alarm वापस न आए।

## अभी बाकी बड़े काम
- Screen-off Hey Jarvis के लिए असली native microphone/wake-word सेवा और device testing।
- Dedicated price-drop tracker और alerts।
- Cloud/cross-device personal memory sync।
- पूर्ण PDF/DOCX document parsing।
- APK build और Vivo V2065 Android 12 पर वास्तविक परीक्षण; reboot के बाद alarm restoration भी फोन पर verify करना बाकी है।

## Build के लिए
Windows PC पर Node.js (package की engines/dependencies के अनुकूल), JDK/Android SDK और इंटरनेट चाहिए। प्रोजेक्ट फ़ोल्डर में `BUILD-JARVIS-WINDOWS.bat` चलाएँ। Build सफल होने के बाद ही APK को फोन में install करके परीक्षण करें।

**महत्वपूर्ण:** इस ZIP की संरचना और source edits तैयार किए गए हैं, लेकिन यहाँ npm dependency install, TypeScript build, Gradle APK build या physical-device test नहीं चलाया गया है। इसे production-ready/fully tested APK न मानें।


## 2026-11-14 — Price Watch + Document Reader update

### नए बदलाव
7. **Price Watch / Target Alert:** JARVIS अब किसी product का target price locally save कर सकता है। उदाहरण: `Price alert for iPhone 16 below 50000`, `Mere price alerts dikhao`, `Remove price alert for iPhone 16`।
8. **Price threshold notification:** जब नया price manually record किया जाए और वह target तक पहुँचे/उससे नीचे आए, तो in-app event और अनुमति मिलने पर browser notification trigger होती है। एक ही target पर बार-बार duplicate notification नहीं भेजी जाती।
9. **Smart Document Read (file attach):** Chat attachment picker अब PDF, DOCX, TXT, MD, CSV, JSON, HTML और XML चुन सकता है। निकाला गया text chat में analysis के लिए भरा जाता है।
10. **DOCX extraction:** DOCX के `word/document.xml` से text पढ़ा जाता है। PDF extraction अभी basic text-layer extraction है; scanned/image-only और compressed PDF text के लिए OCR/PDF.js upgrade जरूरी है।

### जरूरी सीमाएँ
- Price Watch अभी automatic live store scraping या बंद app में background price monitoring नहीं करता। JARVIS target save करता है; नया price user को check करके record करना होगा। Background checks के लिए trusted retailer/price API और server-side scheduler अगला काम है।
- PDF tables/layout और scanned PDFs पूरी तरह parse होने की गारंटी नहीं है। DOCX tables/layout भी सरल text में बदलते हैं।
- Notifications Android WebView/device permission पर निर्भर हैं।
- Full TypeScript project check, APK build और Vivo V2065 device test अभी बाकी हैं।

## 17 Nov 2026 – v5 source hardening
- Android file picker supports selecting and sharing multiple files (up to 10).
- Incoming multi-file shares now use ClipData fallback when needed.
- Incoming Android shares continue to be handled when JARVIS is already open.
- Structural source verifier extended for file transfer, weather and research wiring.
- npm dependencies could not be downloaded in the build environment; no APK/device-test claim is made.

## 17 नवंबर 2026 — Reference-based UI refresh
- Home screen ko supplied blue-glass assistant reference ke hisaab se redesign kiya.
- Large face hero ko compact animated blue holographic orb se replace kiya; listening/thinking/speaking states ke liye visual feedback rakha.
- Greeting, quick actions, Discover AI tools cards, glass-style composer aur Home/Chat/Explore bottom navigation add ki.
- Existing chat, voice, photo/document attachment, web grounding, history, gallery and Android share handlers ko preserve kiya.
- Validation: `node scripts/verify-jarvis-source.mjs` passed. Full Vite/Android build and Vivo device visual test are still required.
