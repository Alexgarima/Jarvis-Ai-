import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const required = [
  'GEMINI.md',
  'docs/PROJECT_ARCHITECTURE_HI.md',
  'docs/FEATURE_STATUS_HI.md',
  'docs/GEMINI_CHANGE_PROMPT_HI.md',
  'src/modules/AppManager.ts',
  'src/modules/PersonalMemoryManager.ts',
  'src/modules/ReminderManager.ts',
  'src/modules/VoiceManager.ts',
  'src/modules/CommandManager.ts',
  'src/modules/OfflineMusicManager.ts',
  'src/modules/DocumentReaderManager.ts',
  'src/modules/PriceWatchManager.ts',
  'android/app/src/main/java/com/jarvis/assistant/MainActivity.java',
  'android/app/src/main/java/com/jarvis/assistant/JarvisReminderReceiver.java',
  'android/app/src/main/java/com/jarvis/assistant/JarvisBootReceiver.java',
  'android/app/src/main/java/com/jarvis/assistant/JarvisPriceWatchWorker.java',
];

let failed = false;
for (const file of required) {
  const ok = fs.existsSync(path.join(root, file));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${file}`);
  if (!ok) failed = true;
}

const checks = [
  ['dynamic Android app discovery', 'src/modules/AppManager.ts', 'syncDynamicallyDiscoveredAndroidApps'],
  ['explicit memory command parser', 'src/modules/PersonalMemoryManager.ts', 'parseExplicitMemoryCommand'],
  ['native reminder bridge', 'src/modules/ReminderManager.ts', 'scheduleNativeReminderJson'],
  ['local command entry point', 'src/modules/AIManager.ts', 'processCommand'],
  ['Hindi/English voice manager', 'src/modules/VoiceManager.ts', 'getAllProfiles'],
  ['PDF OCR implementation', 'src/modules/DocumentReaderManager.ts', 'tesseract'],
  ['price watch implementation', 'src/modules/PriceWatchManager.ts', 'recordPrice'],
  ['incoming file content bridge', 'src/modules/NativeFileTransferManager.ts', 'readIncomingSharedFileBase64'],
  ['live weather integration', 'src/modules/WeatherManager.ts', 'api.open-meteo.com'],
  ['independent research cross-check', 'server.ts', 'Independent cross-check'],
  ['native reminder receiver', 'android/app/src/main/java/com/jarvis/assistant/JarvisReminderReceiver.java', 'onReceive'],
  ['WorkManager price worker', 'android/app/src/main/java/com/jarvis/assistant/JarvisPriceWatchWorker.java', 'doWork'],
];

for (const [label, file, token] of checks) {
  const full = path.join(root, file);
  const content = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
  const ok = content.toLowerCase().includes(token.toLowerCase());
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
  if (!ok) failed = true;
}

// Check for a real local secret file without ever printing its contents.
for (const secretFile of ['.env.local', 'android/local.properties']) {
  if (fs.existsSync(path.join(root, secretFile))) {
    console.log(`NOTICE local-only file present (not for ZIP/source control): ${secretFile}`);
  }
}

// Android intent regressions: app already open + multi-select picker must remain supported.
const mainActivity = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'), 'utf8');
for (const [label, token] of [
  ['share intents delivered while app is already open', 'handleIncomingFileShare(intent);'],
  ['multi-file document picker', 'Intent.EXTRA_ALLOW_MULTIPLE'],
  ['multiple-file share action', 'Intent.ACTION_SEND_MULTIPLE'],
  ['multi-share ClipData fallback', 'clip.getItemCount()'],
]) {
  const ok = mainActivity.includes(token);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
  if (!ok) failed = true;
}

if (failed) process.exitCode = 1;
else console.log('\nSource audit passed. This is a structural check, not a build or device test.');
