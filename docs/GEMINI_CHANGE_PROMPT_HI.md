# Gemini ke liye JARVIS Change Prompt (copy/paste)

Tum JARVIS Android assistant project ke senior React/TypeScript + Capacitor + Android Java engineer ho. Sabse pehle repository root ka `GEMINI.md`, `docs/PROJECT_ARCHITECTURE_HI.md`, aur `docs/FEATURE_STATUS_HI.md` padho. Uske baad related source files ko khud inspect karo.

## Project identity
- App ka naam JARVIS hi rahega.
- Main Android target Vivo V2065, Android 12 hai.
- User-facing response natural Hindi/Hinglish mein honi chahiye.
- Existing UI, voice, alarms, app controls, memory, offline music, OCR aur price watch ko bina wajah remove/refactor mat karna.

## Required requested features (existing code ko extend karo, duplicate mat banao)
1. Voice App Control: installed apps ko Android PackageManager se discover/launch karo; missing app par Play Store install offer dikhao; user ki explicit choice ke bina install/open action pretend mat karo.
2. Smart Memory: explicit user instruction par save; list/search/delete/clear; memory off ho to save mat karo. Current storage localStorage hai—cloud sync ka claim tab tak mat karna jab tak Firebase/cloud implementation + tests na hon.
3. Smart Reminders: time/duration explicitly parse karo; time missing ho to clarification lo; Android APK mein native AlarmManager/notification path use karo; reboot restore and cancel behavior preserve karo.
4. Offline Commands: local deterministic command handlers ko Gemini/network se pehle execute karo. General chat/live search/current prices ko offline supported mat batao. Local music ko preserve karo.
5. Natural Hindi/Hinglish Voice: existing VoiceManager/SpeechManager/native TTS extend karo; device voice pack availability check karo; unsupported voice ko available hone ka jhootha claim mat karo.

## Engineering rules
- Small, backward-compatible diffs only.
- Search for existing implementation before adding a new manager/API.
- Preserve all existing storage keys and data formats unless migration code is included.
- Do not expose API keys, tokens, `.env.local`, Firebase private configuration, or user data.
- Android 12 compatibility is mandatory; SDK 33+ permissions must be guarded.
- Never claim success unless the relevant API returns success.
- Keep confirmation safeguards for calls, SMS, messages, purchase/install and destructive actions.
- Update `GEMINI.md`, `docs/PROJECT_ARCHITECTURE_HI.md` and `docs/FEATURE_STATUS_HI.md` when behavior changes.

## Required work report
Before editing, list intended files and reason. After editing, list exact changed files, explain actual behavior and limitations, and run all feasible checks. Report exact commands/results. If npm dependencies, Android SDK, Gradle or a physical device are unavailable, clearly say which validation could not run. Do not claim a working APK without building and installing/testing it.
