# JARVIS: PDF OCR aur Automatic Price Watch update

## Is update mein kya badla

### 1) PDF text extraction + scanned PDF OCR
- PDF parsing ke liye PDF.js 4.10.38 ka browser ESM loader add kiya.
- Jis page par selectable text milta hai, uska text seedha extract hota hai.
- Jis page par text layer nahi milti, us page ko canvas par render karke Tesseract.js 5.1.1 se English + Hindi OCR kiya jata hai.
- OCR worker sirf tab load hota hai jab scanned/image page mile; normal text PDF ke liye OCR engine load nahi hota.
- Maximum 12 MB file aur 40 PDF pages; bade documents ke liye warnings.
- OCR ki accuracy scan quality par depend karti hai; names, amounts aur tables ko verify karna zaroori hai.
- OCR engine aur language data CDN se aate hain, isliye scanned PDF OCR ke liye internet connection zaroori hai. Text-based PDF extraction mein bhi PDF.js CDN access chahiye.

### 2) Automatic Price Watch
- Android APK mein active watches native Android storage mein sync hote hain aur WorkManager network available hone par lagbhag har 6 ghante check schedule karta hai; app band hone par bhi kaam kar sakta hai.
- Web/PWA mode mein checks sirf JARVIS khula aur visible hone par hote hain; app foreground mein aane par stale checks resume hote hain.
- Android background worker deployed Cloud Run `/api/jarvis/web-search` endpoint use karta hai; foreground mode bhi isi service ko use karta hai.
- Sirf INR amount wali result line aur supported retailer source link milne par price record hota hai.
- Exact product match/source na mile to price guess nahi hota aur alert nahi bheja jata.
- Foreground target hit par in-app/browser notification aur Android background target hit par native Android notification bheji jaati hai.

## Important limitation — sachchi sthiti
- Android WorkManager app band hone par bhi check chala sakta hai, lekin 6-hour interval approximate hai; Android/ Vivo battery saver, Doze, network aur Cloud Run availability ke karan checks delay ya miss ho sakte hain. Guaranteed exact-time polling ya push service ka daawa nahi hai.
- Har retailer ke liye official public price API available nahi hoti. Search result/grounding source kabhi price na de, outdated ho, ya exact variant na mile; aise case mein JARVIS no-verified-price status rakhega.
- Background worker device par locally saved watches use karta hai; account-to-account cloud sync ya guaranteed server-side 24x7 monitoring is update ka hissa nahi hai. Is ZIP mein fake scraping ya fabricated prices add nahi kiye gaye.

## Verification
- Changed TypeScript files transpile/syntax checked: DocumentReaderManager.ts, PriceWatchManager.ts, AIManager.ts — syntax OK.
- ZIP integrity check: run after packaging.
- Full npm dependency install, Vite production build, APK build aur Vivo V2065 device test is environment mein run nahi ho saka. Isliye APK/device-level completion claim nahi kiya ja raha.


## Native background price monitoring (added in this update)

- Android APK now syncs active price watches from local storage into native Android storage.
- AndroidX WorkManager runs a network-constrained periodic job with a 6-hour interval; it can continue after the JARVIS app/WebView is closed and WorkManager restores scheduled work after reboot.
- The worker calls JARVIS's deployed Cloud Run web-search endpoint, accepts only a price line that matches product tokens and a supported Indian retailer source, and posts a local Android notification when the target is reached.
- Android 13+ asks for notification permission when a price watch is added. If permission is denied, background checks may still run but notifications will not be visible.
- WorkManager timing is approximate, not an exact alarm: Android battery saver, Doze, network availability, OEM background restrictions and Cloud Run availability can delay or prevent a check. It is not a guaranteed real-time price feed.
- The web/PWA build still only checks while open/visible; closed-app monitoring is Android APK-only.
- No Firebase Cloud Messaging setup is required for this local WorkManager notification path.

## Validation boundary

TypeScript syntax was checked. Android Gradle/APK build and Vivo V2065 installation/device tests were not run in this environment because an Android SDK is not configured here. Treat this as an updated source ZIP, not a verified installable APK.
