import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Minimal localStorage + window polyfill for Node test execution
function setupBrowserGlobals() {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(String(k), String(v));
    },
    removeItem: (k: string) => {
      store.delete(String(k));
    },
    clear: () => {
      store.clear();
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    get length() {
      return store.size;
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });

  const eventListeners = new Map<string, Set<(ev: any) => void>>();

  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class MockCustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }

  if (typeof globalThis.window === 'undefined') {
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: storage,
        addEventListener: (type: string, cb: (ev: any) => void) => {
          if (!eventListeners.has(type)) eventListeners.set(type, new Set());
          eventListeners.get(type)!.add(cb);
        },
        removeEventListener: (type: string, cb: (ev: any) => void) => {
          eventListeners.get(type)?.delete(cb);
        },
        dispatchEvent: (ev: any) => {
          const type = ev?.type;
          if (!type) return false;
          const listeners = eventListeners.get(type);
          if (listeners) {
            for (const fn of Array.from(listeners)) {
              try {
                fn(ev);
              } catch {}
            }
          }
          return true;
        },
        setTimeout: (fn: (...a: any[]) => void, ms?: number, ...args: any[]) => {
          const t = globalThis.setTimeout(fn, ms, ...args);
          if (typeof (t as any)?.unref === 'function') (t as any).unref();
          return t;
        },
        clearTimeout: (id: any) => globalThis.clearTimeout(id),
        setInterval: (fn: (...a: any[]) => void, ms?: number, ...args: any[]) => {
          const t = globalThis.setInterval(fn, ms, ...args);
          if (typeof (t as any)?.unref === 'function') (t as any).unref();
          return t;
        },
        clearInterval: (id: any) => globalThis.clearInterval(id),
        location: { origin: 'http://localhost:3000', protocol: 'http:' },
      },
      configurable: true,
      writable: true,
    });
  } else {
    (globalThis.window as any).localStorage = storage;
  }

  if (typeof globalThis.document === 'undefined') {
    Object.defineProperty(globalThis, 'document', {
      value: {
        visibilityState: 'visible',
        addEventListener: () => {},
        removeEventListener: () => {},
        querySelectorAll: () => [],
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof (globalThis as any).Audio === 'undefined') {
    (globalThis as any).Audio = class MockAudio {
      dataset: Record<string, string> = {};
      volume = 1;
      paused = true;
      src = '';
      addEventListener() {}
      removeEventListener() {}
      play() {
        return Promise.resolve();
      }
      pause() {}
    };
  }

  if (typeof (globalThis as any).navigator === 'undefined') {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true, userAgent: 'node-test' },
      configurable: true,
      writable: true,
    });
  }

  return storage;
}

setupBrowserGlobals();

const { renderMarkdownContent } = await import('../src/utils/markdownRenderer');
const { personalMemoryManager } = await import('../src/modules/PersonalMemoryManager');
const { chatHistoryManager } = await import('../src/modules/ChatHistoryManager');
const { authManager } = await import('../src/modules/AuthManager');
const { aiManager } = await import('../src/modules/AIManager');
const {
  resolveFullSpokenText,
  splitIntoSpeechChunks,
  prepareNaturalSpeechText,
} = await import('../src/utils/speechText');
const { applyVoiceStyleModifiers, voiceManager, DEFAULT_VOICES } = await import('../src/modules/VoiceManager');
const JSZipModule = await import('jszip');
const JSZip = JSZipModule.default;
const { isAxmlBinaryBuffer, parseAxmlBinary } = await import('../src/utils/axmlParser');
const {
  apkEngineManager,
  validateSecurityGuardrail,
  buildUnifiedDiffPreview,
  classifyApkEntryPath,
} = await import('../src/modules/ApkEngineManager');

test('MarkdownRenderer renders responsive tables and blocks unsafe image URLs', () => {
  const md = [
    '| Model | Price |',
    '| :--- | :--- |',
    '| Vivo V2065 | ₹19,999 |',
    '',
    '![Safe Pic](https://example.com/photo.jpg)',
    '![Unsafe Pic](javascript:alert(1))',
  ].join('\n');

  const elements = renderMarkdownContent(md, true);
  const html = renderToStaticMarkup(React.createElement('div', null, elements));

  assert.ok(html.includes('<table'), 'Expected markdown table element');
  assert.ok(html.includes('<th'), 'Expected table header cells');
  assert.ok(html.includes('Vivo V2065'), 'Expected table cell value');
  assert.ok(html.includes('https://example.com/photo.jpg'), 'Expected safe HTTPS image');
  assert.ok(!html.includes('src="javascript:'), 'Must NOT render javascript: image tag');
});

test('PersonalMemoryManager exportMemories and importMemories enforce privacy & deduplication', () => {
  personalMemoryManager.clearAllMemories();
  personalMemoryManager.setMemoryEnabled(true);

  const saved = personalMemoryManager.saveMemory('Mera favorite colour emerald green hai', 'preference');
  assert.ok(saved.created, 'Should save normal preference memory');

  const exported = personalMemoryManager.exportMemories();
  assert.equal(exported.length, 1);

  const importRes = personalMemoryManager.importMemories([
    // Duplicate should be skipped
    { content: 'Mera favorite colour emerald green hai', category: 'preference' },
    // Sensitive OTP/password/Aadhaar must be blocked
    { content: 'Mera ATM PIN 4829 aur OTP 9912 hai', category: 'note' },
    { content: 'My password is Secret123', category: 'note' },
    // Valid new memory should import
    { content: 'Main Jaipur mein rehta hoon', category: 'personal' },
  ]);

  assert.equal(importRes.imported, 1, 'Only 1 safe non-duplicate memory should import');
  assert.equal(importRes.skipped, 3, 'Duplicate and sensitive memories must be skipped');

  const all = personalMemoryManager.getAllMemories();
  assert.equal(all.length, 2);
  assert.ok(all.some((m) => m.content.includes('Jaipur')));
});

test('ChatHistoryManager supports rename and truncateSessionAfterMessage for Edit & Resend', () => {
  // Ensure authenticated guest/test user scope so ChatHistoryManager persists messages
  (authManager as any).currentUser = {
    uid: 'test-user-1',
    displayName: 'Mohit Test',
    email: 'test@example.com',
  };
  (chatHistoryManager as any).activeUserId = 'test-user-1';
  chatHistoryManager.clearHistory();

  const sid = chatHistoryManager.startNewSession();
  const u1 = chatHistoryManager.addMessage({ sessionId: sid, sender: 'user', text: 'Pehla sawaal' });
  chatHistoryManager.addMessage({ sessionId: sid, sender: 'jarvis', text: 'Pehla jawab' });
  chatHistoryManager.addMessage({ sessionId: sid, sender: 'user', text: 'Doosra sawaal' });
  chatHistoryManager.addMessage({ sessionId: sid, sender: 'jarvis', text: 'Doosra jawab' });

  chatHistoryManager.setSessionTitle(sid, 'Jaipur Trip Plan');
  assert.equal(chatHistoryManager.getSessionTitle(sid), 'Jaipur Trip Plan');

  const edited = chatHistoryManager.truncateSessionAfterMessage(sid, u1.id, 'Edited Pehla sawaal');
  assert.ok(edited, 'Edited message should exist');
  assert.equal(edited?.text, 'Edited Pehla sawaal');

  const remaining = chatHistoryManager.getActiveSessionMessages();
  assert.equal(remaining.length, 1, 'Messages after edited prompt should be truncated');
  assert.equal(remaining[0].text, 'Edited Pehla sawaal');
});

test('AIManager respects AbortSignal immediately and handles offline weather honestly', async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      aiManager.processCommand('Quantum physics kya hai detail mein samjhao?', [], 'Mohit', null, {
        autoResearch: false,
        groundingMode: false,
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );

  // Offline weather honesty guard check
  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    const offlineRes = await aiManager.processCommand('Aaj Jaipur ka mausam kaisa hai?', [], 'Mohit');
    assert.equal(offlineRes.isError, true, 'Offline weather check should flag isError for Retry UI');
    assert.match(offlineRes.displayText, /internet|offline|connect/i);
  } finally {
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('probeServerHealth detects 404/auth-gate and AIManager uses direct Open-Meteo weather fallback when remote backend returns 404', async () => {
  const { probeServerHealth } = await import('../src/utils/apiOrigin');
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/health') || url.includes('/api/jarvis/')) {
      return new Response('<html>404 Not Found</html>', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.includes('geocoding-api.open-meteo.com')) {
      return new Response(
        JSON.stringify({
          results: [{ name: 'Jaipur', admin1: 'Rajasthan', latitude: 26.9124, longitude: 75.7873 }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('api.open-meteo.com')) {
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: 24.4,
            apparent_temperature: 23.8,
            relative_humidity_2m: 41,
            weather_code: 0,
            wind_speed_10m: 8,
          },
          daily: {
            temperature_2m_max: [29.1],
            temperature_2m_min: [14.2],
            precipitation_probability_max: [5],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const probe = await probeServerHealth('https://example.invalid');
    assert.equal(probe.ok, false);
    assert.equal(probe.notFoundOrAuthBlocked, true);

    const weatherRes = await aiManager.processCommand('Jaipur ka mausam kaisa hai?', [], 'Mohit');
    assert.equal(weatherRes.isError, undefined, 'Direct Open-Meteo fallback should answer live weather without error');
    assert.match(weatherRes.displayText, /24°C|Jaipur/);
  } finally {
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('SpeechText resolves full spoken text and chunks <= 220 chars without truncation', () => {
  const longDisplay =
    'Namaste Mohit! ' +
    'Yeh ek lamba test jawab hai jisme pehla point, doosra point aur teesra point poori tarah se aana chahiye. '.repeat(
      6
    );
  const full = resolveFullSpokenText('', longDisplay);
  assert.ok(full.length > 400, 'Full spoken text should preserve full content');

  const chunks = splitIntoSpeechChunks(full);
  assert.ok(chunks.length >= 2, 'Long text should be split into multiple sequential chunks');
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 220, `Chunk exceeded 220 chars: ${chunk.length}`);
  }
});

const { documentReaderManager } = await import('../src/modules/DocumentReaderManager');
const { reminderManager } = await import('../src/modules/ReminderManager');
const { intentClassifier } = await import('../src/modules/IntentClassifier');

test('VoiceManager supports Male/Female defaults, Calm/Normal/Energetic style modifiers, and engine status', () => {
  assert.ok(DEFAULT_VOICES.some((v) => v.type === 'jarvis'), 'Default Male voice must exist');
  assert.ok(DEFAULT_VOICES.some((v) => v.type === 'friday'), 'Default Female voice must exist');

  const calm = applyVoiceStyleModifiers(1.0, 1.0, 'calm');
  const normal = applyVoiceStyleModifiers(1.0, 1.0, 'normal');
  const energetic = applyVoiceStyleModifiers(1.0, 1.0, 'energetic');

  assert.ok(calm.rate < normal.rate && calm.pitch < normal.pitch, 'Calm style should soften rate & pitch');
  assert.ok(
    energetic.rate > normal.rate && energetic.pitch > normal.pitch,
    'Energetic style should boost rate & pitch'
  );

  voiceManager.setVoiceStyle('energetic');
  const status = voiceManager.getEngineStatus();
  assert.equal(status.voiceStyle, 'energetic');
  assert.equal(status.isSpeaking, false);
  voiceManager.setVoiceStyle('normal');
  assert.equal(voiceManager.getVoiceStyle(), 'normal');
});

test('DocumentReaderManager reads offline text/JSON and enforces honest offline guard for PDF/Image OCR', async () => {
  const sampleJson = new File(['{"app":"JARVIS","ok":true}'], 'config.json', { type: 'application/json' });
  const jsonRes = await documentReaderManager.readFile(sampleJson);
  assert.ok(jsonRes.text.includes('"JARVIS"'));

  const badExt = new File(['abc'], 'archive.zip', { type: 'application/zip' });
  await assert.rejects(() => documentReaderManager.readFile(badExt), /JPG, PNG and WEBP/);

  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    const imgFile = new File([new Uint8Array([1, 2, 3])], 'bill.jpg', { type: 'image/jpeg' });
    await assert.rejects(() => documentReaderManager.readFile(imgFile), /internet connection chahiye/i);

    const pdfFile = new File([new Uint8Array([1, 2, 3])], 'notes.pdf', { type: 'application/pdf' });
    await assert.rejects(() => documentReaderManager.readFile(pdfFile), /internet connection chahiye/i);
  } finally {
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('AIManager greeting matcher handles Devanagari friendly greetings, does not hijack topic questions, and runGoogleResearch aborts offline', async () => {
  const greeting = aiManager.matchCasualGreetingOrConversation('Kaise ho Jarvis');
  assert.ok(greeting && greeting.structuredAction?.element === 'casual_chat');

  const hindiGreeting = aiManager.matchCasualGreetingOrConversation('जार्विस, कैसे हो?');
  assert.ok(hindiGreeting && hindiGreeting.structuredAction?.element === 'casual_chat');
  assert.ok(!/orders|ऑर्डर|hukum/i.test(`${hindiGreeting.spokenResponse} ${hindiGreeting.displayText}`), 'Hindi greeting must stay warm and avoid robotic order prompts');

  const processedHindi = await aiManager.processCommand('जार्विस, कैसे हो?', [], 'Mohit');
  assert.equal(processedHindi.structuredAction?.element, 'casual_chat');
  assert.ok(!/orders|ऑर्डर|hukum/i.test(`${processedHindi.spokenResponse} ${processedHindi.displayText}`), 'Processed Hindi greeting must reply warmly without orders prompt');

  assert.equal(aiManager.matchCasualGreetingOrConversation('Aaj Jaipur ka mausam kaisa hai?'), null);
  assert.equal(aiManager.matchCasualGreetingOrConversation('Yahan ka traffic kaisa hai?'), null);

  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    const t0 = Date.now();
    const res = await aiManager.runGoogleResearch('What is the speed of light?', 'Mohit');
    assert.equal(res, null);
    assert.ok(Date.now() - t0 < 500, 'Offline runGoogleResearch should return immediately');
  } finally {
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('IntentClassifier and ReminderManager separate intents accurately and prevent duplicate/missing-time reminders', async () => {
  assert.equal(intentClassifier.classifyIntent('9887294423 par call lagao').type, 'phone_control');
  assert.equal(intentClassifier.classifyIntent('Sikar jaate waqt kya-kya lekar jaun?').type, 'packing_list');
  assert.equal(intentClassifier.classifyIntent('Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?').type, 'travel_planning');
  assert.equal(intentClassifier.classifyIntent('Aaj Jaipur ka mausam kaisa hai?').type, 'weather');
  assert.equal(intentClassifier.classifyIntent('500 rupaye ke andar best shoes dikhao').type, 'shopping');

  // Missing-time reminder refuses to guess
  const missingTime = await aiManager.processCommand('Mujhe dawai lene ka reminder lagao', [], 'Mohit');
  assert.equal(missingTime.structuredAction?.element, 'reminder_time_required');

  // Explicit duration schedules + duplicate guard
  const parsed = reminderManager.parseNaturalReminder('10 minute baad paani peene ka reminder lagao');
  assert.ok(parsed && parsed.triggerAt > Date.now(), 'Should parse 10 minute reminder');
  const first = await reminderManager.scheduleReminder(parsed!.title, parsed!.triggerAt);
  const second = await reminderManager.scheduleReminder(parsed!.title, parsed!.triggerAt + 1000);
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true, 'Duplicate reminder within 2 minutes must be prevented');
  // Clean up foreground timer so Node exits cleanly
  reminderManager.deleteReminder(first.reminder.id);
});

const { priceWatchManager } = await import('../src/modules/PriceWatchManager');
const { whatsAppNotificationManager } = await import('../src/modules/WhatsAppNotificationManager');
const { automationManager } = await import('../src/modules/AutomationManager');

test('PriceWatchManager manages target alerts, price updates, offline checkNow guard, and removal', async () => {
  for (const w of priceWatchManager.getAll()) {
    priceWatchManager.remove(w.id);
  }

  const added = priceWatchManager.add('Vivo T3 Pro', 22000, 24999);
  assert.ok(added, 'Price watch should be created');
  assert.equal(added?.status, 'watching');

  const above = priceWatchManager.recordPrice(added!.id, 23500, 'Flipkart');
  assert.equal(above.updated, true);
  assert.equal(above.reached, false);
  assert.equal(above.item?.status, 'watching');

  const hit = priceWatchManager.recordPrice(added!.id, 21499, 'Amazon India');
  assert.equal(hit.updated, true);
  assert.equal(hit.reached, true);
  assert.equal(hit.item?.status, 'target-reached');

  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    const offlineCheck = await priceWatchManager.checkNow(added!.id);
    assert.equal(offlineCheck.offline, true);
    assert.equal(offlineCheck.checkedCount, 0);
  } finally {
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }

  assert.equal(priceWatchManager.remove(added!.id), true);
  assert.equal(priceWatchManager.getAll().length, 0);
});

test('WhatsAppNotificationManager filters unread notifications, formats summary, marks read, and clears', () => {
  whatsAppNotificationManager.clearAllNotifications();
  whatsAppNotificationManager.addNotification('Rahul', 'Kal 10 baje milte hain', '', 'WhatsApp');
  whatsAppNotificationManager.addNotification('Paytm', '₹500 received from Mohit', '', 'Paytm');

  const waUnread = whatsAppNotificationManager.getUnreadNotifications('WhatsApp');
  assert.equal(waUnread.length, 1);
  assert.equal(waUnread[0].senderName, 'Rahul');

  const summary = whatsAppNotificationManager.buildNotificationReadResponse('Mohit', 'all');
  assert.ok(summary.spokenResponse.includes('Rahul'));
  assert.ok(summary.spokenResponse.includes('Paytm'));
  assert.ok(summary.displayText.includes('WhatsApp'));

  whatsAppNotificationManager.markAsRead(waUnread[0].id);
  assert.equal(whatsAppNotificationManager.getUnreadNotifications('WhatsApp').length, 0);

  whatsAppNotificationManager.clearAllNotifications();
  assert.equal(whatsAppNotificationManager.getAllNotifications().length, 0);
});

test('AutomationManager creates routines, toggles status, matches custom voice triggers, and cleans up', () => {
  const custom = automationManager.addRoutine({
    title: 'Desk Focus',
    description: 'Keep screen awake',
    icon: '⚡',
    triggerType: 'voice',
    triggerValue: 'desk focus on',
    steps: [{ id: 's1', label: 'Wake lock', actionType: 'wake_lock', payload: { active: true } }],
    enabled: true,
  });

  assert.ok(automationManager.getRoutineById(custom.id));
  automationManager.toggleRoutine(custom.id);
  assert.equal(automationManager.getRoutineById(custom.id)?.enabled, false);

  const cmd = automationManager.addCustomCommand('focus lagao', 'run_routine', custom.id);
  const matched = automationManager.matchCustomCommand('Jarvis focus lagao please');
  assert.equal(matched?.id, cmd.id);

  automationManager.deleteCustomCommand(cmd.id);
  automationManager.deleteRoutine(custom.id);
  assert.equal(automationManager.getRoutineById(custom.id), undefined);
});

const { commandManager } = await import('../src/modules/CommandManager');
const { actionExecutor } = await import('../src/modules/ActionExecutor');
const { appManager } = await import('../src/modules/AppManager');
const { liveVoiceSessionManager } = await import('../src/modules/LiveVoiceSessionManager');
const { incomingCallAssistantManager } = await import('../src/modules/IncomingCallAssistantManager');
const { backgroundWakeManager } = await import('../src/modules/BackgroundWakeManager');
const { deviceControlManager } = await import('../src/modules/DeviceControlManager');
const { audioFocusManager } = await import('../src/modules/AudioFocusManager');
const { selfHealingManager } = await import('../src/modules/SelfHealingManager');
const { dynamicFeatureManager } = await import('../src/modules/DynamicFeatureManager');
const { productivityVaultManager } = await import('../src/modules/ProductivityVaultManager');
const { permissionManager } = await import('../src/modules/PermissionManager');
const { accessibilityManager } = await import('../src/modules/AccessibilityManager');
const { gmailAssistantManager } = await import('../src/modules/GmailAssistantManager');
const { smsAssistantManager } = await import('../src/modules/SmsAssistantManager');
const { webSearchLinkManager } = await import('../src/modules/WebSearchLinkManager');

test('CommandManager & ActionExecutor handle YouTube, WhatsApp confirmation gate, Alarm/Timer, and non-hijack', async () => {
  const ytSeek = commandManager.parseNaturalCommand('Aage 30 second badhao');
  assert.equal(ytSeek.action, 'youtube_control');
  assert.equal(ytSeek.youtubeControl?.subAction, 'seek_forward');
  assert.equal(ytSeek.youtubeControl?.seekSeconds, 30);

  const ytBack = commandManager.parseNaturalCommand('Pichhe 10 second karo');
  assert.equal(ytBack.action, 'youtube_control');
  assert.equal(ytBack.youtubeControl?.subAction, 'seek_backward');
  assert.equal(ytBack.youtubeControl?.seekSeconds, 10);

  const ytLatest = commandManager.parseNaturalCommand('CarryMinati ki latest video chalao');
  assert.equal(ytLatest.action, 'youtube_control');
  assert.equal(ytLatest.youtubeControl?.subAction, 'play_latest_video');

  // Info question must NOT hijack player controls
  const infoQ = commandManager.parseNaturalCommand('YouTube kaise chalate hain?');
  assert.notEqual(infoQ.action, 'youtube_control');

  // Unconfirmed WhatsApp send MUST be blocked by ActionExecutor
  const blockedWa = await actionExecutor.executeAction({
    app: 'WhatsApp',
    screen: 'Chat',
    element: 'send_btn',
    text: 'Hello',
    action: 'whatsapp_control',
    whatsappControl: {
      subAction: 'send_confirmed_message',
      contact: 'Rahul',
      messageText: 'Hello',
      confirmedByUser: false,
    },
  });
  assert.equal(blockedWa.success, false);
  assert.equal(blockedWa.verificationStatus, 'requires_user_action');

  // Timer validation & Web fallback honesty
  const timerErr = await actionExecutor.executeAction({
    app: 'Clock',
    screen: 'Timer',
    element: 'timer',
    text: '',
    action: 'set_timer',
    timerSeconds: -5,
  });
  assert.equal(timerErr.success, false);
});

test('AppManager resolves known apps, inspects capabilities, and discovers Android packages', () => {
  const yt = appManager.findAppByName('YouTube');
  assert.equal(yt?.packageName, 'com.google.android.youtube');

  const waCap = appManager.inspectAppCapabilities('WhatsApp');
  assert.equal(waCap.packageName, 'com.whatsapp');
  assert.equal(waCap.supportsSendText, true);

  // Simulate Android bridge discovery temporarily
  const prevBridge = (window as any).JarvisAndroid;
  (window as any).JarvisAndroid = {
    discoverInstalledAppsJson: () =>
      JSON.stringify([{ appName: 'CustomTestApp', packageName: 'com.example.customtest' }]),
    isAccessibilityServiceEnabled: () => false,
  };
  try {
    appManager.syncDynamicallyDiscoveredAndroidApps();
    const found = appManager.findAppByName('CustomTestApp');
    assert.equal(found?.packageName, 'com.example.customtest');
  } finally {
    (window as any).JarvisAndroid = prevBridge;
  }
});

test('LiveVoiceSessionManager manages session lifecycle, controls, duplicate guard, and confirmations', () => {
  liveVoiceSessionManager.resetDuplicateGuard();
  liveVoiceSessionManager.startLiveMode('Jarvis');
  assert.equal(liveVoiceSessionManager.getSnapshot().active, true);
  assert.equal(liveVoiceSessionManager.getSnapshot().phase, 'listening');

  liveVoiceSessionManager.pauseLiveMode();
  assert.equal(liveVoiceSessionManager.getSnapshot().paused, true);
  assert.equal(liveVoiceSessionManager.getSnapshot().phase, 'paused');

  liveVoiceSessionManager.resumeLiveMode();
  assert.equal(liveVoiceSessionManager.getSnapshot().paused, false);

  assert.equal(liveVoiceSessionManager.shouldProcessUtterance('Hello Jarvis'), true);
  assert.equal(liveVoiceSessionManager.shouldProcessUtterance('Hello Jarvis!'), false);

  assert.equal(liveVoiceSessionManager.detectLiveModeControl('Jarvis Live Mode band karo'), 'stop');
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('Jarvis pause'), 'pause');
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('Jarvis resume'), 'resume');
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('Wapas JARVIS par aao'), 'return_to_jarvis');

  assert.equal(liveVoiceSessionManager.matchPendingConfirmationReply('Haan bhej do'), 'confirm');
  assert.equal(liveVoiceSessionManager.matchPendingConfirmationReply('Nahi mat bhejo'), 'cancel');

  liveVoiceSessionManager.setPendingConfirmation({
    id: 'c1',
    kind: 'whatsapp_send',
    contact: 'Rahul',
    messageText: 'Aa raha hoon',
    description: 'Send WhatsApp',
    spokenPrompt: 'Kya bhej doon?',
    action: { app: 'WhatsApp', screen: 'Chat', element: 'send', text: 'Aa raha hoon', action: 'whatsapp_control' },
    createdAt: Date.now(),
  });
  assert.equal(liveVoiceSessionManager.getPendingConfirmation()?.contact, 'Rahul');

  liveVoiceSessionManager.stopLiveMode();
  assert.equal(liveVoiceSessionManager.getSnapshot().active, false);
  assert.equal(liveVoiceSessionManager.getPendingConfirmation(), null);
});

test('IncomingCallAssistantManager handles ringing preview, explicit permission-gated answer/decline, and quick scripts', async () => {
  incomingCallAssistantManager.simulatePreviewCall('Papa', '+919829000111');
  assert.equal(incomingCallAssistantManager.isRinging(), true);
  assert.equal(incomingCallAssistantManager.getSnapshot().callerName, 'Papa');

  const scripts = incomingCallAssistantManager.getQuickCallScripts('Papa', 'Mohit');
  assert.ok(scripts.length >= 3 && scripts[0].text.includes('Papa'));

  const ans = await incomingCallAssistantManager.answerCallWithPermission({ enableSpeakerphone: true });
  assert.equal(ans.success, true);
  assert.equal(ans.isSimulated, true);
  assert.equal(incomingCallAssistantManager.getSnapshot().state, 'OFFHOOK');

  const end = await incomingCallAssistantManager.declineOrEndCallWithPermission('Meeting me hoon');
  assert.equal(end.success, true);
  assert.equal(incomingCallAssistantManager.getSnapshot().state, 'IDLE');
});

test('BackgroundWakeManager matches Hindi/Hinglish/English wake words with boundaries and persists toggle', async () => {
  const detect = (text: string) => (backgroundWakeManager as any).detectWakePhraseAndCommand(text);

  const d1 = detect('Hey Jarvis YouTube kholo');
  assert.equal(d1.matched, true);
  assert.equal(d1.inlineCommand, 'YouTube kholo');

  const d2 = detect('Oye Jarvis time kya hua');
  assert.equal(d2.matched, true);
  assert.equal(d2.inlineCommand, 'time kya hua');

  const d3 = detect('जार्विस मौसम बताओ');
  assert.equal(d3.matched, true);

  backgroundWakeManager.setFloatingOrbEnabled(false);
  await backgroundWakeManager.setEnabled(false, () => {});
  assert.equal(backgroundWakeManager.getSavedEnabledState(), false);
});

test('DeviceControlManager & AudioFocusManager manage settings intents and reference-counted audio focus', () => {
  const wifi = deviceControlManager.openAndroidSetting('wifi');
  assert.ok(wifi.intent.includes('WIFI_SETTINGS'));
  const dnd = deviceControlManager.openAndroidSetting('dnd');
  assert.ok(dnd.intent.includes('ZEN_MODE_SETTINGS'));

  assert.equal(audioFocusManager.acquireFocus('listening'), true);
  assert.equal(audioFocusManager.getState().hasFocus, true);
  assert.ok(audioFocusManager.getState().activeSources.includes('listening'));

  audioFocusManager.forceReleaseAll(false);
  assert.equal(audioFocusManager.getState().hasFocus, false);
  assert.equal(audioFocusManager.getState().activeSources.length, 0);
});

test('SelfHealingManager quarantines corrupted storage and DynamicFeatureManager builds/triggers widgets', () => {
  localStorage.setItem('jarvis_corrupt_test', '{broken-json');
  const fixes = selfHealingManager.repairCorruptedLocalStorage();
  assert.ok(fixes.some((f) => f.includes('jarvis_corrupt_test')));
  assert.equal(localStorage.getItem('jarvis_corrupt_test'), null);

  assert.equal(dynamicFeatureManager.isSelfCodingRequest('Apne andar ek calculator dal lo'), true);
  assert.equal(dynamicFeatureManager.isSelfCodingBuilderOpenRequest('feature builder kholo'), true);
  assert.equal(dynamicFeatureManager.isSelfCodingRequest('Aaj Jaipur ka mausam kaisa hai'), false);

  const installed = dynamicFeatureManager.installFeature({
    name: 'QA Tally Counter',
    description: 'Simple test counter',
    userRequest: 'tally counter dal lo',
    triggers: ['tally counter', 'qa counter'],
    executionKind: 'interactive_widget',
    generatedTsCode: '// ok',
    builtBy: 'offline-template',
  });
  assert.equal(dynamicFeatureManager.matchFeatureTrigger('Jarvis qa counter kholo')?.id, installed.id);
  dynamicFeatureManager.recordRun(installed.id);
  assert.equal(dynamicFeatureManager.getById(installed.id)?.runCount, 1);
  assert.equal(dynamicFeatureManager.toggleFeature(installed.id), false);
  dynamicFeatureManager.deleteFeature(installed.id);
  assert.equal(dynamicFeatureManager.getById(installed.id), undefined);
});

test('ProductivityVaultManager, PermissionManager, AccessibilityManager, Gmail/SMS & WebSearchLink work cleanly', async () => {
  // Vault CRUD
  const note = productivityVaultManager.addNote({
    title: 'QA Note',
    content: 'Verify all modules',
    category: 'project',
    tags: ['qa'],
    pinned: false,
  });
  assert.ok(productivityVaultManager.getNotes().some((n) => n.id === note.id));
  productivityVaultManager.deleteNote(note.id);

  const exp = productivityVaultManager.addExpense(199, 'tech', 'Cable');
  assert.ok(productivityVaultManager.getExpenses().some((e) => e.id === exp.id));
  productivityVaultManager.deleteExpense(exp.id);

  // Permission defaults keep sensitive OS actions explicit
  const allPerms = permissionManager.getAll();
  assert.ok(allPerms.some((p) => p.key === 'call_phone'));
  assert.ok(allPerms.some((p) => p.key === 'call_assistant'));

  // Accessibility steps generation
  const steps = accessibilityManager.generateStepSequence({
    app: 'Instagram',
    screen: 'Explore',
    element: 'search',
    text: 'talha',
    action: 'search',
  });
  assert.ok(steps.length >= 3);

  // Gmail phishing analyzer
  const phishingReport = gmailAssistantManager.analyzeEmailSafety({
    senderName: 'SBI Bank Security',
    senderEmail: 'alerts@gmail.com',
    subject: 'KYC expired verify immediately',
    bodyOrSnippet: 'Share your OTP at http://bit.ly/fake-kyc within 24 hours',
  });
  assert.equal(phishingReport.status, 'suspicious');
  assert.ok(phishingReport.indicators.length >= 2);

  // SMS guard in Node/Web without native bridge
  const smsRes = await smsAssistantManager.getRecentSmsMessages(5);
  assert.equal(smsRes.supportedAndPermitted, false);

  // WebSearchLink trusted URL builder
  const links = webSearchLinkManager.buildVerifiedSourceLinksForQuery('Vivo T3 Pro 5G', [], 'shopping');
  assert.ok(links.some((l) => l.url.startsWith('https://')));
  assert.equal(webSearchLinkManager.isExplicitOpenInAppCommand('Isko Amazon app mein kholo'), true);
});

test('Natural conversation, jokes, and friendly persona remove robotic Ok Boss wrappers', async () => {
  const hello = await aiManager.processCommand('Hello JARVIS.', [], 'Mohit');
  assert.equal(hello.structuredAction?.action, 'none');
  assert.ok(!/ऑर्डर बताओ/i.test(hello.spokenResponse));

  const devanagari = await aiManager.processCommand('जार्विस, कैसे हो?', [], 'Mohit');
  assert.equal(devanagari.structuredAction?.action, 'none');
  assert.ok(!/ऑर्डर बताओ/i.test(devanagari.spokenResponse));

  assert.equal(commandManager.parseNaturalCommand('Tell me a joke.').action, 'none');
  const engJoke = await aiManager.processCommand('Tell me a joke.', [], 'Mohit');
  assert.equal(engJoke.structuredAction?.action, 'none');
  assert.ok(engJoke.spokenResponse.length > 20);

  const hiJoke = await aiManager.processCommand('Ek aur joke sunao', [], 'Mohit');
  assert.equal(hiJoke.structuredAction?.action, 'none');
  assert.ok(hiJoke.spokenResponse.length > 20);
});

test('YouTube music extraction preserves exact singer/mood/devotional queries, follow-ups, and blocks ambiguous questions', async () => {
  liveVoiceSessionManager.resetDuplicateGuard();
  liveVoiceSessionManager.stopLiveMode();
  liveVoiceSessionManager.startLiveMode('Jarvis');

  const arijit = commandManager.parseNaturalCommand('Play Arijit Singh songs.');
  assert.equal(arijit.app, 'YouTube');
  assert.equal(arijit.action, 'play');
  assert.ok((arijit.text || '').toLowerCase().includes('arijit singh'));
  assert.ok(!(arijit.text || '').toLowerCase().includes('jonathan'));

  const jubin = commandManager.parseNaturalCommand('Play Jubin Nautiyal songs.');
  assert.equal(jubin.app, 'YouTube');
  assert.equal(jubin.action, 'play');
  assert.ok((jubin.text || '').toLowerCase().includes('jubin nautiyal'));

  const hanuman = commandManager.parseNaturalCommand('Play Hanuman Chalisa.');
  assert.equal(hanuman.app, 'YouTube');
  assert.equal(hanuman.action, 'play');
  assert.ok((hanuman.text || '').toLowerCase().includes('hanuman chalisa'));

  const romantic = commandManager.parseNaturalCommand('Play a romantic song.');
  assert.equal(romantic.app, 'YouTube');
  assert.equal(romantic.action, 'play');
  assert.ok((romantic.text || '').toLowerCase().includes('romantic'));

  const hindiSinger = commandManager.parseNaturalCommand('Arijit Singh ka song chalao');
  assert.equal(hindiSinger.app, 'YouTube');
  assert.equal(hindiSinger.action, 'play');
  assert.ok((hindiSinger.text || '').toLowerCase().includes('arijit singh'));

  liveVoiceSessionManager.recordPlayedMusic('Arijit Singh songs', 'Arijit Singh', 'Umqb9KENgmk');

  const anotherSong = commandManager.parseNaturalCommand('Play another song.');
  assert.equal(anotherSong.app, 'YouTube');
  assert.equal(anotherSong.action, 'play');
  assert.ok((anotherSong.text || '').toLowerCase().includes('arijit singh'));
  assert.ok((anotherSong.youtubeControl?.excludeIds || []).includes('Umqb9KENgmk'));

  const doosraSong = commandManager.parseNaturalCommand('Ab doosra song chalao');
  assert.equal(doosraSong.app, 'YouTube');
  assert.equal(doosraSong.action, 'play');
  assert.ok((doosraSong.youtubeControl?.excludeIds || []).includes('Umqb9KENgmk'));

  const diffSinger = commandManager.parseNaturalCommand('Play a song by a different singer.');
  assert.equal(diffSinger.app, 'YouTube');
  assert.equal(diffSinger.action, 'play');
  assert.ok(!(diffSinger.text || '').toLowerCase().includes('arijit singh'));
  assert.ok((diffSinger.targetPerson || '').startsWith('!different_from:'));

  // Ambiguous / informational queries MUST NOT execute phone/music actions
  for (const q of [
    'Tell me about YouTube',
    "What is Arijit Singh's best song?",
    'Who sang Hanuman Chalisa?',
    'YouTube kaise chalate hain?',
  ]) {
    const parsedQ = commandManager.parseNaturalCommand(q);
    assert.notEqual(parsedQ.action, 'play');
    assert.notEqual(parsedQ.action, 'youtube_control');
  }

  // Missing-song guard on AIManager never substitutes Jonathan Gaming
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async () => ({
    ok: true,
    json: async () => ({
      videoId: '',
      searchOnly: true,
      title: 'Jubin Nautiyal songs',
      query: 'Jubin Nautiyal songs',
      watchUrl: 'https://www.youtube.com/results?search_query=Jubin%20Nautiyal%20songs',
      androidIntent: 'vnd.youtube://results?q=Jubin%20Nautiyal%20songs',
    }),
  })) as any;
  try {
    const ytRes = await aiManager.processCommand('Play Jubin Nautiyal songs.', [], 'Mohit');
    assert.ok(!JSON.stringify(ytRes).toLowerCase().includes('jonathan gaming'));
    assert.ok(ytRes.spokenResponse.toLowerCase().includes('search results') || ytRes.spokenResponse.toLowerCase().includes('jubin nautiyal'));
  } finally {
    globalThis.fetch = prevFetch;
    liveVoiceSessionManager.stopLiveMode();
  }
});

test('Android app opening avoids double-launching and reports missing/failed launches honestly', async () => {
  const settingsDesc = appManager.findAppByName('Settings');
  assert.equal(settingsDesc?.packageName, 'com.android.settings');

  let nativeLaunchCount = 0;
  const prevBridge = (window as any).JarvisAndroid;
  (window as any).JarvisAndroid = {
    discoverInstalledAppsJson: () =>
      JSON.stringify([
        { appName: 'YouTube', packageName: 'com.google.android.youtube' },
        { appName: 'WhatsApp', packageName: 'com.whatsapp' },
        { appName: 'Chrome', packageName: 'com.android.chrome' },
        { appName: 'Settings', packageName: 'com.android.settings' },
      ]),
    isAppInstalled: (pkg: string) =>
      ['com.google.android.youtube', 'com.whatsapp', 'com.android.chrome', 'com.android.settings'].includes(pkg),
    launchInstalledApp: () => {
      nativeLaunchCount += 1;
      return true;
    },
    findAndLaunchAppByName: () =>
      JSON.stringify({ installed: false, launched: false }),
    isAccessibilityServiceEnabled: () => false,
  };

  try {
    appManager.syncDynamicallyDiscoveredAndroidApps();

    const aiChrome = await aiManager.processCommand('Open Chrome', [], 'Mohit');
    assert.equal(aiChrome.structuredAction?.action, 'open');
    assert.equal(nativeLaunchCount, 0); // AIManager must NOT double-launch before ActionExecutor

    const execChrome = await actionExecutor.executeAction(aiChrome.structuredAction!);
    assert.equal(execChrome.success, true);
    assert.equal(nativeLaunchCount, 1);

    const execSettings = await actionExecutor.executeAction({
      app: 'Settings',
      screen: 'Main',
      element: 'app_launcher',
      text: 'Settings',
      action: 'open',
      confirmationRequired: false,
    });
    assert.equal(execSettings.success, true);
    assert.equal(nativeLaunchCount, 2);

    const missingApp = await actionExecutor.executeAction({
      app: 'NonExistentDemoAppXYZ',
      screen: 'Main',
      element: 'app_launcher',
      text: 'NonExistentDemoAppXYZ',
      action: 'open',
      confirmationRequired: false,
    });
    assert.equal(missingApp.success, false);
    assert.equal(missingApp.requiresInstallOffer, true);
  } finally {
    (window as any).JarvisAndroid = prevBridge;
  }
});

test('VoiceManager unifies Neural TTS first across APK & Web and preserves JARVIS Male / FRIDAY Female gender on opt-in native TTS', async () => {
  const spokenCalls: Array<{ text: string; voiceHint: string }> = [];
  let neuralFetchCount = 0;

  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const PrevAudio = (globalThis as any).Audio;
  const PrevWinAudio = (window as any).Audio;
  const PrevAudioCtx = (globalThis as any).AudioContext;
  const PrevWinAudioCtx = (window as any).AudioContext;

  const MockAudioCls = class MockAudio {
    dataset: Record<string, string> = {};
    src = '';
    volume = 1;
    playbackRate = 1;
    preservesPitch = true;
    onplay: any;
    onended: any;
    onerror: any;
    pause() {}
    play() {
      setTimeout(() => this.onended?.(), 5);
      return Promise.resolve();
    }
  } as any;
  (globalThis as any).Audio = MockAudioCls;
  (window as any).Audio = MockAudioCls;
  (globalThis as any).AudioContext = undefined;
  (window as any).AudioContext = undefined;
  (window as any).webkitAudioContext = undefined;

  (window as any).JarvisAndroid = {
    speakNativeTts: (text: string, voiceHint: string) => {
      spokenCalls.push({ text, voiceHint });
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('jarvis-native-tts-end'));
      }, 15);
      return true;
    },
    stopNativeTts: () => {},
  };
  globalThis.fetch = (async () => {
    neuralFetchCount += 1;
    return new Response(
      JSON.stringify({ audioBase64: 'UklGRg==', mimeType: 'audio/wav', isNeuralHuman: true }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as any;

  try {
    (voiceManager as any).ttsCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    (voiceManager as any).sharedAudioElement = null;
    (voiceManager as any).webAudioCtx = null;
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.setVoiceProfile('jarvis-default');
    voiceManager.setSelectedSystemVoiceURI(null);
    await voiceManager.speak('Hello Mohit, kaise ho?');
    assert.equal(neuralFetchCount, 1);
    assert.equal(spokenCalls.length, 0);

    // Default mode (allowOfflineDeviceFallback === false) must NEVER silently fall back to Android Native TTS
    voiceManager.markNeuralTtsUnavailable(60_000);
    await voiceManager.speak('Default offline par native TTS nahi chalegi.');
    assert.equal(spokenCalls.length, 0, 'Default mode must not silently fall back to Android Native TTS');

    // Explicit opt-in allowOfflineDeviceFallback(true) enables Phone Voice backup cleanly
    voiceManager.setAllowOfflineDeviceFallback(true);
    assert.equal(voiceManager.getAllowOfflineDeviceFallback(), true);
    assert.equal(voiceManager.getSelectedSystemVoiceURI(), null);
    await voiceManager.speak('Hello Mohit, opt-in phone voice ready.');
    assert.equal(spokenCalls.length, 1, 'Opted-in Android Native TTS should speak when Neural TTS is unavailable');

    // Switching profile resets cooldown so FRIDAY continues using Gemini Neural TTS when server is healthy
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.setVoiceProfile('friday-cyber');
    assert.equal(voiceManager.getCurrentProfile().type, 'friday');
    await voiceManager.speak('Hello Mohit, FRIDAY ready hai.');
    assert.equal(neuralFetchCount >= 2, true, 'FRIDAY must continue using Gemini Neural TTS');
    assert.equal(spokenCalls.length, 1, 'FRIDAY uses Neural TTS without invoking native TTS when healthy');
  } finally {
    voiceManager.setVoiceProfile('jarvis-default');
    voiceManager.setAllowOfflineDeviceFallback(false);
    (voiceManager as any).neuralTtsUnavailableUntil = 0;
    (voiceManager as any).sharedAudioElement = null;
    (voiceManager as any).webAudioCtx = null;
    (window as any).JarvisAndroid = prevBridge;
    (globalThis as any).Audio = PrevAudio;
    (window as any).Audio = PrevWinAudio;
    (globalThis as any).AudioContext = PrevAudioCtx;
    (window as any).AudioContext = PrevWinAudioCtx;
    globalThis.fetch = prevFetch;
  }
});

test('Mic ON/OFF mute suppresses Web Audio UI chimes, triggers native mic beep suppression, and restores TTS stream', async () => {
  const { soundEffects } = await import('../src/modules/SoundEffects');
  const { speechManager } = await import('../src/modules/SpeechManager');

  let oscStartCount = 0;
  const PrevAudioCtx = (window as any).AudioContext;
  (window as any).AudioContext = class MockAudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    resume() {
      return Promise.resolve();
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() {
          oscStartCount += 1;
        },
        stop() {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
  };

  const suppressCalls: number[] = [];
  const endSuppressCalls: number[] = [];
  let unmuteTtsCalls = 0;
  let recStarted = false;
  let recStopped = false;
  const PrevRec = (window as any).SpeechRecognition;
  const prevBridge = (window as any).JarvisAndroid;

  (window as any).JarvisAndroid = {
    suppressMicOpenBeep: (ms: number) => suppressCalls.push(ms),
    suppressMicEndBeep: (ms: number) => endSuppressCalls.push(ms),
    unmuteMusicForTts: () => {
      unmuteTtsCalls += 1;
    },
    speakNativeTts: () => {
      setTimeout(() => window.dispatchEvent(new CustomEvent('jarvis-native-tts-end')), 10);
      return true;
    },
    stopNativeTts: () => {},
  };

  (window as any).SpeechRecognition = class MockSpeechRecognition {
    lang = 'en-IN';
    continuous = false;
    interimResults = false;
    start() {
      recStarted = true;
    }
    stop() {
      recStopped = true;
    }
    abort() {
      recStopped = true;
    }
  };
  (speechManager as any).recognition = null;

  try {
    soundEffects.setEnabled(true);
    // Force SoundEffects to bind MockAudioContext cleanly if previously uninitialized
    (soundEffects as any).ctx = null;

    // 1. Turning mic ON and OFF suppresses all UI earcons during transition
    soundEffects.setMicActive(true);
    soundEffects.play('activate');
    soundEffects.play('click');
    soundEffects.play('confirm');
    assert.equal(oscStartCount, 0);

    soundEffects.setMicActive(false);
    soundEffects.play('complete');
    soundEffects.play('speaking');
    soundEffects.play('click');
    assert.equal(oscStartCount, 0);

    // Telephony call-assistant tones remain unblocked
    soundEffects.play('ringback');
    assert.ok(oscStartCount > 0);

    // 2. SpeechManager calls suppressMicOpenBeep on startRecording (ON) and suppressMicEndBeep on stopRecording (OFF) without muting STREAM_MUSIC
    await speechManager.startRecording({
      onTranscriptChange: () => {},
    });
    assert.equal(recStarted, true);
    assert.ok(suppressCalls.length >= 1 && suppressCalls[0] >= 1100);

    const beforeStopOpenCount = suppressCalls.length;
    const beforeStopEndCount = endSuppressCalls.length;
    speechManager.stopRecording(false);
    assert.equal(recStopped, true);
    assert.equal(suppressCalls.length, beforeStopOpenCount, 'stopRecording must NOT mute STREAM_MUSIC via suppressMicOpenBeep');
    assert.ok(endSuppressCalls.length > beforeStopEndCount, 'stopRecording must call suppressMicEndBeep');

    // 3. VoiceManager immediately unmutes STREAM_MUSIC when TTS starts speaking
    await voiceManager.speak('Testing silent mic recovery.');
    assert.ok(unmuteTtsCalls >= 1);
  } finally {
    soundEffects.setMicActive(false);
    (soundEffects as any).micTransitionMuteUntil = 0;
    (soundEffects as any).ctx = null;
    (speechManager as any).recognition = null;
    (window as any).AudioContext = PrevAudioCtx;
    (window as any).SpeechRecognition = PrevRec;
    (window as any).JarvisAndroid = prevBridge;
  }
});

test('Conversational mood/question prompts avoid double /api/jarvis/research errors and SelfHealingManager avoids 404 retry storms', async () => {
  const { selfHealingManager } = await import('../src/modules/SelfHealingManager');
  const { setCustomApiOrigin } = await import('../src/utils/apiOrigin');

  const fetchedUrls: string[] = [];
  const syncedOrigins: string[] = [];
  const prevFetch = globalThis.fetch;
  const prevBridge = (window as any).JarvisAndroid;

  (window as any).JarvisAndroid = {
    setLiveApiOrigin: (origin: string) => syncedOrigins.push(origin),
  };

  globalThis.fetch = (async (input: any) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    fetchedUrls.push(url);
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        reply: 'Haan dost, main bilkul samajh gaya! Batao kya plan hai?',
        spokenResponse: 'Haan dost, main bilkul samajh gaya! Batao kya plan hai?',
        researchSources: [],
      }),
      text: async () => '{}',
    } as any;
  }) as any;

  try {
    // 1. Custom API origin syncs directly to Android native bridge
    setCustomApiOrigin('https://custom-jarvis-backend.example.com/');
    assert.ok(syncedOrigins.includes('https://custom-jarvis-backend.example.com'));

    // 2. Casual mood/acknowledgement replies respond naturally without failing on backend
    const moodRes = await aiManager.processCommand('Bore ho raha hoon yaar', [], 'Mohit');
    assert.ok(moodRes.spokenResponse.length > 10);
    assert.equal(fetchedUrls.some((u) => u.includes('/api/jarvis/research')), false);

    // 3. Casual conversational '?' prompt goes straight to /api/jarvis/chat without redundant /api/jarvis/research
    fetchedUrls.length = 0;
    const chatQ = await aiManager.processCommand('Kya tum aaj meri madad karoge?', [], 'Mohit');
    assert.ok(chatQ.spokenResponse.includes('samajh gaya'));
    assert.equal(fetchedUrls.some((u) => u.includes('/api/jarvis/research')), false);
    assert.equal(fetchedUrls.some((u) => u.includes('/api/jarvis/chat')), true);

    // 4. SelfHealingManager must NOT fire /api/jarvis/self-heal storms on 404 / Server unreachable errors
    fetchedUrls.length = 0;
    const prevSelfHeal = selfHealingManager.isAutoHealEnabled();
    selfHealingManager.setAutoHealEnabled(true);
    await selfHealingManager.reportAndAutoFix(
      'AIManagerChatFetch',
      new Error('Server unreachable (HTTP 404 / Auth Gate)')
    );
    assert.equal(fetchedUrls.some((u) => u.includes('/api/jarvis/self-heal')), false);
    selfHealingManager.setAutoHealEnabled(prevSelfHeal);
  } finally {
    setCustomApiOrigin(null);
    globalThis.fetch = prevFetch;
    (window as any).JarvisAndroid = prevBridge;
  }
});

test('Phase 14: Voice speaking guard blocks late mic-mute callbacks, Neural TTS runs on APK without silent robotic fallback unless opted in, HUDHeader has Voice toggle, and replies stay warm', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { speechManager } = await import('../src/modules/SpeechManager');

  // 1. Verify HUDHeader includes Volume2 / VolumeX voice reply toggle
  const hudSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/HUDHeader.tsx'),
    'utf8'
  );
  assert.ok(hudSource.includes('Volume2') && hudSource.includes('VolumeX'));
  assert.ok(hudSource.includes('onToggleAutoSpeak'));

  const suppressCalls: number[] = [];
  const jsSpeakingStates: boolean[] = [];
  const nativeCalls: string[] = [];
  const voiceNotices: string[] = [];
  let neuralFetchCount = 0;

  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const PrevRec = (window as any).SpeechRecognition;
  const PrevAudio = (window as any).Audio;

  (window as any).JarvisAndroid = {
    suppressMicOpenBeep: (ms: number) => suppressCalls.push(ms),
    unmuteMusicForTts: () => {},
    setJsVoiceSpeaking: (speaking: boolean) => jsSpeakingStates.push(Boolean(speaking)),
    speakNativeTts: (text: string) => {
      nativeCalls.push(text);
      setTimeout(() => window.dispatchEvent(new CustomEvent('jarvis-native-tts-end')), 10);
      return true;
    },
    stopNativeTts: () => {},
  };

  let createdRec: any = null;
  (window as any).SpeechRecognition = class MockRec {
    lang = 'en-IN';
    continuous = true;
    interimResults = true;
    maxAlternatives = 1;
    onaudiostart: any;
    onspeechend: any;
    onsoundend: any;
    onaudioend: any;
    onstart: any;
    onresult: any;
    onerror: any;
    onend: any;
    constructor() {
      createdRec = this;
    }
    start() {
      this.onstart?.();
    }
    stop() {}
    abort() {}
  };
  (speechManager as any).recognition = null;
  const unsubNotice = voiceManager.onVoiceNotice((msg) => voiceNotices.push(msg));

  try {
    // 2. Neural TTS fails inside APK -> MUST NOT silently fall back to robotic native TTS by default
    (voiceManager as any).ttsCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.setVoiceProfile('jarvis-default');
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.markNeuralTtsAvailable();

    globalThis.fetch = (async () => {
      neuralFetchCount += 1;
      return { ok: false, status: 503 } as any;
    }) as any;

    await voiceManager.speak('Hello dost, kaise ho?');

    assert.equal(neuralFetchCount, 2, 'Transient 503 retries once cleanly without switching to mobile voice');
    assert.equal(nativeCalls.length, 0);
    assert.ok(voiceNotices.length >= 1);
    assert.ok(jsSpeakingStates.includes(true));
    assert.equal(jsSpeakingStates[jsSpeakingStates.length - 1], false);

    // 3. While allowOfflineDeviceFallback === false (default), even hidden visibility must NOT trigger mobile native TTS
    assert.equal(voiceManager.getAllowOfflineDeviceFallback(), false);
    const prevVis = document.visibilityState;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      await voiceManager.speak('Hidden page par bhi default mode me mobile voice nahi chalegi.');
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: prevVis, configurable: true });
    }
    assert.equal(nativeCalls.length, 0, 'Default mode must not silently fall back to mobile native TTS');

    // Explicit user opt-in allowOfflineDeviceFallback(true) enables Phone Voice backup on Neural TTS failure
    voiceManager.setAllowOfflineDeviceFallback(true);
    assert.equal(voiceManager.getAllowOfflineDeviceFallback(), true);
    voiceManager.markNeuralTtsAvailable();
    await voiceManager.speak('Opt-in hone par phone voice backup kaam karega.');
    assert.ok(nativeCalls.length >= 1, 'Opted-in Phone Voice backup should invoke JarvisAndroid.speakNativeTts');
    voiceManager.setAllowOfflineDeviceFallback(false);

    // 4. Late SpeechRecognition onaudioend / onend must NOT mute STREAM_MUSIC while VoiceManager is speaking
    await speechManager.startRecording({ onTranscriptChange: () => {} });
    suppressCalls.length = 0;
    (voiceManager as any).isSpeakingState = true;
    createdRec?.onaudioend?.();
    createdRec?.onend?.();
    assert.equal(suppressCalls.length, 0);
    (voiceManager as any).isSpeakingState = false;

    // 5. Friendly Hinglish casual replies when server unavailable (no stiff "Ok Boss," wrapper)
    const res1 = await aiManager.processCommand('Kya scene hai?', [], 'Mohit');
    assert.ok(res1.spokenResponse.length > 10);
    assert.equal(/\bOk Boss\b/i.test(res1.spokenResponse), false);

    const res2 = await aiManager.processCommand('Tum bahut achhe ho', [], 'Mohit');
    assert.ok(/shukriya|thanks|dost|yaar|khushi/i.test(res2.spokenResponse));

    const res3 = await aiManager.processCommand('Thank you Jarvis', [], 'Mohit');
    assert.ok(/welcome|shukriya|dost|mohit/i.test(res3.spokenResponse));
    assert.equal(/\bOk Boss\b/i.test(res3.spokenResponse), false);
  } finally {
    unsubNotice();
    voiceManager.setAllowOfflineDeviceFallback(false);
    (voiceManager as any).isSpeakingState = false;
    (voiceManager as any).neuralTtsConfirmedWorking = false;
    (voiceManager as any).neuralTtsUnavailableUntil = 0;
    (speechManager as any).recognition = null;
    (speechManager as any).activeMode = 'none';
    (window as any).JarvisAndroid = prevBridge;
    (window as any).SpeechRecognition = PrevRec;
    (window as any).Audio = PrevAudio;
    globalThis.fetch = prevFetch;
  }
});

test('29. ChatGPT-Level Upgrade: SSE streaming, 6 mandatory test scenarios, coding/conceptual non-hijack & speech sync', async () => {
  const { commandManager } = await import('../src/modules/CommandManager');
  const { aiManager } = await import('../src/modules/AIManager');
  const { resolveFullSpokenText } = await import('../src/utils/speechText');

  // 1. Coding & conceptual prompts must NOT trigger phone/app commands
  assert.equal(commandManager.parseNaturalCommand('Show a Python calculator script.').action, 'none');
  assert.equal(commandManager.parseNaturalCommand('Explain quantum computing in simple Hindi.').action, 'none');
  assert.equal(commandManager.parseNaturalCommand('Explain the difference between RAM and ROM.').action, 'none');
  assert.equal(commandManager.parseNaturalCommand('Give me a short answer about artificial intelligence.').action, 'none');
  assert.equal(commandManager.parseNaturalCommand('What did I ask you previously?').action, 'none');

  // 2. "Open YouTube." must still resolve cleanly to youtube_control:open
  const ytAction = commandManager.parseNaturalCommand('Open YouTube.');
  assert.equal(ytAction.app, 'YouTube');
  assert.equal(ytAction.action, 'youtube_control');
  assert.equal(ytAction.youtubeControl?.subAction, 'open');

  // 3. Fenced code block speech sync must read concise spoken summary instead of raw Python syntax
  const pythonDisplay =
    'Yeh rahi clean Python calculator script:\n\n```python\ndef add(a, b):\n    return a + b\n```';
  const spokenSummary = 'Maine Python calculator script screen par de di hai.';
  assert.equal(resolveFullSpokenText(spokenSummary, pythonDisplay), spokenSummary);

  // 4. Conceptual / coding / history queries must route directly to /api/jarvis/chat/stream (NEVER /api/jarvis/research)
  const prevFetch = globalThis.fetch;
  const calledUrls: string[] = [];
  const capturedHistories: any[] = [];
  const streamedChunks: string[] = [];

  try {
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : String(input?.url || '');
      calledUrls.push(url);
      if (init?.body && typeof init.body === 'string') {
        try {
          const parsedBody = JSON.parse(init.body);
          capturedHistories.push(parsedBody.conversationHistory);
        } catch {}
      }

      if (url.includes('/api/jarvis/chat/stream')) {
        const encoder = new TextEncoder();
        const ssePayload =
          'data: {"type":"delta","delta":"Quantum computing "}\n\n' +
          'data: {"type":"delta","delta":"qubits par kaam karti hai."}\n\n' +
          'data: {"type":"done","response":{"spokenResponse":"Quantum computing qubits par kaam karti hai.","displayText":"Quantum computing qubits par kaam karti hai.","suggestedFollowups":["Aur detail mein samjhao"]}}\n\n';
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(ssePayload));
            controller.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      return new Response(JSON.stringify({ error: 'Unexpected endpoint: ' + url }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as any;

    const historySample: any[] = Array.from({ length: 16 }, (_, idx) => ({
      id: `m-${idx}`,
      sessionId: 's-1',
      sender: idx % 2 === 0 ? 'user' : 'jarvis',
      text: idx === 14 ? 'Explain quantum computing in simple Hindi.' : `Turn ${idx}`,
      displayText: idx === 14 ? 'Explain quantum computing in simple Hindi.' : `Turn ${idx}`,
      timestamp: Date.now() - (16 - idx) * 1000,
    }));

    const promptsToTest = [
      'Explain quantum computing in simple Hindi.',
      'Show a Python calculator script.',
      'Explain the difference between RAM and ROM.',
      'Give me a short answer about artificial intelligence.',
      'What did I ask you previously?',
    ];

    for (const q of promptsToTest) {
      streamedChunks.length = 0;
      const res = await aiManager.processCommand(q, historySample, 'Mohit', null, {
        autoResearch: true,
        groundingMode: true,
        onStreamChunk: (partial) => streamedChunks.push(partial),
      });
      assert.ok(res.displayText.includes('Quantum computing qubits par kaam karti hai.'));
      assert.ok(streamedChunks.length >= 2);
    }

    assert.ok(calledUrls.every((u) => u.includes('/api/jarvis/chat/stream')));
    assert.equal(calledUrls.some((u) => u.includes('/api/jarvis/research')), false);
    assert.equal(capturedHistories[0]?.length, 14);

    // 5. Offline/unreachable fallback accurately recalls previous user prompt from history
    globalThis.fetch = (async () => new Response('down', { status: 503 })) as any;
    const offlinePrev = await aiManager.processCommand(
      'What did I ask you previously?',
      [
        {
          id: 'u1',
          sessionId: 's1',
          sender: 'user',
          text: 'Explain the difference between RAM and ROM.',
          displayText: 'Explain the difference between RAM and ROM.',
          timestamp: Date.now() - 2000,
        },
        {
          id: 'j1',
          sessionId: 's1',
          sender: 'jarvis',
          text: 'RAM temporary hoti hai aur ROM permanent.',
          displayText: 'RAM temporary hoti hai aur ROM permanent.',
          timestamp: Date.now() - 1000,
        },
      ],
      'Mohit'
    );
    assert.ok(offlinePrev.displayText.includes('Explain the difference between RAM and ROM.'));
    assert.notEqual(offlinePrev.isError, true);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('30. Unified Web + APK Neural Voice (v1beta & prefetch dedup), 3-tier STT, progressive SSE speech & 6 Mandatory Prompts on both platforms', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { speechManager } = await import('../src/modules/SpeechManager');

  // 1. Server Gemini Neural TTS + /api/jarvis/transcribe endpoint + OPENAI_API_KEY removal verification
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSource.includes('resolveGeminiApiKey'));
  assert.ok(serverSource.includes("app.post('/api/jarvis/transcribe'"));
  assert.ok(serverSource.includes('gemini-3.8-flash-lite-tts'));
  assert.equal(serverSource.includes('OPENAI_API_KEY'), false, 'server.ts must not reference OPENAI_API_KEY');

  // 2. MainActivity native STT bridge + background Neural TTS MediaPlayer verification
  const javaSource = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8'
  );
  assert.ok(javaSource.includes('hasNativeSpeechRecognition'));
  assert.ok(javaSource.includes('startNativeSpeechRecognition'));
  assert.ok(javaSource.includes('jarvis-native-stt'));
  assert.ok(javaSource.includes('jarvis_bg_neural_tts_'));
  assert.ok(javaSource.includes('playNeuralAudioBase64'));
  assert.ok(javaSource.includes('allowOfflineDeviceVoiceFallback'));

  const prevFetch = globalThis.fetch;
  const prevBridge = (window as any).JarvisAndroid;
  const PrevAudio = (globalThis as any).Audio;
  const PrevWinAudio = (window as any).Audio;
  const PrevAudioCtx = (globalThis as any).AudioContext;
  const PrevWinAudioCtx = (window as any).AudioContext;
  const PrevRec = (window as any).SpeechRecognition;
  const PrevMediaRecorder = (globalThis as any).MediaRecorder;
  const prevMediaDevices = navigator.mediaDevices;

  let ttsFetchCount = 0;
  const ttsPayloads: any[] = [];
  const nativeTtsFallbacks: string[] = [];
  const startedNativeStt: string[] = [];
  const audioPlayCalls: string[] = [];

  class MockAudio {
    dataset: Record<string, string> = {};
    src = '';
    volume = 1;
    playbackRate = 1;
    preservesPitch = true;
    onplay: any;
    onended: any;
    onerror: any;
    pause() {}
    play() {
      audioPlayCalls.push(this.src.slice(0, 28));
      setTimeout(() => this.onended?.(), 5);
      return Promise.resolve();
    }
  }
  (globalThis as any).Audio = MockAudio as any;
  (window as any).Audio = MockAudio as any;
  (globalThis as any).AudioContext = undefined;
  (window as any).AudioContext = undefined;
  (window as any).webkitAudioContext = undefined;

  try {
    // 3. Test Unified Neural TTS on APK (with Promise deduplication + progressive streaming queue)
    (window as any).JarvisAndroid = {
      speakNativeTts: (txt: string) => {
        nativeTtsFallbacks.push(txt);
        return true;
      },
      stopNativeTts: () => {},
      setJsVoiceSpeaking: () => {},
      unmuteMusicForTts: () => {},
      hasNativeSpeechRecognition: () => true,
      startNativeSpeechRecognition: (lang: string) => {
        startedNativeStt.push(lang);
        return true;
      },
      stopNativeSpeechRecognition: () => {},
      discoverInstalledAppsJson: () =>
        JSON.stringify([{ name: 'YouTube', packageName: 'com.google.android.youtube' }]),
      launchApp: (pkg: string) => pkg === 'com.google.android.youtube',
      executeAccessibilityCommandJson: () => JSON.stringify({ success: true, message: 'YouTube khola gaya.' }),
    };

    (voiceManager as any).ttsCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    (voiceManager as any).sharedAudioElement = null;
    (voiceManager as any).webAudioCtx = null;
    voiceManager.setVoiceProfile('jarvis-default');
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.markNeuralTtsAvailable();

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : String(input?.url || '');
      if (url.includes('/api/jarvis/tts')) {
        ttsFetchCount += 1;
        if (init?.body) {
          ttsPayloads.push(JSON.parse(init.body));
        }
        return new Response(
          JSON.stringify({ audioBase64: 'UklGRg==', mimeType: 'audio/wav', isNeuralHuman: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/jarvis/transcribe')) {
        return new Response(JSON.stringify({ text: 'Hello Jarvis transcribe test' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/jarvis/chat/stream') || url.includes('/api/jarvis/chat')) {
        const bodyObj = init?.body ? JSON.parse(init.body) : {};
        const promptText = String(bodyObj.prompt || '');
        const encoder = new TextEncoder();
        const replyText =
          promptText.toLowerCase().includes('python')
            ? 'Python ek aasan language hai.\n\n```python\nprint("Namaste Jarvis")\n```'
            : promptText.toLowerCase().includes('mood')
            ? 'Arre yaar, tension mat lo. Batao kya hua, main saath hoon.'
            : promptText.toLowerCase().includes('pichh')
            ? `Pichhli baar aapne "${bodyObj.conversationHistory?.[0]?.parts?.[0]?.text || bodyObj.conversationHistory?.[0]?.text || 'kuch'}" kaha tha.`
            : 'Haan dost, main bilkul samajh raha hoon aur ready hoon!';
        const spokenResp = promptText.toLowerCase().includes('python')
          ? 'Python ka simple hello world program screen par de diya hai.'
          : replyText;
        if (!url.includes('/stream')) {
          return new Response(
            JSON.stringify({
              spokenResponse: spokenResp,
              displayText: replyText,
              suggestedFollowups: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const payload =
          `data: {"type":"delta","delta":${JSON.stringify(replyText)}}\n\n` +
          `data: {"type":"done","response":{"spokenResponse":${JSON.stringify(spokenResp)},"displayText":${JSON.stringify(replyText)},"suggestedFollowups":[]}}\n\n`;
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(encoder.encode(payload));
              c.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      return new Response(JSON.stringify({ error: 'unexpected: ' + url }), { status: 404 });
    }) as any;

    // Prefetch deduplication: prefetch + speak on same text -> ONLY 1 /api/jarvis/tts request!
    voiceManager.prefetchTTS('Hello dost, aaj mausam badhiya hai.');
    await voiceManager.speak('Hello dost, aaj mausam badhiya hai.');
    assert.equal(ttsFetchCount, 1);
    assert.equal(nativeTtsFallbacks.length, 0);
    assert.equal(audioPlayCalls.length, 1);

    // Progressive streaming speech session: speaks first complete prose sentence early & ignores code block
    ttsFetchCount = 0;
    audioPlayCalls.length = 0;
    voiceManager.startStreamingSpeechSession();
    voiceManager.pushStreamingTextDelta('First sentence ready. Second ');
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(ttsFetchCount >= 1);
    await voiceManager.finishStreamingSpeechSession(
      'First sentence ready. Second sentence finished.',
      'First sentence ready. Second sentence finished.'
    );
    assert.ok(audioPlayCalls.length >= 2);

    // 4. 3-Tier STT: Tier 1 Android Native SpeechRecognizer bridge event lifecycle
    (speechManager as any).isRecording = false;
    (speechManager as any).isStarting = false;
    (speechManager as any).activeMode = 'none';
    const transcripts: string[] = [];
    let finalStt = '';
    await speechManager.startRecording({
      onTranscriptChange: (t) => transcripts.push(t),
      onComplete: (f) => {
        finalStt = f;
      },
    });
    assert.equal(startedNativeStt.length, 1);
    window.dispatchEvent(new CustomEvent('jarvis-native-stt', { detail: { type: 'ready' } }));
    window.dispatchEvent(
      new CustomEvent('jarvis-native-stt', { detail: { type: 'partial', text: 'Hello Jar' } })
    );
    window.dispatchEvent(
      new CustomEvent('jarvis-native-stt', { detail: { type: 'final', text: 'Hello Jarvis.' } })
    );
    assert.ok(transcripts.includes('Hello Jar'));
    assert.equal(finalStt, 'Hello Jarvis.');

    // Tier 3 MediaRecorder -> /api/jarvis/transcribe fallback when native/browser SR absent
    (window as any).JarvisAndroid.hasNativeSpeechRecognition = () => false;
    (window as any).SpeechRecognition = undefined;
    (window as any).webkitSpeechRecognition = undefined;
    (speechManager as any).recognition = null;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => ({
          getTracks: () => [{ stop: () => {} }],
        }),
      },
    });
    (globalThis as any).MediaRecorder = class MockMediaRecorder {
      static isTypeSupported() {
        return true;
      }
      mimeType = 'audio/webm';
      state = 'inactive';
      ondataavailable: any;
      onstop: any;
      onerror: any;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array(512)], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };

    let mediaTranscript = '';
    await speechManager.startRecording({
      onTranscriptChange: () => {},
      onComplete: (t) => {
        mediaTranscript = t;
      },
    });
    speechManager.stopRecording(true);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(mediaTranscript, 'Hello Jarvis transcribe test');

    // 5. All 6 Mandatory Prompts on BOTH APK Bridge AND Web Mode!
    const sampleHistory: any[] = [
      {
        id: 'u-prev',
        sessionId: 's-mandatory',
        sender: 'user',
        text: 'Hello Jarvis.',
        displayText: 'Hello Jarvis.',
        timestamp: Date.now() - 5000,
      },
    ];
    const mandatoryPrompts = [
      'Hello Jarvis.',
      'Aaj mera mood thoda kharab hai.',
      'Mujhe Python ka ek simple program samjhao.',
      'Maine tumse pichhli baar kya kaha tha?',
      'Kya tum meri baat samajh rahe ho?',
      'Open YouTube.',
    ];

    for (const mode of ['apk', 'web'] as const) {
      if (mode === 'web') {
        (window as any).JarvisAndroid = undefined;
      }
      const results = [];
      for (const p of mandatoryPrompts) {
        results.push(
          await aiManager.processCommand(p, sampleHistory, 'Mohit', null, {
            onStreamChunk: () => {},
          })
        );
      }
      // 1-5 reached AI chat stream cleanly (not hijacked by canned stub)
      assert.ok(results[0].displayText.length > 0 && results[0].structuredAction?.element !== 'casual_chat');
      assert.ok(results[1].displayText.includes('tension mat lo'));
      assert.ok(results[2].displayText.includes('print("Namaste Jarvis")'));
      assert.ok(results[3].displayText.includes('Hello Jarvis.'));
      assert.ok(results[4].displayText.includes('samajh raha hoon'));
      // 6 resolved real YouTube open command
      assert.equal(results[5].structuredAction?.app, 'YouTube');
      assert.equal(results[5].structuredAction?.action, 'youtube_control');
    }
  } finally {
    (window as any).JarvisAndroid = prevBridge;
    (globalThis as any).Audio = PrevAudio;
    (window as any).Audio = PrevWinAudio;
    (globalThis as any).AudioContext = PrevAudioCtx;
    (window as any).AudioContext = PrevWinAudioCtx;
    (window as any).SpeechRecognition = PrevRec;
    (globalThis as any).MediaRecorder = PrevMediaRecorder;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: prevMediaDevices });
    globalThis.fetch = prevFetch;
    voiceManager.setAllowOfflineDeviceFallback(false);
    (voiceManager as any).sharedAudioElement = null;
    (speechManager as any).recognition = null;
    (speechManager as any).isRecording = false;
    (speechManager as any).isStarting = false;
    (speechManager as any).activeMode = 'none';
  }
});

test('31. Complete Repair: Synchronized Neural TTS budgets, typed Auth/Quota/Server errors without fake fallback, barge-in abort & Android 12 FGS guards', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { classifyApiFailure, probeServerHealth } = await import('../src/utils/apiOrigin');

  // 1. Static source verification across Server, Client, and Android Java
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSource.includes('TOTAL_TTS_BUDGET_MS = 14_500'));
  assert.ok(serverSource.includes('classifyAiApiError'));
  assert.ok(serverSource.includes("GEMINI_CHAT_MODELS"));
  assert.ok(serverSource.includes('AI_KEY_NOT_CONFIGURED'));

  const voiceSource = fs.readFileSync(path.resolve(process.cwd(), 'src/modules/VoiceManager.ts'), 'utf8');
  assert.ok(voiceSource.includes('timeoutMs: number = 18500'));
  assert.ok(voiceSource.includes('activeTtsAbortControllers'));

  const mainJava = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8'
  );
  assert.ok(mainJava.includes('conn.setReadTimeout(19000);'));
  assert.ok(mainJava.includes('bgRecentTurns'));
  assert.ok(mainJava.includes('startWakeServiceSafely'));

  const wakeJava = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/JarvisWakeForegroundService.java'),
    'utf8'
  );
  assert.ok(wakeJava.includes('speakingWatchdogRunnable'));
  assert.ok(wakeJava.includes('hasMicrophonePermission'));
  assert.ok(wakeJava.includes('isNetworkConnected'));

  // 2. Client error classification accuracy
  assert.equal(classifyApiFailure({ status: 401, message: 'Unauthorized' }).type, 'auth');
  assert.equal(classifyApiFailure({ status: 429, message: 'RESOURCE_EXHAUSTED' }).type, 'quota');
  assert.equal(classifyApiFailure({ status: 504, isTimeout: true }).type, 'timeout');
  assert.equal(classifyApiFailure({ status: 404 }).type, 'not_found');
  assert.equal(classifyApiFailure({ status: 503, errorType: 'server' }).type, 'server');
  assert.equal(classifyApiFailure({ isOffline: true }).type, 'offline');

  // 3. Real AIManager error non-fabrication (429 / 401 / 503 on real questions return typed isError: true)
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: 'AI quota full',
          errorType: 'quota',
          code: 'AI_QUOTA_EXCEEDED',
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      )) as any;

    const quotaRes = await aiManager.processCommand('Explain how photosynthesis works.', [], 'Mohit');
    assert.equal(quotaRes.isError, true);
    assert.equal(quotaRes.errorType, 'quota');
    assert.ok(/quota|rate limit/i.test(quotaRes.displayText));

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: 'GEMINI_API_KEY missing',
          errorType: 'auth',
          code: 'AI_KEY_NOT_CONFIGURED',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )) as any;

    const keyRes = await aiManager.processCommand('Explain quantum entanglement briefly.', [], 'Mohit');
    assert.equal(keyRes.isError, true);
    assert.equal(keyRes.errorType, 'auth');

    // Health probe reports aiConfigured: false accurately
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, aiConfigured: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as any;
    const probe = await probeServerHealth('http://127.0.0.1:3000');
    assert.equal(probe.ok, true);
    assert.equal(probe.aiConfigured, false);

    // 4. VoiceManager: user barge-in abort must NOT trip neuralTtsUnavailableUntil cooldown
    (voiceManager as any).ttsAudioCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.markNeuralTtsAvailable();
    let abortedSignalObserved = false;
    globalThis.fetch = (async (_url: any, init?: any) =>
      new Promise<Response>((_resolve, reject) => {
        const sig: AbortSignal | undefined = init?.signal;
        if (sig) {
          sig.addEventListener('abort', () => {
            abortedSignalObserved = true;
            const e: any = new Error('Aborted');
            e.name = 'AbortError';
            reject(e);
          });
        }
      })) as any;

    const speakPromise = voiceManager.speak('Testing barge in abort safety cleanly.');
    await new Promise((r) => setTimeout(r, 20));
    voiceManager.stop();
    await speakPromise;
    assert.equal(abortedSignalObserved, true);
    assert.equal(voiceManager.getEngineStatus().neuralTtsCooldownRemainingMs, 0);

    // 5. VoiceManager retries transient 502 once cleanly
    (voiceManager as any).ttsAudioCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.markNeuralTtsAvailable();
    let gatewayAttempts = 0;
    globalThis.fetch = (async () => {
      gatewayAttempts += 1;
      if (gatewayAttempts === 1) {
        return new Response(JSON.stringify({ error: 'Bad Gateway' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ audioBase64: 'UklGRg==', mimeType: 'audio/wav', isNeuralHuman: true }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;
    const recoveredAudio = await (voiceManager as any).fetchNeuralAudio(
      'Testing transient 502 retry.',
      { id: 'jarvis-default', type: 'jarvis' },
      18500
    );
    assert.equal(gatewayAttempts, 2);
    assert.ok(recoveredAudio && recoveredAudio.base64 === 'UklGRg==');
  } finally {
    globalThis.fetch = prevFetch;
    voiceManager.markNeuralTtsAvailable();
  }
});

test('32. AccessibilityService is strictly OPTIONAL: zero forced redirects, normal apps/YouTube/WhatsApp/voice work OFF, advanced actions explain unavailability clearly', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { permissionManager } = await import('../src/modules/PermissionManager');

  // 1. Default permission for accessibility_service MUST be false (optional)
  const accPerm = permissionManager.getAll().find((p) => p.key === 'accessibility_service');
  assert.ok(accPerm);
  assert.equal(accPerm?.granted, false);
  assert.match(accPerm?.title || '', /optional/i);

  // 2. UI components never redirect automatically from Live Voice or treat Accessibility as denied in Grant All
  const speakingViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SpeakingChatView.tsx'),
    'utf8'
  );
  assert.equal(speakingViewSrc.includes('openAccessibilitySettings'), false);

  const permsModalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PermissionsModal.tsx'),
    'utf8'
  );
  assert.equal(permsModalSrc.includes("deniedOrSpecial.push('Accessibility Service')"), false);

  // 3. Java JarvisAccessibilityService supports OPEN_APP, YOUTUBE_CONTROL open/search/play_query, and WHATSAPP_CONTROL open when instance == null
  const accJavaSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/JarvisAccessibilityService.java'),
    'utf8'
  );
  assert.ok(accJavaSrc.includes('if ("YOUTUBE_CONTROL".equals(command) && ctx != null)'));
  assert.ok(accJavaSrc.includes('if ("WHATSAPP_CONTROL".equals(command) && ctx != null)'));
  assert.ok(accJavaSrc.includes('launchUriSafe'));

  // 4. Runtime check with Android APK bridge where Accessibility is OFF
  const prevBridge = (window as any).JarvisAndroid;
  let settingsRedirectCount = 0;
  let launchedApps: string[] = [];
  let openedWa = false;

  (window as any).JarvisAndroid = {
    isAccessibilityServiceEnabled: () => false,
    openAccessibilitySettings: () => {
      settingsRedirectCount += 1;
    },
    launchInstalledApp: (pkg: string) => {
      launchedApps.push(pkg);
      return true;
    },
    openWhatsApp: () => {
      openedWa = true;
      return true;
    },
    executeAccessibilityCommandJson: (payloadRaw: string) => {
      const payload = JSON.parse(payloadRaw || '{}');
      const cmd = String(payload.command || '').toUpperCase();
      const sub = String(payload.subAction || '').toLowerCase();
      if (cmd === 'YOUTUBE_CONTROL' && sub === 'open') {
        return JSON.stringify({
          success: true,
          requiresAccessibilityPermission: false,
          verificationStatus: 'verified_complete',
          details: 'YouTube open kar diya hai.',
        });
      }
      if (cmd === 'YOUTUBE_CONTROL' && (sub === 'search' || sub === 'play_query')) {
        return JSON.stringify({
          success: true,
          requiresAccessibilityPermission: false,
          verificationStatus: 'partial_opened_or_typed',
          details: 'YouTube search results khol diye hain.',
        });
      }
      if (cmd === 'WHATSAPP_CONTROL' && sub === 'open') {
        return JSON.stringify({
          success: true,
          requiresAccessibilityPermission: false,
          verificationStatus: 'verified_complete',
          details: 'WhatsApp open kar diya hai.',
        });
      }
      return JSON.stringify({
        success: false,
        requiresAccessibilityPermission: true,
        verificationStatus: 'accessibility_disabled',
        details: `Advanced screen control (${cmd}) abhi unavailable hai kyunki optional Accessibility OFF hai.`,
      });
    },
    isAppInstalled: () => true,
    discoverInstalledAppsJson: () =>
      JSON.stringify([
        { appName: 'YouTube', packageName: 'com.google.android.youtube' },
        { appName: 'WhatsApp', packageName: 'com.whatsapp' },
        { appName: 'Chrome', packageName: 'com.android.chrome' },
      ]),
  };

  try {
    assert.equal(permissionManager.hasNativeAccessibilityPermission(), false);

    // Normal YouTube open works without Accessibility
    const ytOpenRes = await actionExecutor.executeAction({
      app: 'YouTube',
      screen: 'Main',
      element: 'open',
      text: 'YouTube',
      action: 'youtube_control',
      youtubeControl: { subAction: 'open' },
      confirmationRequired: false,
    });
    assert.equal(ytOpenRes.success, true);
    assert.equal(ytOpenRes.requiresAccessibilityPermission, false);

    // YouTube song search works without Accessibility
    const ytSearchRes = await actionExecutor.executeAction({
      app: 'YouTube',
      screen: 'Search',
      element: 'search',
      text: 'Arijit Singh songs',
      action: 'youtube_control',
      youtubeControl: { subAction: 'play_query', query: 'Arijit Singh songs' },
      confirmationRequired: false,
    });
    assert.equal(ytSearchRes.success, true);
    assert.equal(ytSearchRes.requiresAccessibilityPermission, false);

    // WhatsApp open works without Accessibility
    const waOpenRes = await actionExecutor.executeAction({
      app: 'WhatsApp',
      screen: 'Main',
      element: 'open',
      text: 'WhatsApp',
      action: 'whatsapp_control',
      whatsappControl: { subAction: 'open' },
      confirmationRequired: false,
    });
    assert.equal(waOpenRes.success, true);

    // Advanced UI scroll cleanly explains unavailability WITHOUT crashing or redirecting to Settings
    const scrollRes = await actionExecutor.executeAction({
      app: 'Android',
      screen: 'CurrentScreen',
      element: 'scroll_down',
      text: 'down',
      action: 'app_ui_control',
      accessibilityControl: { command: 'SCROLL', direction: 'down' },
      confirmationRequired: false,
    });
    assert.equal(scrollRes.success, false);
    assert.equal(scrollRes.requiresAccessibilityPermission, true);
    assert.ok(/unavailable|accessibility/i.test(scrollRes.message));

    // Also test non-Android Web fallback for advanced YouTube pause & scroll
    (window as any).JarvisAndroid = undefined;
    const webScroll = await actionExecutor.executeAction({
      app: 'Android',
      screen: 'CurrentScreen',
      element: 'scroll_down',
      text: 'down',
      action: 'app_ui_control',
      accessibilityControl: { command: 'SCROLL', direction: 'down' },
      confirmationRequired: false,
    });
    assert.equal(webScroll.success, false);
    assert.equal(webScroll.requiresAccessibilityPermission, true);
    assert.ok(/optional/i.test(webScroll.message));

    assert.equal(settingsRedirectCount, 0);
  } finally {
    (window as any).JarvisAndroid = prevBridge;
    void launchedApps;
    void openedWa;
  }
});

// Helper: build a minimal valid Android Binary XML (AXML) AndroidManifest.xml buffer for tests
function buildSyntheticManifestAxml(): Uint8Array {
  const strings = [
    'android',
    'http://schemas.android.com/apk/res/android',
    'manifest',
    'package',
    'versionName',
    'versionCode',
    'uses-sdk',
    'minSdkVersion',
    'targetSdkVersion',
    'uses-permission',
    'name',
    'application',
    'activity',
    'com.demo.sampleapk',
    '2.1.0',
    'android.permission.INTERNET',
    'com.demo.sampleapk.MainActivity',
  ];

  const writeU16 = (buf: number[], val: number) => {
    buf.push(val & 0xff, (val >>> 8) & 0xff);
  };
  const writeI32 = (buf: number[], val: number) => {
    buf.push(val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff);
  };

  // Build UTF-16LE string pool
  const encodedStrings: number[][] = [];
  const offsets: number[] = [];
  let cursor = 0;
  for (const s of strings) {
    offsets.push(cursor);
    const bytes: number[] = [];
    writeU16(bytes, s.length);
    for (let i = 0; i < s.length; i++) {
      writeU16(bytes, s.charCodeAt(i));
    }
    writeU16(bytes, 0);
    encodedStrings.push(bytes);
    cursor += bytes.length;
  }
  const poolHdrSize = 28;
  const offsetsSize = strings.length * 4;
  const stringsDataPad = (4 - (cursor % 4)) % 4;
  const stringsStart = poolHdrSize + offsetsSize;
  const poolChunkSize = stringsStart + cursor + stringsDataPad;

  const chunks: number[] = [];
  // Chunk: StringPool (0x0001)
  writeU16(chunks, 0x0001);
  writeU16(chunks, poolHdrSize);
  writeI32(chunks, poolChunkSize);
  writeI32(chunks, strings.length);
  writeI32(chunks, 0); // styleCount
  writeI32(chunks, 0); // flags (UTF-16LE)
  writeI32(chunks, stringsStart);
  writeI32(chunks, 0); // stylesStart
  for (const off of offsets) writeI32(chunks, off);
  for (const b of encodedStrings) chunks.push(...b);
  for (let i = 0; i < stringsDataPad; i++) chunks.push(0);

  const pushStartTag = (
    tagIdx: number,
    attrs: { ns: number; name: number; rawStr: number; valType: number; valData: number }[]
  ) => {
    const hdrSize = 16;
    const bodySize = 20 + attrs.length * 20;
    writeU16(chunks, 0x0102);
    writeU16(chunks, hdrSize);
    writeI32(chunks, hdrSize + bodySize);
    writeI32(chunks, 1); // line
    writeI32(chunks, -1); // comment
    writeI32(chunks, -1); // ns
    writeI32(chunks, tagIdx);
    writeU16(chunks, 20); // attrStart
    writeU16(chunks, 20); // attrSize
    writeU16(chunks, attrs.length);
    writeU16(chunks, 0); // idIndex
    writeU16(chunks, 0); // classIndex
    writeU16(chunks, 0); // styleIndex
    for (const a of attrs) {
      writeI32(chunks, a.ns);
      writeI32(chunks, a.name);
      writeI32(chunks, a.rawStr);
      chunks.push(8, 0, 0, a.valType);
      writeI32(chunks, a.valData);
    }
  };
  const pushEndTag = (tagIdx: number) => {
    writeU16(chunks, 0x0103);
    writeU16(chunks, 16);
    writeI32(chunks, 24);
    writeI32(chunks, 1);
    writeI32(chunks, -1);
    writeI32(chunks, -1);
    writeI32(chunks, tagIdx);
  };

  // StartNamespace (0x0100)
  writeU16(chunks, 0x0100);
  writeU16(chunks, 16);
  writeI32(chunks, 24);
  writeI32(chunks, 1);
  writeI32(chunks, -1);
  writeI32(chunks, 0); // prefix "android"
  writeI32(chunks, 1); // uri

  pushStartTag(2, [
    { ns: -1, name: 3, rawStr: 13, valType: 0x03, valData: 13 },
    { ns: 1, name: 4, rawStr: 14, valType: 0x03, valData: 14 },
    { ns: 1, name: 5, rawStr: -1, valType: 0x10, valData: 21 },
  ]);
  pushStartTag(6, [
    { ns: 1, name: 7, rawStr: -1, valType: 0x10, valData: 24 },
    { ns: 1, name: 8, rawStr: -1, valType: 0x10, valData: 31 },
  ]);
  pushEndTag(6);
  pushStartTag(9, [{ ns: 1, name: 10, rawStr: 15, valType: 0x03, valData: 15 }]);
  pushEndTag(9);
  pushStartTag(11, []);
  pushStartTag(12, [{ ns: 1, name: 10, rawStr: 16, valType: 0x03, valData: 16 }]);
  pushEndTag(12);
  pushEndTag(11);
  pushEndTag(2);

  const out: number[] = [];
  writeU16(out, 0x0003);
  writeU16(out, 8);
  writeI32(out, 8 + chunks.length);
  out.push(...chunks);
  return new Uint8Array(out);
}

test('No-Root APK Modification Engine inspects AXML, enforces guardrails, patches assets, preserves backups, and isolates terminal', async () => {
  const axmlBytes = buildSyntheticManifestAxml();
  assert.equal(isAxmlBinaryBuffer(axmlBytes), true, 'Expected binary AXML magic header');
  const parsedAxml = parseAxmlBinary(axmlBytes);
  assert.equal(parsedAxml.packageName, 'com.demo.sampleapk');
  assert.equal(parsedAxml.versionName, '2.1.0');
  assert.equal(parsedAxml.versionCode, '21');
  assert.equal(parsedAxml.minSdk, '24');
  assert.equal(parsedAxml.targetSdk, '31');
  assert.deepEqual(parsedAxml.permissions, ['android.permission.INTERNET']);
  assert.deepEqual(parsedAxml.activities, ['com.demo.sampleapk.MainActivity']);

  // Build synthetic minimal APK ZIP
  const zip = new JSZip();
  zip.file('AndroidManifest.xml', axmlBytes);
  zip.file('resources.arsc', new Uint8Array([0x02, 0x00, 0x0c, 0x00, 0x10, 0x00, 0x00, 0x00]), {
    compression: 'STORE',
  });
  zip.file('classes.dex', new Uint8Array([0x64, 0x65, 0x78, 0x0a, 0x30, 0x33, 0x35, 0x00]));
  zip.file('lib/arm64-v8a/libsample.so', new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), {
    compression: 'STORE',
  });
  zip.file(
    'assets/public/config.json',
    JSON.stringify({ theme: 'dark', title: 'Demo App' }, null, 2)
  );
  zip.file('META-INF/CERT.RSA', new Uint8Array([0x30, 0x82, 0x01, 0x00]));
  const apkBytes = await zip.generateAsync({ type: 'uint8array' });

  // 1. Unsupported split/bundle rejection + non-ZIP rejection
  const splitRejected = await apkEngineManager.inspectWebApkBytes(apkBytes, 'bundle.apks');
  assert.equal(splitRejected.success, false);
  assert.ok(/unsupported/i.test(splitRejected.error || ''));

  const badZipRejected = await apkEngineManager.inspectWebApkBytes(
    new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]),
    'corrupt.apk'
  );
  assert.equal(badZipRejected.success, false);

  // 2. Full APK inspection & auto original backup snapshot
  const inspected = await apkEngineManager.inspectWebApkBytes(apkBytes, 'sample_app.apk');
  assert.equal(inspected.success, true);
  assert.equal(inspected.packageName, 'com.demo.sampleapk');
  assert.equal(inspected.dexCount, 1);
  assert.equal(inspected.hasResourcesArsc, true);
  assert.equal(inspected.hasV1Signature, true);
  assert.deepEqual(inspected.nativeAbis, ['arm64-v8a']);
  assert.equal(classifyApkEntryPath('assets/public/config.json'), 'editable_text');
  assert.equal(classifyApkEntryPath('classes.dex'), 'compiled_dex');
  assert.equal(classifyApkEntryPath('resources.arsc'), 'resource_table');

  const backupsBefore = apkEngineManager.listBackupsAndBuilds().backups;
  assert.ok(backupsBefore.length >= 1, 'Expected automatic original untouched backup');
  const origBackupId = backupsBefore[backupsBefore.length - 1].id;

  // 3. Entry classification & read protections
  const dexRead = await apkEngineManager.readEntry('classes.dex');
  assert.equal(dexRead.success, true);
  assert.equal(dexRead.binary, true);
  assert.equal(dexRead.editable, false);

  const cfgRead = await apkEngineManager.readEntry('assets/public/config.json');
  assert.equal(cfgRead.success, true);
  assert.equal(cfgRead.editable, true);
  assert.ok(cfgRead.content.includes('"Demo App"'));

  // 4. Security Guardrails (block bypasses, allow legitimate UI/config edits)
  const blocked = validateSecurityGuardrail('Bypass auth login and DRM license verification');
  assert.equal(blocked.allowed, false);
  const allowed = validateSecurityGuardrail('Update app title to JARVIS Demo');
  assert.equal(allowed.allowed, true);

  // Reject patching compiled DEX directly
  assert.throws(() => {
    apkEngineManager.stagePatchProposal({
      id: 'bad_dex',
      entryPath: 'classes.dex',
      patchType: 'replace_text',
      originalText: 'x',
      patchedText: 'y',
      unifiedDiff: '',
      summary: 'Bad patch',
      safetyNotes: '',
      approved: true,
      createdAt: Date.now(),
      source: 'manual_edit',
    });
  });

  // 5. Stage approved patch, build modified APK, and verify STORED resources.arsc + rollback
  const patchedJson = JSON.stringify({ theme: 'emerald', title: 'JARVIS Demo' }, null, 2);
  const diff = buildUnifiedDiffPreview('assets/public/config.json', cfgRead.content, patchedJson);
  assert.ok(diff.includes('-   "title": "Demo App"') || diff.includes('"Demo App"'));
  assert.ok(diff.includes('"JARVIS Demo"'));

  apkEngineManager.stagePatchProposal({
    id: 'p1',
    entryPath: 'assets/public/config.json',
    patchType: 'replace_text',
    originalText: cfgRead.content,
    patchedText: patchedJson,
    unifiedDiff: diff,
    summary: 'Update config title to JARVIS Demo',
    safetyNotes: 'Plaintext JSON asset patch',
    approved: true,
    createdAt: Date.now(),
    source: 'manual_edit',
  });

  const built = await apkEngineManager.buildAndSignModifiedApk('sample_app.apk');
  assert.equal(built.success, true);
  assert.equal(built.appliedPatchCount, 1);

  const restored = await apkEngineManager.restoreBackup(origBackupId);
  assert.equal(restored.packageName, 'com.demo.sampleapk');
  const cfgAfterRestore = await apkEngineManager.readEntry('assets/public/config.json');
  assert.ok(cfgAfterRestore.content.includes('"Demo App"'), 'Backup restore must recover untouched original');

  // 6. Restricted allowlisted terminal (blocks injection, runs APK inspection commands)
  const injectRes1 = await apkEngineManager.executeTerminalCommand('apk inspect; rm -rf /');
  assert.equal(injectRes1.ok, false);
  const injectRes2 = await apkEngineManager.executeTerminalCommand('sh -c whoami');
  assert.equal(injectRes2.ok, false);
  const injectRes3 = await apkEngineManager.executeTerminalCommand('apk inspect && su');
  assert.equal(injectRes3.ok, false);

  const helpRes = await apkEngineManager.executeTerminalCommand('help');
  assert.equal(helpRes.ok, true);
  const inspectCmd = await apkEngineManager.executeTerminalCommand('apk inspect');
  assert.equal(inspectCmd.ok, true);
  assert.ok(inspectCmd.outputLines.some((l) => l.includes('com.demo.sampleapk')));
  const treeCmd = await apkEngineManager.executeTerminalCommand('apk tree assets/');
  assert.equal(treeCmd.ok, true);
  assert.ok(treeCmd.outputLines.some((l) => l.includes('assets/public/config.json')));
  const catCmd = await apkEngineManager.executeTerminalCommand('apk cat assets/public/config.json');
  assert.equal(catCmd.ok, true);
  const shizukuCmd = await apkEngineManager.executeTerminalCommand('shizuku status');
  assert.equal(shizukuCmd.ok, true);

  // 7. Voice/text command routing without hijacking questions or JARVIS APK download
  const openStudioRes = await aiManager.processCommand('No-root APK studio kholo');
  assert.equal(openStudioRes.structuredAction?.action, 'open_apk_studio');

  // Ensure normal question is NOT hijacked into open_apk_studio
  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    const whatIsApk = await aiManager.processCommand('What is an APK file?');
    assert.notEqual(whatIsApk.structuredAction?.action, 'open_apk_studio');
  } finally {
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('APK Natural Voice: Hinglish normalization, Android MediaPlayer neural priority, and no silent robotic fallback', async () => {
  // 1. Hindi/Hinglish pronunciation normalization in speechText
  const cleaned = prepareNaturalSpeechText('Hn, Wi-Fi & Bluetooth btao');
  assert.match(cleaned, /\bhaan\b/i);
  assert.match(cleaned, /\bWiFi\b/);
  assert.match(cleaned, /\band\b/);
  assert.match(cleaned, /\bbatao\b/i);

  const chunks = splitIntoSpeechChunks('Pehli line. Doosri line!', 220);
  assert.ok(chunks.length >= 1);

  // 2. VoiceManager routes fetched neural WAV via JarvisAndroid.playNeuralAudioBase64 on APK
  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevAllowOffline = voiceManager.getAllowOfflineDeviceFallback();
  const prevSysVoice = voiceManager.getSelectedSystemVoiceURI();
  const prevSpeechSynth = (window as any).speechSynthesis;

  let nativeNeuralCalls = 0;
  let nativeTtsCalls = 0;
  let browserSynthCalls = 0;

  (window as any).speechSynthesis = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => [],
    speak: () => {
      browserSynthCalls += 1;
    },
    cancel: () => {},
    resume: () => {},
  };

  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  voiceManager.setAllowOfflineDeviceFallback(false);
  voiceManager.setSelectedSystemVoiceURI(null);
  voiceManager.markNeuralTtsAvailable();

  try {
    (window as any).JarvisAndroid = {
      playNeuralAudioBase64: (_b64: string, utteranceId: string) => {
        nativeNeuralCalls += 1;
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('jarvis-native-neural-tts-end', { detail: { utteranceId } })
          );
        }, 10);
        return true;
      },
      stopNativeNeuralAudio: () => {},
      speakNativeTts: () => {
        nativeTtsCalls += 1;
        return true;
      },
      stopNativeTts: () => {},
      setJsVoiceSpeaking: () => {},
      unmuteMusicForTts: () => {},
    };

    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          audioBase64: 'UklGRg==',
          mimeType: 'audio/wav',
          isNeuralHuman: true,
          voiceGender: 'male',
        }),
      }) as any) as typeof fetch;

    await voiceManager.speak('Namaste Mohit, sab badhiya hai.');
    assert.equal(nativeNeuralCalls, 1, 'APK must play neural WAV via JarvisAndroid.playNeuralAudioBase64');
    assert.equal(nativeTtsCalls, 0, 'Must NOT invoke fallback Android TextToSpeech when neural WAV succeeds');
    assert.equal(browserSynthCalls, 0, 'Must NOT invoke browser speechSynthesis when neural WAV succeeds');

    // 3. When Neural TTS fails and allowOfflineDeviceFallback === false, must NOT fall back silently to robotic TTS
    voiceManager.markNeuralTtsUnavailable(15_000);
    await voiceManager.speak('Fallback check chunk');
    assert.equal(nativeTtsCalls, 0, 'Must NOT silently fall back to Android TTS');
    assert.equal(browserSynthCalls, 0, 'Must NOT silently fall back to browser SpeechSynthesis');
  } finally {
    voiceManager.stop();
    voiceManager.setAllowOfflineDeviceFallback(prevAllowOffline);
    voiceManager.setSelectedSystemVoiceURI(prevSysVoice);
    voiceManager.markNeuralTtsAvailable();
    (window as any).JarvisAndroid = prevBridge;
    (window as any).speechSynthesis = prevSpeechSynth;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('Live Voice & Background Wake: SpeechManager audio-capture retry and BackgroundWakeManager foreground isolation', async () => {
  const { speechManager } = await import('../src/modules/SpeechManager');

  // 1. SpeechManager transient audio-capture retry in native_android mode
  const prevBridge = (window as any).JarvisAndroid;
  let startNativeCalls = 0;
  let errored = false;

  (window as any).JarvisAndroid = {
    hasNativeSpeechRecognition: () => true,
    startNativeSpeechRecognition: () => {
      startNativeCalls += 1;
      return true;
    },
    stopNativeSpeechRecognition: () => {},
    suppressMicOpenBeep: () => {},
    unmuteMusicForTts: () => {},
  };

  try {
    (speechManager as any).isRecording = false;
    (speechManager as any).isStarting = false;
    (speechManager as any).activeMode = 'none';
    (speechManager as any).recognition = null;

    await speechManager.startRecording({
      onTranscriptChange: () => {},
      onError: () => {
        errored = true;
      },
    });
    assert.equal(startNativeCalls, 1);

    // Simulate transient audio-capture right after TTS release -> should retry after 380ms
    window.dispatchEvent(
      new CustomEvent('jarvis-native-stt', { detail: { type: 'error', error: 'audio-capture' } })
    );
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(startNativeCalls, 2, 'Expected 1 transient audio-capture retry in native_android mode');
    assert.equal(errored, false, 'Transient retry should suppress premature user error callback');
  } finally {
    speechManager.stopRecording(false);
    (speechManager as any).isRecording = false;
    (speechManager as any).isStarting = false;
    (speechManager as any).activeMode = 'none';
  }

  // 2. BackgroundWakeManager keeps native foreground wake paused while WebView is visible
  let resumeServiceCalls = 0;
  let pauseServiceCalls = 0;
  let stopServiceCalls = 0;

  (window as any).JarvisAndroid = {
    startWakeForegroundService: () => true,
    stopWakeForegroundService: () => {
      stopServiceCalls += 1;
    },
    pauseWakeForegroundService: () => {
      pauseServiceCalls += 1;
    },
    resumeWakeForegroundService: () => {
      resumeServiceCalls += 1;
    },
    hasMicrophonePermission: () => true,
    requestMicrophonePermission: () => {},
  };

  try {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    (backgroundWakeManager as any).isEnabled = true;
    (backgroundWakeManager as any).foregroundServiceActive = true;

    (backgroundWakeManager as any).resumeAfterActiveInteraction();
    await new Promise((r) => setTimeout(r, 820));
    assert.equal(
      resumeServiceCalls,
      0,
      'Must NOT resume JarvisWakeForegroundService while WebView is visible in foreground'
    );
    assert.ok(pauseServiceCalls >= 1, 'Expected foreground wake pause call instead of mic contention');

    // If Android permission check reports microphone === false on resume, wake must stop cleanly
    window.dispatchEvent(new CustomEvent('jarvis-native-resume', { detail: { microphone: false } }));
    assert.equal(backgroundWakeManager.getSavedEnabledState(), false);
    assert.ok(stopServiceCalls >= 1);
  } finally {
    (backgroundWakeManager as any).isEnabled = false;
    (backgroundWakeManager as any).foregroundServiceActive = false;
    (window as any).JarvisAndroid = prevBridge;
  }
});

test('APK Native HTTP Bridge Diagnostics & Mobile VoiceManager Audio Unlock', async () => {
  const { probeServerHealth } = await import('../src/utils/apiOrigin');

  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const PrevAudio = (globalThis as any).Audio;
  const prevSharedAudio = (voiceManager as any).sharedAudioElement;
  const prevAllowOffline = voiceManager.getAllowOfflineDeviceFallback();
  const prevSysVoice = voiceManager.getSelectedSystemVoiceURI();

  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

  try {
    // 1. Simulate WebView CORS-stripped TypeError while native bridge sees HTTP 404 Page Not Found
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as any;

    let nativeMode: '404' | '302_auth' | '200_tts' = '404';
    let nativeNeuralCalls = 0;

    (window as any).JarvisAndroid = {
      nativeHttpRequestAsync: (requestId: string, url: string) => {
        setTimeout(() => {
          if (nativeMode === '404') {
            window.dispatchEvent(
              new CustomEvent('jarvis-native-http-result', {
                detail: {
                  requestId,
                  ok: false,
                  status: 404,
                  contentType: 'text/html; charset=utf-8',
                  location: '',
                  redirectedToAuth: false,
                  cleartextBlocked: false,
                  isTimeout: false,
                  body: '<html>404 Page not found</html>',
                },
              })
            );
          } else if (nativeMode === '302_auth') {
            window.dispatchEvent(
              new CustomEvent('jarvis-native-http-result', {
                detail: {
                  requestId,
                  ok: false,
                  status: 302,
                  contentType: 'text/html',
                  location: 'https://accounts.google.com/__cookie_check',
                  redirectedToAuth: true,
                  cleartextBlocked: false,
                  isTimeout: false,
                  body: '',
                },
              })
            );
          } else if (url.includes('/api/jarvis/tts')) {
            window.dispatchEvent(
              new CustomEvent('jarvis-native-http-result', {
                detail: {
                  requestId,
                  ok: true,
                  status: 200,
                  contentType: 'application/json',
                  location: '',
                  redirectedToAuth: false,
                  cleartextBlocked: false,
                  isTimeout: false,
                  body: JSON.stringify({
                    audioBase64: 'UklGRg==',
                    mimeType: 'audio/wav',
                    isNeuralHuman: true,
                    voiceGender: 'female',
                  }),
                },
              })
            );
          }
        }, 5);
        return true;
      },
      playNeuralAudioBase64: (_b64: string, utteranceId: string) => {
        nativeNeuralCalls += 1;
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('jarvis-native-neural-tts-end', { detail: { utteranceId } })
          );
        }, 5);
        return true;
      },
      stopNativeNeuralAudio: () => {},
      stopNativeTts: () => {},
      setJsVoiceSpeaking: () => {},
      unmuteMusicForTts: () => {},
    };

    const probe404 = await probeServerHealth('https://example.invalid');
    assert.equal(probe404.ok, false);
    assert.equal(probe404.status, 404);
    assert.equal(probe404.notFoundOrAuthBlocked, true);
    assert.equal(probe404.errorType, 'not_found');

    nativeMode = '302_auth';
    const probeAuth = await probeServerHealth('https://example.invalid');
    assert.equal(probeAuth.ok, false);
    assert.equal(probeAuth.status, 302);
    assert.equal(probeAuth.notFoundOrAuthBlocked, true);
    assert.equal(probeAuth.errorType, 'auth');

    // 2. unlockAudio must never mute/zero sharedAudioElement volume on mobile
    class MockProbeAudio {
      dataset: Record<string, string> = {};
      src = '';
      muted = false;
      volume = 1;
      pause() {}
      play() {
        return Promise.resolve();
      }
    }
    (globalThis as any).Audio = MockProbeAudio as any;
    (window as any).Audio = MockProbeAudio as any;
    (voiceManager as any).sharedAudioElement = null;
    (voiceManager as any).isAudioUnlocked = false;
    voiceManager.unlockAudio();
    assert.equal((voiceManager as any).sharedAudioElement.muted, false);
    assert.equal((voiceManager as any).sharedAudioElement.volume, 1.0);

    // 3. fetchNeuralAudio succeeds via JarvisAndroid.nativeHttpRequestAsync when fetch throws TypeError
    nativeMode = '200_tts';
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    (voiceManager as any).ttsCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.setVoiceProfile('friday-cyber');
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.markNeuralTtsAvailable();

    await voiceManager.speak('Namaste, main Friday bol rahi hoon.');
    assert.equal(nativeNeuralCalls, 1, 'Expected Friday neural WAV playback via native HTTP bridge fallback');
  } finally {
    voiceManager.stop();
    voiceManager.setVoiceProfile('jarvis-default');
    voiceManager.setAllowOfflineDeviceFallback(prevAllowOffline);
    voiceManager.setSelectedSystemVoiceURI(prevSysVoice);
    voiceManager.markNeuralTtsAvailable();
    (voiceManager as any).sharedAudioElement = prevSharedAudio;
    (globalThis as any).Audio = PrevAudio;
    (window as any).Audio = PrevAudio;
    (window as any).JarvisAndroid = prevBridge;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

// =========================================================================
// 37. APK Jarvis & Friday Neural Voice Cooldown Clear + Background Live Listening ON/OFF
// =========================================================================
test('APK Jarvis & Friday Neural Voice Cooldown Clear + Background Live Listening ON/OFF', async () => {
  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevAllowOffline = voiceManager.getAllowOfflineDeviceFallback();
  const prevSysVoice = voiceManager.getSelectedSystemVoiceURI();

  const playedVoiceTypes: string[] = [];
  let nativeBgLiveState = true;

  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    // Simulate WebView fetch timeout / network stall on APK -> must fall back to JarvisAndroid.nativeHttpRequestAsync
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as any;

    const fakeWavB64 = Buffer.from('RIFF$\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00', 'binary').toString('base64');

    (window as any).JarvisAndroid = {
      nativeHttpRequestAsync: (requestId: string, _url: string, _method: string, bodyJson: string) => {
        try {
          const reqBody = JSON.parse(bodyJson || '{}');
          if (reqBody.voiceType) playedVoiceTypes.push(String(reqBody.voiceType));
        } catch {}
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('jarvis-native-http-result', {
              detail: {
                requestId,
                ok: true,
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  audioBase64: fakeWavB64,
                  mimeType: 'audio/wav',
                  isNeuralHuman: true,
                }),
              },
            })
          );
        }, 5);
        return true;
      },
      playNeuralAudioBase64: (_b64: string, uttId: string) => {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('jarvis-native-neural-tts-end', { detail: { utteranceId: uttId } })
          );
        }, 5);
        return true;
      },
      stopNativeNeuralAudio: () => {},
      stopNativeTts: () => {},
      setJsVoiceSpeaking: () => {},
      unmuteMusicForTts: () => {},
      setBackgroundLiveListeningEnabled: (enabled: boolean) => {
        nativeBgLiveState = Boolean(enabled);
      },
      isBackgroundLiveListeningEnabled: () => nativeBgLiveState,
    };

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setAllowOfflineDeviceFallback(false);

    // Force a stale cooldown first; manual Jarvis/Friday preview must reset cooldown and still play!
    voiceManager.markNeuralTtsUnavailable(30_000);
    await voiceManager.previewVoice({
      id: 'friday-cyber',
      name: 'Friday (Natural Female)',
      description: 'Natural female',
      type: 'friday',
      pitch: 1.0,
      rate: 1.0,
      volume: 1.0,
      lang: 'hi-IN',
    });
    assert.equal(playedVoiceTypes.includes('friday'), true, 'Expected Friday preview to bypass stale cooldown and play');

    voiceManager.markNeuralTtsUnavailable(30_000);
    await voiceManager.previewVoice({
      id: 'jarvis-default',
      name: 'Jarvis (Natural Male)',
      description: 'Natural male',
      type: 'jarvis',
      pitch: 1.0,
      rate: 1.0,
      volume: 1.0,
      lang: 'hi-IN',
    });
    assert.equal(playedVoiceTypes.includes('jarvis'), true, 'Expected Jarvis preview to bypass stale cooldown and play');

    // PermissionManager native Background Live Listening ON/OFF bridge test
    assert.equal(permissionManager.isBackgroundLiveListeningEnabled(), true);
    permissionManager.setBackgroundLiveListeningEnabled(false);
    assert.equal(permissionManager.isBackgroundLiveListeningEnabled(), false);
    permissionManager.setBackgroundLiveListeningEnabled(true);
    assert.equal(permissionManager.isBackgroundLiveListeningEnabled(), true);

    // Static verification across Java & TypeScript sources
    const fs = await import('node:fs');
    const path = await import('node:path');
    const mainActivitySrc = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
      'utf8'
    );
    assert.equal(mainActivitySrc.includes('apkStudioExecutor'), false, 'MainActivity must not reference undefined apkStudioExecutor');
    assert.equal(mainActivitySrc.includes('nativeHttpExecutor.execute(job)'), true, 'MainActivity should dispatch native HTTP via dedicated nativeHttpExecutor');
    assert.equal(mainActivitySrc.includes('mp.setDataSource(fis.getFD())'), true, 'MediaPlayer should use FileInputStream FileDescriptor');
    assert.equal(mainActivitySrc.includes('setBackgroundLiveListeningEnabled'), true, 'MainActivity should expose setBackgroundLiveListeningEnabled');
    assert.equal(mainActivitySrc.includes('backgroundLiveListeningWanted'), true, 'MainActivity should gate background Live Mode via backgroundLiveListeningWanted');

    for (const rel of [
      'src/types/jarvis.ts',
      'src/App.tsx',
      'src/components/SettingsModal.tsx',
      'src/components/SpeakingChatView.tsx',
      'src/components/TopSettingsMenu.tsx',
    ]) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      assert.equal(
        content.includes('backgroundLiveListeningEnabled'),
        true,
        `${rel} should wire backgroundLiveListeningEnabled`
      );
    }
  } finally {
    voiceManager.stop();
    voiceManager.setVoiceProfile('jarvis-default');
    voiceManager.setAllowOfflineDeviceFallback(prevAllowOffline);
    voiceManager.setSelectedSystemVoiceURI(prevSysVoice);
    voiceManager.markNeuralTtsAvailable();
    (window as any).JarvisAndroid = prevBridge;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

// =========================================================================
// 38. Connection Diagnostics: APK 404 Classification, No Web 503 Cascade, VoiceManager Error Preservation
// =========================================================================
test('Connection Diagnostics: APK 404 classifies as not_found, Web 503 avoids remote cascade, and VoiceManager preserves native 503 notice', async () => {
  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevAllowOffline = voiceManager.getAllowOfflineDeviceFallback();
  const prevSysVoice = voiceManager.getSelectedSystemVoiceURI();
  const origLocation = window.location;

  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    // 1. Android APK WebView: fetch throws CORS TypeError, native bridge returns 404 -> must return errorType 'not_found' (not 'unknown')
    const nativeAttemptedUrls: string[] = [];
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as any;

    (window as any).JarvisAndroid = {
      nativeHttpRequestAsync: (requestId: string, url: string) => {
        nativeAttemptedUrls.push(url);
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('jarvis-native-http-result', {
              detail: {
                requestId,
                ok: false,
                status: 404,
                contentType: 'text/html; charset=utf-8',
                location: '',
                redirectedToAuth: false,
                cleartextBlocked: false,
                isTimeout: false,
                body: '<html>404 Page not found</html>',
              },
            })
          );
        }, 5);
        return true;
      },
    };

    const res404 = await aiManager.processCommand(
      'Explain quantum computing architecture briefly.',
      [],
      'Mohit',
      null,
      { onStreamChunk: () => {} }
    );
    assert.equal(res404.isError, true);
    assert.equal(res404.errorType, 'not_found', 'APK 404 must classify as not_found instead of Server unreachable');
    assert.ok(/Settings.*Connected Apps/i.test(res404.displayText));
    assert.ok(nativeAttemptedUrls.some((u) => u.includes('/api/jarvis/chat')));

    // 2. VoiceManager: when fetch throws TypeError and native bridge returns 503 JSON, preserve server message instead of overwriting with 'connection nahi ban paaya'
    (voiceManager as any).ttsAudioCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.markNeuralTtsAvailable();

    (window as any).JarvisAndroid = {
      nativeHttpRequestAsync: (requestId: string) => {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('jarvis-native-http-result', {
              detail: {
                requestId,
                ok: false,
                status: 503,
                contentType: 'application/json',
                location: '',
                redirectedToAuth: false,
                cleartextBlocked: false,
                isTimeout: false,
                body: JSON.stringify({
                  errorType: 'server',
                  code: 'AI_SERVER_UNAVAILABLE',
                  error: 'Neural TTS temporary high demand (503).',
                }),
              },
            })
          );
        }, 5);
        return true;
      },
    };

    const ttsOut = await (voiceManager as any).fetchNeuralAudio(
      'Namaste Boss, neural error check.',
      { id: 'jarvis-default', type: 'jarvis' },
      18500
    );
    assert.equal(ttsOut, null);
    const engineStatus = voiceManager.getEngineStatus();
    assert.ok(
      /Neural TTS temporary high demand|503/i.test(engineStatus.engineNotice || ''),
      `Expected preserved 503 server notice, got: ${engineStatus.engineNotice}`
    );

    // 3. Web browser context (no JarvisAndroid bridge): relative /api/jarvis/* 503 JSON must NOT cascade to remote ais-pre URL
    (window as any).JarvisAndroid = undefined;
    const requestedWebUrls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      const url = typeof input === 'string' ? input : input?.url || String(input);
      requestedWebUrls.push(url);
      return new Response(
        JSON.stringify({
          errorType: 'server',
          code: 'AI_SERVER_UNAVAILABLE',
          error: 'AI Server abhi temporarily busy hai.',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const webRes = await aiManager.processCommand(
      'Explain how transformers work in deep learning.',
      [],
      'Mohit',
      null,
      { onStreamChunk: () => {} }
    );
    assert.equal(webRes.isError, true);
    assert.equal(webRes.errorType, 'server');
    assert.equal(
      requestedWebUrls.some((u) => u.includes('ais-pre-')),
      false,
      `Web same-origin 503 must not cascade to ais-pre URL: ${requestedWebUrls.join(', ')}`
    );

    // 4. Android & Server parity checks for background history, redirect guards, and dynamic PriceWatchWorker origin
    const fs = await import('node:fs');
    const path = await import('node:path');
    const mainActivitySrc = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
      'utf8'
    );
    const priceWorkerSrc = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/JarvisPriceWatchWorker.java'),
      'utf8'
    );
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');

    assert.equal(mainActivitySrc.includes('body.put("conversationHistory", historyArr)'), true, 'Background live chat must send conversationHistory');
    assert.equal((mainActivitySrc.match(/setInstanceFollowRedirects\(false\)/g) || []).length >= 3, true, 'All MainActivity HTTP helpers must disable 302 redirect following');
    assert.equal(priceWorkerSrc.includes('jarvis_server_prefs') && priceWorkerSrc.includes('liveApiOrigin'), true, 'PriceWatchWorker must honor saved Server URL');
    assert.equal(serverSrc.includes('history: legacyHistory'), true, 'server.ts should accept legacy history payload alongside conversationHistory');
  } finally {
    void origLocation;
    voiceManager.stop();
    voiceManager.setAllowOfflineDeviceFallback(prevAllowOffline);
    voiceManager.setSelectedSystemVoiceURI(prevSysVoice);
    voiceManager.markNeuralTtsAvailable();
    (window as any).JarvisAndroid = prevBridge;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('Firestore initialization uses long-polling in browser, avoids Proxy doc() breakage, and handles offline/transient timeouts cleanly', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const firebaseSrc = fs.readFileSync(path.join(process.cwd(), 'src/firebase.ts'), 'utf8');

  assert.equal(
    firebaseSrc.includes('initializeFirestore') && firebaseSrc.includes('experimentalForceLongPolling: true'),
    true,
    'Browser Firestore must use initializeFirestore with experimentalForceLongPolling: true to avoid 10s WebChannel stalls'
  );
  assert.equal(
    firebaseSrc.includes('new Proxy('),
    false,
    'src/firebase.ts must export a real Firestore instance rather than a Proxy that breaks doc(db, ...)'
  );
  assert.equal(
    firebaseSrc.includes('navigator.onLine === false'),
    true,
    'testConnection() must guard against running while offline'
  );

  const firebaseMod = await import('../src/firebase');
  const { doc } = await import('firebase/firestore');
  const activeDb = firebaseMod.getDb();
  assert.ok(activeDb, 'getDb() should return a configured Firestore instance');
  assert.doesNotThrow(() => {
    doc(firebaseMod.db, 'test', 'connection');
  }, 'doc(db, ...) must succeed against exported db instance');

  assert.equal(
    (authManager as any).isTransientFirestoreNetworkError(
      new Error('Could not reach Cloud Firestore backend. Backend didn\'t respond within 10 seconds.')
    ),
    true,
    'AuthManager must classify Firestore 10s backend unreachable message as transient network state'
  );
  assert.equal(
    (authManager as any).isTransientFirestoreNetworkError(new Error('Missing or insufficient permissions.')),
    false,
    'AuthManager must NOT treat permission-denied errors as transient network errors'
  );
});

test('Gemini SDK migration, transient network retry, and gapless Neural TTS quality checks', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { classifyApiFailure, probeServerHealth } = await import('../src/utils/apiOrigin');

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const voiceSrc = fs.readFileSync(path.join(process.cwd(), 'src/modules/VoiceManager.ts'), 'utf8');

  // 1. Server uses official @google/genai with active Gemini 4 / 3.8 / 3.5 models and v1beta TTS
  assert.ok(serverSrc.includes("from '@google/genai'"));
  assert.ok(serverSrc.includes("'User-Agent': 'aistudio-build'"));
  assert.ok(serverSrc.includes("'gemini-4-hydrogen'"));
  assert.ok(serverSrc.includes("'gemini-3.5-flash-lite'"));
  assert.ok(serverSrc.includes("'gemini-3.8-flash-lite-tts'"));
  assert.ok(serverSrc.includes("'gemini-3.8-flash-tts'"));
  assert.ok(serverSrc.includes("'gemini-3.5-transcribe'"));
  assert.ok(serverSrc.includes("apiVersion: 'v1beta'"));
  assert.ok(serverSrc.includes("provider: 'gemini'"));
  assert.equal(/gemini-(?:1\.5|2\.0)-(?:flash|pro)/i.test(serverSrc), false, 'Must never reference deprecated Gemini 1.5/2.0 models');

  // 2. VoiceManager includes smooth fade-in ramp and 2-chunk lookahead prefetch
  assert.ok(voiceSrc.includes('linearRampToValueAtTime'));
  assert.ok(voiceSrc.includes('chunks[i + 2]'));

  // 3. apiOrigin mentions GEMINI_API_KEY clearly when key is missing
  const missingKeyErr = classifyApiFailure({
    status: 503,
    errorType: 'auth',
    code: 'AI_KEY_NOT_CONFIGURED',
    message: 'GEMINI_API_KEY missing',
  });
  assert.ok(missingKeyErr.userMessageHi.includes('GEMINI_API_KEY'));

  // 4. AIManager retries transient 502 once cleanly and recovers when 2nd attempt succeeds
  const prevFetch = globalThis.fetch;
  try {
    let chatCalls = 0;
    globalThis.fetch = (async (url: any) => {
      const urlStr = String(url || '');
      if (urlStr.includes('/api/jarvis/chat/stream')) {
        return new Response(JSON.stringify({ error: 'SSE temporary gateway error', errorType: 'server' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      chatCalls += 1;
      if (chatCalls === 1) {
        return new Response(JSON.stringify({ error: 'Temporary gateway hiccup', errorType: 'server' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          spokenResponse: 'Photosynthesis ek prakriya hai jisme paudhe surya ki roshni se apna bhojan banate hain.',
          displayText: 'Photosynthesis ek prakriya hai jisme paudhe surya ki roshni se apna bhojan banate hain.',
          sessionTitle: 'Photosynthesis',
          structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'chat', text: '', action: 'none', confirmationRequired: false },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const recovered = await aiManager.processCommand('Explain photosynthesis in short Hindi.', [], 'Mohit', null, {
      onStreamChunk: () => {},
    });
    assert.equal(Boolean(recovered.isError), false);
    assert.ok(chatCalls >= 2, `Expected transient 502 retry, got ${chatCalls} calls`);
    assert.ok(recovered.displayText.includes('Photosynthesis'));

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, aiConfigured: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as any;
    const probe = await probeServerHealth('http://127.0.0.1:3000');
    assert.ok(probe.reason.includes('GEMINI_API_KEY'));
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Real JARVIS Terminal enforces security guardrails, executes real commands via TerminalManager & AIManager, and exposes Home/Header/Menu buttons', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { terminalManager } = await import('../src/modules/TerminalManager');

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/HUDHeader.tsx'), 'utf8');
  const menuSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TopSettingsMenu.tsx'), 'utf8');
  const termModalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/JarvisTerminalModal.tsx'), 'utf8');

  // 1. Server endpoint enforces auth, non-shell spawn, shell-operator blocking & secret protection
  assert.ok(serverSrc.includes("'/api/jarvis/terminal/exec'"), 'Terminal exec endpoint must exist');
  assert.ok(serverSrc.includes('requireFirebaseAuth'), 'Terminal exec endpoint must require Firebase Auth');
  assert.ok(serverSrc.includes('shell: false'), 'Terminal exec must disable shell interpolation');
  assert.ok(serverSrc.includes('[;&|`$><\\r\\n\\\\]') || serverSrc.includes('Shell chaining/redirection operators'), 'Shell operators must be rejected');
  assert.ok(serverSrc.includes('isSensitiveFilePath'), 'Sensitive .env/key files must be blocked');

  // 2. UI surfaces Terminal immediately on Home, Header, and Top Menu
  assert.ok(appSrc.includes('JarvisTerminalModal'), 'App.tsx must mount JarvisTerminalModal');
  assert.ok(appSrc.includes('Open Terminal'), 'App.tsx Home screen must display Open Terminal button immediately');
  assert.ok(headerSrc.includes('onOpenTerminal'), 'HUDHeader must expose Terminal button');
  assert.ok(menuSrc.includes('JARVIS Terminal'), 'TopSettingsMenu must include JARVIS Terminal entry');
  assert.ok(termModalSrc.includes('terminalManager.execute'), 'JarvisTerminalModal must call real terminalManager');

  // 3. Local real TerminalManager execution without mocks
  terminalManager.clearBuffer();
  const helpOut = await terminalManager.execute('help');
  assert.equal(helpOut.ok, true);
  assert.ok(helpOut.combinedText.includes('Workspace & Linux Commands'));
  assert.equal(terminalManager.getSnapshot().entries.length, 1);

  const devOut = await terminalManager.execute('device');
  assert.equal(devOut.ok, true);
  assert.ok(devOut.combinedText.includes('Runtime:') && devOut.combinedText.includes('Online:'));

  // 4. AIManager handles both "terminal kholo" and "$ help" and records execution inside Terminal buffer
  const openRes = await aiManager.processCommand('terminal kholo', [], 'Mohit');
  assert.equal(openRes.structuredAction?.action, 'open_terminal');

  const execRes = await aiManager.processCommand('$ help', [], 'Mohit');
  assert.equal(execRes.structuredAction?.action, 'open_terminal');
  assert.ok(execRes.displayText.includes('Workspace & Linux Commands'));
  assert.equal(terminalManager.getSnapshot().entries.length, 3, 'Chat-initiated terminal command must also record into Terminal history');
});

test('Friday (Girl) conditional romance & Jarvis (Boy) strict non-romantic persona switching, weekday guard, and TTS emotion detection', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  // Reset voice profile to Jarvis Male first
  voiceManager.setVoiceProfile('jarvis-default');

  // 1. Saying "Hello Friday" switches to Friday (Girl) warmly WITHOUT unprompted romance
  const helloFriday = await aiManager.processCommand('Hello Friday', [], 'Mohit');
  assert.equal(helloFriday.structuredAction?.action, 'switch_companion_persona');
  assert.equal(helloFriday.structuredAction?.companionPersona, 'friday');
  assert.equal(voiceManager.getCurrentProfile().id, 'friday-cyber');
  assert.match(helloFriday.spokenResponse, /friday/i);
  assert.equal(/main\s+jarvis\s+hoon|मैं\s*जार्विस\s*हूँ/i.test(helloFriday.spokenResponse), false);
  assert.equal(/\b(?:jaan|sweetheart|girlfriend)\b/i.test(helloFriday.spokenResponse), false);

  // 2. Devanagari Friday greeting responds in feminine Hindi/Hinglish as Friday (non-romantic)
  const devFriday = await aiManager.processCommand('फ्राइडे, कैसी हो?', [], 'Mohit');
  assert.equal(devFriday.structuredAction?.companionPersona, 'friday');
  assert.match(devFriday.spokenResponse, /friday|फ्राइडे/i);
  assert.match(devFriday.spokenResponse, /hoon|rahi|हूँ|रही/i);
  assert.equal(/main\s+jarvis/i.test(devFriday.spokenResponse), false);
  assert.equal(/\b(?:jaan|sweetheart)\b/i.test(devFriday.spokenResponse), false);

  // 2b. Plain "Thank you Friday" stays friendly without "jaan" or "sweetheart"
  const thanksFriday = await aiManager.processCommand('Thank you Friday', [], 'Mohit', null, {
    persona: 'friday',
    relationshipMode: 'friend',
  });
  assert.equal(/\b(?:jaan|sweetheart)\b/i.test(thanksFriday.spokenResponse), false);

  // 3. Weekday "Friday" guard must NOT switch persona
  const ctxWeather = aiManager.resolveCompanionContext('Next Friday weather kaisa rahega?', 'jarvis', 'friend');
  assert.equal(ctxWeather.persona, 'jarvis');
  assert.equal(ctxWeather.personaChanged, false);

  const ctxReminder = aiManager.resolveCompanionContext('On Friday remind me at 6 pm', 'jarvis', 'friend');
  assert.equal(ctxReminder.persona, 'jarvis');
  assert.equal(ctxReminder.personaChanged, false);

  const ctxShopping = aiManager.resolveCompanionContext('Black Friday deals dikhao', 'jarvis', 'friend');
  assert.equal(ctxShopping.persona, 'jarvis');
  assert.equal(ctxShopping.personaChanged, false);

  // 3b. Romantic music request must NOT trigger romantic chat
  assert.equal(aiManager.isRomanticPrompt('Play a romantic song on YouTube'), false);

  // 4. Friday responds romantically ONLY when user talks romantically
  const gfRes = await aiManager.processCommand('Friday meri girlfriend ban jao', [], 'Mohit');
  assert.equal(gfRes.structuredAction?.action, 'switch_companion_persona');
  assert.equal(gfRes.structuredAction?.companionPersona, 'friday');
  assert.equal(gfRes.structuredAction?.relationshipMode, 'partner');
  assert.equal(gfRes.userEmotion, 'affectionate');
  assert.equal(voiceManager.getCurrentProfile().id, 'friday-cyber');
  assert.match(gfRes.spokenResponse, /pyaar|friday|khayal/i);

  const romanticFriday = await aiManager.processCommand('I love you Friday', [], 'Mohit', null, {
    persona: 'friday',
    relationshipMode: 'partner',
  });
  assert.equal(romanticFriday.structuredAction?.companionPersona, 'friday');
  assert.equal(romanticFriday.userEmotion, 'affectionate');

  // 4b. Subsequent NON-romantic message to Friday stays friendly & non-romantic even if partner flag was set
  const normalFridayAfter = await aiManager.processCommand('Friday kaisi ho?', [], 'Mohit', null, {
    persona: 'friday',
    relationshipMode: 'partner',
  });
  assert.equal(/\b(?:jaan|sweetheart)\b/i.test(normalFridayAfter.spokenResponse), false);
  assert.notEqual(normalFridayAfter.userEmotion, 'affectionate');

  // 5. Jarvis NEVER enters romantic/boyfriend mode even if explicitly asked
  const bfRes = await aiManager.processCommand('Jarvis mera boyfriend ban jao', [], 'Mohit');
  assert.equal(bfRes.structuredAction?.companionPersona, 'jarvis');
  assert.equal(bfRes.structuredAction?.relationshipMode, 'friend');
  assert.equal(voiceManager.getCurrentProfile().id, 'jarvis-default');
  assert.notEqual(bfRes.userEmotion, 'affectionate');
  assert.match(bfRes.spokenResponse, /romantic.*nahi|dost/i);

  const romanticJarvis = await aiManager.processCommand('I love you Jarvis', [], 'Mohit', null, {
    persona: 'jarvis',
    relationshipMode: 'friend',
  });
  assert.equal(romanticJarvis.structuredAction?.companionPersona, 'jarvis');
  assert.equal(romanticJarvis.structuredAction?.relationshipMode, 'friend');
  assert.notEqual(romanticJarvis.userEmotion, 'affectionate');
  assert.match(romanticJarvis.spokenResponse, /Hello Friday|romantic.*nahi/i);

  // 6. Friend mode reset & explicit "Hello Jarvis"
  const friendReset = await aiManager.processCommand('Friend mode on', [], 'Mohit', null, {
    persona: 'friday',
    relationshipMode: 'partner',
  });
  assert.equal(friendReset.structuredAction?.action, 'switch_companion_persona');
  assert.equal(friendReset.structuredAction?.relationshipMode, 'friend');
  assert.equal(friendReset.structuredAction?.companionPersona, 'friday');

  const backToJarvis = await aiManager.processCommand('Hello Jarvis', [], 'Mohit', null, {
    persona: 'friday',
    relationshipMode: 'partner',
  });
  assert.equal(backToJarvis.structuredAction?.action, 'switch_companion_persona');
  assert.equal(backToJarvis.structuredAction?.companionPersona, 'jarvis');
  assert.equal(backToJarvis.structuredAction?.relationshipMode, 'friend');
  assert.equal(voiceManager.getCurrentProfile().id, 'jarvis-default');

  // 7. VoiceManager emotion detection: Jarvis maps romantic lines to 'warm', Friday uses 'affectionate'
  voiceManager.setVoiceProfile('jarvis-default');
  assert.equal(
    (voiceManager as any).detectSpeechEmotion('Bahut pyaar hai dost, hamesha saath hoon.'),
    'warm'
  );
  voiceManager.setVoiceProfile('friday-cyber');
  assert.equal(
    (voiceManager as any).detectSpeechEmotion('Bahut pyaar karti hoon tumse jaan, hamesha saath hoon.'),
    'affectionate'
  );

  // 8. Server, App, VoiceManager & Settings wiring sanity checks
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SettingsModal.tsx'), 'utf8');
  const { DEFAULT_VOICES } = await import('../src/modules/VoiceManager');
  const fridayProfile = DEFAULT_VOICES.find((v) => v.id === 'friday-cyber');
  assert.ok(fridayProfile, 'DEFAULT_VOICES must contain friday-cyber');
  assert.equal(fridayProfile.name, 'Friday (Sweet Young Girl)');
  assert.equal(fridayProfile.pitch, 1.0);
  assert.equal(fridayProfile.rate, 1.0);

  const ttsRouteStart = serverSrc.indexOf("app.post('/api/jarvis/tts'");
  const ttsRouteEnd = serverSrc.indexOf('app.post(', ttsRouteStart + 30);
  const ttsRouteSlice = serverSrc.slice(ttsRouteStart, ttsRouteEnd > ttsRouteStart ? ttsRouteEnd : ttsRouteStart + 6500);
  assert.ok(ttsRouteSlice.includes("'Aoede'"), 'Friday TTS must use warm natural Aoede voice');
  assert.ok(ttsRouteSlice.includes("'Callirrhoe'"), 'Friday TTS must use warm natural Callirrhoe voice');
  assert.ok(ttsRouteSlice.includes("'hi-in-podcaster-4'"), 'Friday Live affectionate fallback must use warm Indian hi-in-podcaster-4 voice');
  assert.ok(ttsRouteSlice.includes("'en-in-csagent-12'"), 'Jarvis Live fallback must use native 22yo Indian Hinglish male voice');
  assert.equal(ttsRouteSlice.includes("'Kore'"), false, 'Friday TTS must not use mature Kore voice');
  assert.equal(ttsRouteSlice.includes("'Leda'"), false, 'Friday TTS must not use thin high-pitched Leda voice');
  assert.equal(ttsRouteSlice.includes("'en-in-storyteller-5'"), false, 'Friday Live fallback must not use thin high-pitched en-in-storyteller-5 voice');
  assert.ok(ttsRouteSlice.includes('young Indian girl (early 20s, Friday)'));
  assert.ok(ttsRouteSlice.includes('gemini:v4:'));
  assert.ok(serverSrc.includes('synthesizeGeminiLiveTts'), 'Server TTS must include Gemini Live API fallback');
  assert.ok(serverSrc.includes('sanitizeLivePcmBuffer'), 'Server Live TTS must sanitize/align PCM frames');
  assert.ok(ttsRouteSlice.includes('unaryTtsQuotaCooldownUntil'), 'TTS route must short-circuit exhausted unary quota cleanly');

  assert.ok(serverSrc.includes('resolveServerCompanionContext'));
  assert.ok(serverSrc.includes('isRomanticServerPrompt'));
  assert.ok(serverSrc.includes('STRICT NON-ROMANTIC RULE FOR JARVIS'));
  assert.ok(serverSrc.includes('FRIDAY FRIENDLY DEFAULT RULE'));
  assert.ok(serverSrc.includes('buildCompanionSystemInstruction'));
  assert.equal(settingsSrc.includes('Boyfriend Mode'), false, 'Boyfriend Mode UI must be removed');
  assert.ok(appSrc.includes('syncCompanionStateFromResponse'));
  assert.ok(appSrc.includes('jarvis_friday_clean_voice_v3'));
  assert.ok(settingsSrc.includes('Companion Persona & Emotions'));
  assert.ok(settingsSrc.includes('companionRelationshipMode'));
  assert.ok(settingsSrc.includes('Young Girl · Sweet & Expressive'));
});

test('Autonomous Master Game Coder opens Terminal, audits syntax & realism, upgrades Pass 2, and provides Playable Preview without hijacking info queries', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { auditGameHtmlStructure } = await import('../src/utils/gameCodeAuditor');
  const { buildOfflineRealisticGameSpec } = await import('../src/utils/offlineGameBuilder');
  const { terminalManager } = await import('../src/modules/TerminalManager');
  const { dynamicFeatureManager } = await import('../src/modules/DynamicFeatureManager');
  const { commandManager } = await import('../src/modules/CommandManager');

  // 1. Auditor catches broken JS syntax & flat non-realistic toy games
  const brokenAudit = auditGameHtmlStructure(
    '<!DOCTYPE html><html><body><canvas id="c"></canvas><script>function oops( { return 1;</script></body></html>'
  );
  assert.equal(brokenAudit.syntaxOk, false);
  assert.equal(brokenAudit.isRealistic, false);
  assert.ok(brokenAudit.score <= 35);
  assert.ok(brokenAudit.issues.some((i) => /Syntax Error/i.test(i)));

  const toyAudit = auditGameHtmlStructure(
    '<!DOCTYPE html><html><body><div id="g">Click me</div><script>let s=0;document.getElementById("g").onclick=()=>s++;</script></body></html>'
  );
  assert.equal(toyAudit.syntaxOk, true);
  assert.equal(toyAudit.isRealistic, false);
  assert.ok(toyAudit.score < 50);

  // 2. Built-in procedural racing & shooter engines pass full realism + syntax verification
  const racer = buildOfflineRealisticGameSpec('ek realistic car racing game banao');
  const racerAudit = auditGameHtmlStructure(racer.widgetHtml);
  assert.equal(racerAudit.syntaxOk, true);
  assert.equal(racerAudit.isRealistic, true);
  assert.ok(racerAudit.score >= 85, `Expected realistic score >= 85, got ${racerAudit.score}`);

  const shooter = buildOfflineRealisticGameSpec('3d space shooter game banao');
  const shooterAudit = auditGameHtmlStructure(shooter.widgetHtml);
  assert.equal(shooterAudit.syntaxOk, true);
  assert.equal(shooterAudit.isRealistic, true);

  // 3. Autonomous build opens Terminal via onOpenRequest, calls backend coder, and returns Playable Preview ID
  let terminalOpenRequested = 0;
  const unsubOpen = terminalManager.onOpenRequest(() => {
    terminalOpenRequested += 1;
  });
  const prevFetch = globalThis.fetch;

  try {
    terminalManager.clearBuffer();
    globalThis.fetch = (async (input: any) => {
      const url = typeof input === 'string' ? input : String(input?.url || '');
      if (url.includes('/api/jarvis/coder/build-game')) {
        return new Response(
          JSON.stringify({
            ok: true,
            spokenResponse:
              'Maine Terminal mein "Apex AI Drift" code aur upgrade karke 95/100 realistic bana diya hai! Play Preview button ready hai.',
            displayText: '### 🎮 Realistic Game Ready: **Apex AI Drift**',
            controlsSummary: 'Arrows/WASD + Touch buttons',
            terminalSteps: [
              { step: 'pass1_compile', detail: 'Drafted Pass 1 (score 65/100)', status: 'warn' },
              { step: 'pass2_upgrade', detail: 'Upgraded lighting, particles & touch (95/100)', status: 'fixed' },
            ],
            verification: {
              syntaxOk: true,
              passed: true,
              initialScore: 65,
              finalScore: 95,
              upgraded: true,
              issuesBefore: ['Needs dynamic lighting'],
              issuesAfter: [],
              checks: shooterAudit.checks,
              durationMs: 420,
            },
            feature: {
              name: 'Apex AI Drift',
              description: 'AI-upgraded realistic 3D highway racing game.',
              triggers: ['apex ai drift', 'car game'],
              executionKind: 'interactive_widget',
              widgetHtml: racer.widgetHtml,
              generatedTsCode: racer.generatedTsCode,
              builtBy: 'jarvis-ai-coder',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ reply: 'General chat reply', spokenResponse: 'General chat reply' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as any;

    const buildRes = await aiManager.processCommand('ek realistic car racing game banao', [], 'Mohit');
    assert.ok(terminalOpenRequested >= 1, 'Terminal modal open event must fire automatically');
    assert.equal(buildRes.structuredAction?.action, 'open_terminal');
    assert.ok(buildRes.dynamicFeatureId, 'Must attach dynamicFeatureId for immediate Preview launch');
    const savedFeat = dynamicFeatureManager.getById(buildRes.dynamicFeatureId!);
    assert.ok(savedFeat && savedFeat.name === 'Apex AI Drift');
    assert.equal(savedFeat?.builtBy, 'jarvis-ai-coder');

    const termSnap = terminalManager.getSnapshot();
    const lastEntry = termSnap.entries[termSnap.entries.length - 1];
    assert.equal(lastEntry?.previewFeatureId, buildRes.dynamicFeatureId);
    assert.equal(lastEntry?.realismScore, 95);
    assert.equal(lastEntry?.upgraded, true);

    // 4. Direct Terminal command `coder ...` also runs real autonomous builder
    const termCmdRes = await terminalManager.execute('coder 3d space fighter');
    assert.equal(termCmdRes.ok, true);
    assert.ok(termCmdRes.entry?.previewFeatureId);

    // 5. Honest fallback when AI backend returns 503: uses built-in engine cleanly & verifies locally
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Offline test', errorType: 'server' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })) as any;
    const offlineBuild = await terminalManager.runAutonomousGameBuild('car game banao', {
      autoOpenTerminal: false,
    });
    assert.equal(offlineBuild.ok, true);
    assert.equal(offlineBuild.usedOfflineFallback, true);
    assert.equal(offlineBuild.feature.builtBy, 'offline-template');
    assert.equal(offlineBuild.verification.syntaxOk, true);
    assert.ok(offlineBuild.verification.finalScore >= 85);

    // 6. Info questions & normal game app launches MUST NOT trigger game builder
    assert.equal(commandManager.parseNaturalCommand('realistic game kaise banate hain').action, 'none');
    const infoRes = await aiManager.processCommand('realistic game kaise banate hain?', [], 'Mohit');
    assert.notEqual(infoRes.structuredAction?.action, 'open_terminal');
    const appLaunch = await aiManager.processCommand('Free Fire open karo', [], 'Mohit');
    assert.notEqual(appLaunch.structuredAction?.action, 'open_terminal');
  } finally {
    unsubOpen();
    globalThis.fetch = prevFetch;
  }

  // 7. Server, Terminal UI, DynamicWidgetModal & ChatView wiring assertions
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const termSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/JarvisTerminalModal.tsx'), 'utf8');
  const widgetSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DynamicWidgetModal.tsx'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ChatView.tsx'), 'utf8');

  assert.ok(serverSrc.includes("'/api/jarvis/coder/build-game'"));
  assert.ok(serverSrc.includes('new vm.Script('));
  assert.ok(termSrc.includes('Play / Preview Game'));
  assert.ok(widgetSrc.includes('z-[105]'));
  assert.ok(widgetSrc.includes('sandbox="allow-scripts"'));
  assert.ok(chatSrc.includes('Play Game Preview'));
});

test('Audible Auto-Play Fix: Web HTMLAudioElement priority, sharedAudioElement unlock, Android STREAM_MUSIC restore, and v1beta transcribe', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const prevAudio = (globalThis as any).Audio;
  const prevAudioCtx = (window as any).AudioContext;
  const prevBridge = (window as any).JarvisAndroid;
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevSharedEl = (voiceManager as any).sharedAudioElement;
  const prevSharedUnlocked = (voiceManager as any).isSharedAudioElementUnlocked;

  const playedInstances: any[] = [];
  let blockNextAudio = false;
  let webAudioCalls = 0;

  class MockAudio {
    dataset: Record<string, string> = {};
    preload = 'auto';
    muted = false;
    volume = 1.0;
    playbackRate = 1.0;
    paused = true;
    currentTime = 0;
    src = '';
    onplay: (() => void) | null = null;
    onplaying: (() => void) | null = null;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;

    pause() {
      this.paused = true;
    }

    play() {
      playedInstances.push({
        instance: this,
        src: this.src,
        muted: this.muted,
        volume: this.volume,
        playbackRate: this.playbackRate,
      });
      if (blockNextAudio) {
        const err = Object.assign(new Error('play() failed because the user interacted without gesture'), {
          name: 'NotAllowedError',
        });
        return Promise.reject(err);
      }
      this.paused = false;
      setTimeout(() => {
        this.onplaying?.();
        setTimeout(() => {
          this.paused = true;
          this.onended?.();
        }, 12);
      }, 5);
      return Promise.resolve();
    }
  }

  (globalThis as any).Audio = MockAudio;
  (window as any).JarvisAndroid = undefined;
  (voiceManager as any).sharedAudioElement = null;
  (voiceManager as any).isSharedAudioElementUnlocked = false;
  (voiceManager as any).isUnlockingSharedAudio = false;
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

  (window as any).AudioContext = class MockSuspendedCtx {
    state = 'suspended';
    resume() {
      webAudioCalls += 1;
      return Promise.resolve();
    }
  };

  globalThis.fetch = (async () =>
    ({
      ok: true,
      status: 200,
      json: async () => ({
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        isNeuralHuman: true,
        voiceGender: 'male',
      }),
    }) as any) as typeof fetch;

  try {
    // 1. unlockAudio unlocks sharedAudioElement itself and restores volume to 1.0
    voiceManager.unlockAudio();
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(playedInstances.length >= 1, 'unlockAudio must play silent WAV on sharedAudioElement');
    assert.equal((voiceManager as any).isSharedAudioElementUnlocked, true);
    assert.equal((voiceManager as any).sharedAudioElement.volume, 1.0);

    // 2. Web playback prioritizes sharedAudioElement (unmuted, audible volume) before WebAudio
    webAudioCalls = 0;
    (voiceManager as any).webAudioCtx = null;
    const beforePlayCount = playedInstances.length;
    voiceManager.setVoiceProfile('jarvis-default');
    await voiceManager.speak('Haan dost, aawaz bilkul clear aa rahi hai.');
    assert.ok(playedInstances.length > beforePlayCount, 'Web TTS must play via HTMLAudioElement first');
    const lastPlay = playedInstances[playedInstances.length - 1];
    assert.equal(lastPlay.muted, false);
    assert.ok(lastPlay.volume >= 0.9, `Expected loud audible volume, got ${lastPlay.volume}`);
    assert.equal(webAudioCalls, 0, 'Standard 1.0x Web TTS should not hit suspended AudioContext when HTMLAudio succeeds');

    // 3. NotAllowedError + suspended AudioContext surfaces explicit autoplay notice
    const notices: string[] = [];
    const unsubNotice = voiceManager.onVoiceNotice((n) => notices.push(n));
    blockNextAudio = true;
    await voiceManager.speak('Autoplay check line.');
    unsubNotice();
    assert.ok(
      notices.some((n) => /auto-play/i.test(n)),
      'Blocked autoplay must surface clear Hinglish auto-play notice'
    );
  } finally {
    voiceManager.stop();
    (globalThis as any).Audio = prevAudio;
    (window as any).AudioContext = prevAudioCtx;
    (window as any).JarvisAndroid = prevBridge;
    (voiceManager as any).sharedAudioElement = prevSharedEl;
    (voiceManager as any).isSharedAudioElementUnlocked = prevSharedUnlocked;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }

  // 4. Native Android & Server source assertions
  const mainActivitySrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8'
  );
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');

  assert.ok(mainActivitySrc.includes('savedMusicVolForMic'), 'MainActivity must save & restore STREAM_MUSIC volume');
  assert.ok(mainActivitySrc.includes('public void suppressMicEndBeep('), 'MainActivity must expose suppressMicEndBeep skipping STREAM_MUSIC');
  assert.ok(mainActivitySrc.includes('unmuteMusicStreamForTts(getApplicationContext())'), 'MediaPlayer OnPrepared must force STREAM_MUSIC unmute');
  const transcribeIdx = serverSrc.indexOf("app.post('/api/jarvis/transcribe'");
  const transcribeSlice = serverSrc.slice(transcribeIdx, transcribeIdx + 1800);
  assert.ok(transcribeSlice.includes('getTtsAiClient()'), 'Transcribe route must use v1beta AI client for gemini-3.5-transcribe');
});

test('Natural Girl Voice Tuning & Background Live Orb ON/OFF Controls across Web, Voice & Android APK', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { liveVoiceSessionManager } = await import('../src/modules/LiveVoiceSessionManager');
  const { commandManager } = await import('../src/modules/CommandManager');
  const { permissionManager } = await import('../src/modules/PermissionManager');

  // 1. Voice & command parsing for Background Live Orb ON / OFF
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('background live orb off karo'), 'floating_orb_off');
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('floating orb band kardo'), 'floating_orb_off');
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('background live orb on karo'), 'floating_orb_on');
  assert.equal(liveVoiceSessionManager.detectLiveModeControl('live orb chalu karo'), 'floating_orb_on');

  const offAction = commandManager.parseNaturalCommand('live orb band karo');
  assert.equal(offAction.action, 'live_mode_control');
  assert.equal(offAction.liveControlAction, 'floating_orb_off');

  const onAction = commandManager.parseNaturalCommand('background live orb on karo');
  assert.equal(onAction.action, 'live_mode_control');
  assert.equal(onAction.liveControlAction, 'floating_orb_on');

  // 2. PermissionManager native floating orb getter/setter delegation
  const prevBridge = (window as any).JarvisAndroid;
  let nativeOrbState = true;
  (window as any).JarvisAndroid = {
    setWakeFloatingOrbEnabled: (val: boolean) => {
      nativeOrbState = Boolean(val);
    },
    isWakeFloatingOrbEnabled: () => nativeOrbState,
  };
  try {
    permissionManager.setWakeFloatingOrbEnabled(false);
    assert.equal(permissionManager.isWakeFloatingOrbEnabled(), false);
    permissionManager.setWakeFloatingOrbEnabled(true);
    assert.equal(permissionManager.isWakeFloatingOrbEnabled(), true);
  } finally {
    (window as any).JarvisAndroid = prevBridge;
  }

  // 3. UI & Android APK source wiring verification
  const speakingSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SpeakingChatView.tsx'), 'utf8');
  const menuSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TopSettingsMenu.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SettingsModal.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  const mainActivitySrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8'
  );
  const wakeServiceSrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/JarvisWakeForegroundService.java'),
    'utf8'
  );

  assert.ok(speakingSrc.includes('onToggleFloatingOrb') && speakingSrc.includes('Bg Orb: ON'));
  assert.ok(menuSrc.includes('onToggleFloatingOrb') && menuSrc.includes('Background Live Orb'));
  assert.ok(settingsSrc.includes('Background Live Orb') && settingsSrc.includes('Toggle Background Live Orb'));
  assert.ok(appSrc.includes('onToggleFloatingOrb') && appSrc.includes("ctrl === 'floating_orb_on'"));
  assert.ok(mainActivitySrc.includes('sp.getBoolean("floatingOrbEnabled", true)'));
  assert.ok(mainActivitySrc.includes('public boolean isWakeFloatingOrbEnabled()'));
  assert.ok(mainActivitySrc.includes('notifyFloatingOrbControlFromService'));
  assert.ok(wakeServiceSrc.includes('norm.contains("live orb band")') && wakeServiceSrc.includes('norm.contains("live orb on")'));
});

test('46. Vedic Astrologer & Accurate Janam Kundli: Lahiri astronomical math, Dasha/Gochar, inline parser, AI route & UI wiring', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { calculateVedicKundli } = await import('../src/utils/vedicAstrology');
  const { astrologyManager } = await import('../src/modules/AstrologyManager');

  // 1. Astronomical calculation accuracy check: 1998-08-15 06:30 IST Jaipur (26.9124N, 75.7873E)
  const chart = calculateVedicKundli(
    {
      name: 'Mohit',
      gender: 'male',
      birthDate: '1998-08-15',
      birthTime: '06:30',
      placeName: 'Jaipur, Rajasthan',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneOffsetHours: 5.5,
    },
    new Date('2026-12-13T12:00:00Z')
  );

  assert.equal(chart.lagna.rashiName, 'Leo', 'Sunrise Jaipur on Aug 15 1998 ~06:30 IST must have Leo/Simha Lagna');
  assert.equal(chart.sunSign.english, 'Cancer', 'Sidereal Sun on Aug 15 1998 must be late Cancer/Karka');
  assert.equal(chart.moonSign.english, 'Taurus', 'Sidereal Moon on Aug 15 1998 06:30 IST must be early Taurus/Vrishabha');
  assert.equal(chart.birthNakshatra.name, 'Krittika');
  assert.equal(chart.birthNakshatra.pada, 2);
  assert.equal(chart.planets.length, 9, 'Must compute all 9 Navagrahas');
  assert.equal(chart.houses.length, 12, 'Must compute all 12 Bhavas');
  assert.equal(chart.mahadashas.length, 9, 'Must compute full 120-year Vimshottari Mahadasha cycle');
  assert.equal(chart.currentMahadasha?.lord, 'Rahu');
  assert.equal(chart.currentAntardasha?.lord, 'Saturn');
  assert.ok(chart.ayanamshaDeg > 23.8 && chart.ayanamshaDeg < 23.9, 'Lahiri 1998 Ayanamsha ~23.84 deg');
  assert.ok(chart.gocharToday.length >= 6, 'Must compute live Gochar transits');

  // 2. Inline birth parsing & profile persistence
  const parsed = astrologyManager.parseInlineBirthDetails(
    'Meri kundli banao 15 August 1998 subah 6:30 baje Jaipur',
    'Mohit'
  );
  assert.ok(parsed);
  assert.equal(parsed?.birthDate, '1998-08-15');
  assert.equal(parsed?.birthTime, '06:30');
  assert.match(parsed?.placeName || '', /Jaipur/i);

  localStorage.removeItem('jarvis_kundli_profiles_v1');
  localStorage.removeItem('jarvis_kundli_active_profile_v1');

  // 3. Open studio intent without profile opens AstrologerModal directly
  const openStudioRes = await aiManager.processCommand('Astrologer kholo');
  assert.equal(openStudioRes.structuredAction?.action, 'open_astrologer');
  assert.equal(Boolean(openStudioRes.structuredAction?.alreadyExecuted), false);

  // 4. Ask "mere aage kya hoga" without saved profile -> prompts for birth details & opens modal
  const missingProfileRes = await aiManager.processCommand('Mere aage kya hoga?');
  assert.equal(missingProfileRes.structuredAction?.action, 'open_astrologer');
  assert.equal(Boolean(missingProfileRes.structuredAction?.alreadyExecuted), false);
  assert.match(missingProfileRes.spokenResponse, /Birth Date|Birth Time/i);

  // 5. Inline Kundli creation + prediction (offline deterministic fallback check)
  const prevOnLine = navigator.onLine;
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    const createRes = await aiManager.processCommand(
      'Meri kundli banao 15 August 1998 subah 6:30 baje Jaipur aur aage kya hoga batao',
      [],
      'Mohit'
    );
    assert.equal(createRes.structuredAction?.action, 'open_astrologer');
    assert.equal(createRes.structuredAction?.alreadyExecuted, true);
    assert.match(createRes.spokenResponse, /Leo|Krittika|Rahu/i);
    assert.ok(astrologyManager.getActiveProfile()?.birthDate === '1998-08-15');

    // Follow-up future question uses saved profile automatically
    const futureRes = await aiManager.processCommand('Mere aage kya hoga?', [], 'Mohit');
    assert.equal(futureRes.structuredAction?.action, 'open_astrologer');
    assert.equal(futureRes.structuredAction?.alreadyExecuted, true);
    assert.match(futureRes.displayText, /Current Dasha|Aage 6 Mahine/i);

    // Informational question must NOT be hijacked into Astrologer studio
    const infoRes = await aiManager.processCommand('What is astrology?');
    assert.notEqual(infoRes.structuredAction?.action, 'open_astrologer');
  } finally {
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
    localStorage.removeItem('jarvis_kundli_profiles_v1');
    localStorage.removeItem('jarvis_kundli_active_profile_v1');
  }

  // 6. Server, UI & App wiring verification
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AstrologerModal.tsx'), 'utf8');
  const menuSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TopSettingsMenu.tsx'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ChatView.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');

  assert.ok(serverSrc.includes("app.post('/api/jarvis/astrology/predict'"));
  assert.ok(modalSrc.includes('North Indian Vedic Kundli Chart') && modalSrc.includes('120-Year Vimshottari Mahadasha'));
  assert.ok(menuSrc.includes('Kundli &amp; Astrologer') && menuSrc.includes('onOpenAstrologer'));
  assert.ok(chatSrc.includes("action.action === 'open_astrologer'") && chatSrc.includes('Open Kundli'));
  assert.ok(appSrc.includes('<AstrologerModal') && appSrc.includes("action.action === 'open_astrologer'"));
});

test('Voice TTS guards: HTML 200 auth gate never crashes JSON parse or becomes fake 404, relative 502 never cascades to remote 404, and Speak resets cooldown', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { isAuthGateUrlOrBody, probeServerHealth } = await import('../src/utils/apiOrigin');

  assert.equal(isAuthGateUrlOrBody('https://example.com/_aistudio-iframe'), true);
  assert.equal(isAuthGateUrlOrBody('https://example.com', '<script src="/_aistudio-iframe.js"></script>'), true);
  assert.equal(isAuthGateUrlOrBody('https://example.com/api/health', '{"ok":true}'), false);

  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevBridge = (window as any).JarvisAndroid;
  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    (window as any).JarvisAndroid = undefined;

    // 1. HTML 200 auth gate on /api/health classifies as 'auth', not 'not_found'
    globalThis.fetch = (async () =>
      new Response('<html><script src="/_aistudio-iframe.js"></script></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })) as any;
    const htmlAuthProbe = await probeServerHealth('https://ais-pre-example.run.app');
    assert.equal(htmlAuthProbe.ok, false);
    assert.equal(htmlAuthProbe.errorType, 'auth');

    // 2. Relative /api/jarvis/tts returning 502 twice must NOT cascade to remote ais-pre URL and overwrite with 404
    (voiceManager as any).ttsAudioCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.markNeuralTtsAvailable();
    const ttsUrls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      const url = typeof input === 'string' ? input : input?.url || String(input);
      ttsUrls.push(url);
      if (url.includes('ais-pre-')) {
        return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
      }
      return new Response(
        JSON.stringify({ errorType: 'server', error: 'Primary backend temporary 502.' }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const failedTts = await (voiceManager as any).fetchNeuralAudio(
      'Checking same origin 502 non-cascade.',
      { id: 'jarvis-default', type: 'jarvis' },
      18500
    );
    assert.equal(failedTts, null);
    assert.equal(
      ttsUrls.some((u) => u.includes('ais-pre-')),
      false,
      `Relative 502 must not cascade to ais-pre 404: ${ttsUrls.join(', ')}`
    );
    assert.match(voiceManager.getEngineStatus().engineNotice || '', /Primary backend temporary 502/i);

    // 3. Verify ChatView Speak button clears Neural TTS cooldown & App clears stale voice banners
    const chatViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ChatView.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const mainActivitySrc = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
      'utf8'
    );
    assert.ok(chatViewSrc.includes('voiceManager.resetNeuralTtsState()'));
    assert.ok(appSrc.includes('lastVoiceBannerRef'));
    assert.ok(mainActivitySrc.includes('_aistudio-iframe'));
  } finally {
    voiceManager.markNeuralTtsAvailable();
    (window as any).JarvisAndroid = prevBridge;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('Android Google Login opens external Chrome browser instead of in-app WebView dialog and handles deep-link/poll', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const manifestSrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  const mainActivitySrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8'
  );
  const loginScreenSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/LoginScreen.tsx'),
    'utf8'
  );

  // 1. AndroidManifest queries Google Chrome and declares jarvis://oauth2redirect deep-link
  assert.ok(manifestSrc.includes('<package android:name="com.android.chrome" />'));
  assert.ok(manifestSrc.includes('android:scheme="jarvis" android:host="oauth2redirect"'));

  // 2. MainActivity exposes openUrlInChrome (no WebView in startNativeGoogleOAuth), startDirectInAppGoogleOAuth fallback, and active speakNativeTts
  const oauthSectionStart = mainActivitySrc.indexOf('public void startNativeGoogleOAuth');
  const oauthSectionEnd = mainActivitySrc.indexOf('public void startDirectInAppGoogleOAuth', oauthSectionStart);
  const oauthSection = mainActivitySrc.slice(oauthSectionStart, oauthSectionEnd);
  assert.ok(mainActivitySrc.includes('public boolean openUrlInChrome('));
  assert.ok(mainActivitySrc.includes('"com.android.chrome"'));
  assert.ok(oauthSection.includes('launchExternalChromeUrl'));
  assert.equal(oauthSection.includes('new WebView('), false);
  assert.ok(mainActivitySrc.includes('public void startDirectInAppGoogleOAuth('));
  const nativeTtsStart = mainActivitySrc.indexOf('public boolean speakNativeTts(');
  const nativeTtsEnd = mainActivitySrc.indexOf('private boolean speakNativeTtsDisabledInternal(', nativeTtsStart);
  assert.ok(mainActivitySrc.slice(nativeTtsStart, nativeTtsEnd).includes('speakNativeTtsDisabledInternal'));

  // 3. LoginScreen exposes Chrome copy, Cancel Sign-In, Direct No-Server Login, and APK Server URL Setup
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(loginScreenSrc.includes('Continue with Google in Chrome'));
  assert.ok(loginScreenSrc.includes('Cancel Sign-In'));
  assert.ok(loginScreenSrc.includes('Direct Google Login (No Server Required)'));
  assert.ok(loginScreenSrc.includes('Server URL Setup'));
  assert.ok(serverSrc.includes("if (idToken) params.set('idToken', idToken);"));

  // 4. AuthManager launches Chrome immediately even on auth-gated preview server and reads intent:// tokens directly
  const { authManager, isAndroidNativeEnvironment } = await import('../src/modules/AuthManager');
  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevBridge = (window as any).JarvisAndroid;
  const prevCompleteTokens = (authManager as any).completeFirebaseSignInWithTokens;
  const openedChromeUrls: string[] = [];
  const receivedTokens: Array<{ idToken?: string; accessToken?: string }> = [];
  let inAppDialogCalled = false;

  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    (window as any).JarvisAndroid = {
      openUrlInChrome: (url: string) => {
        openedChromeUrls.push(url);
        return true;
      },
      startNativeGoogleOAuth: () => {
        inAppDialogCalled = true;
      },
    };
    assert.equal(isAndroidNativeEnvironment(), true);

    // 4a. Even if APK fetch sees AI Studio Auth Gate on mobile-poll, Chrome still launches and accepts deep-link tokens
    globalThis.fetch = (async () =>
      new Response('<html><script src="/_aistudio-iframe.js"></script></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })) as any;
    (authManager as any).completeFirebaseSignInWithTokens = async (tokens: any) => {
      receivedTokens.push(tokens);
      return { uid: 'u_chrome_1', email: 'test@example.com' } as any;
    };

    const signInChromePromise = authManager.signInWithGoogle();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(openedChromeUrls.length, 1);
    assert.match(openedChromeUrls[0], /\/api\/auth\/google\/mobile-login\?attemptId=oauth_/);
    assert.equal(inAppDialogCalled, false);

    const attemptMatch = openedChromeUrls[0].match(/attemptId=(oauth_[^&]+)/);
    const attemptId = attemptMatch ? decodeURIComponent(attemptMatch[1]) : '';
    window.dispatchEvent(
      new CustomEvent('jarvis-oauth-redirect', {
        detail: {
          callbackUrl: `jarvis://oauth2redirect?status=completed&attemptId=${encodeURIComponent(attemptId)}&idToken=hdr.pay.sig&accessToken=ya29.tok`,
        },
      })
    );
    const signedUser = await signInChromePromise;
    assert.equal((signedUser as any).uid, 'u_chrome_1');
    assert.equal(receivedTokens.length, 1);
    assert.equal(receivedTokens[0].idToken, 'hdr.pay.sig');
    assert.equal(receivedTokens[0].accessToken, 'ya29.tok');

    // 4b. Cancelling Chrome sign-in via jarvis://oauth2redirect?error=cancelled rejects cleanly
    const signInCancelPromise = authManager.signInWithGoogle();
    await new Promise((r) => setTimeout(r, 25));
    window.dispatchEvent(
      new CustomEvent('jarvis-oauth-redirect', {
        detail: { callbackUrl: 'jarvis://oauth2redirect?error=cancelled' },
      })
    );
    await assert.rejects(() => signInCancelPromise, /cancel/i);

    // 4c. Server immediately invokes returnToJarvisApp via window.location.replace (no setTimeout gesture loss)
    assert.ok(serverSrc.includes('window.location.replace(intentUrl)'));
    assert.ok(serverSrc.includes('fallback=direct'));
    assert.equal(serverSrc.includes('setTimeout(() => {\n        returnToJarvisApp'), false);

    // 4d. MainActivity flushes pendingOAuthRedirectUrl on resume with ACK guard and detects disallowed_useragent in Direct OAuth
    assert.ok(mainActivitySrc.includes('pendingOAuthUrlOnResume'));
    assert.ok(mainActivitySrc.includes('__JARVIS_OAUTH_ACK__'));
    assert.ok(mainActivitySrc.includes('__JARVIS_PENDING_OAUTH_URL__'));
    assert.ok(mainActivitySrc.includes('disallowed_useragent'));

    // 4e. LoginScreen places Continue with Google in Chrome before Start JARVIS (Bina Website Link ke)
    const chromeBtnIdx = loginScreenSrc.indexOf("'Continue with Google in Chrome'");
    const offlineBtnIdx = loginScreenSrc.indexOf('<span>Start JARVIS (Bina Website Link ke)</span>');
    assert.ok(chromeBtnIdx > 0 && offlineBtnIdx > chromeBtnIdx, 'Google Chrome Sign-In button must come before offline mode button');

    // 4f. AuthManager consumes pending native redirect on jarvis-native-resume without waiting for timeout
    let consumedUrl = '';
    (window as any).JarvisAndroid = {
      openUrlInChrome: (url: string) => {
        openedChromeUrls.push(url);
        return true;
      },
      consumePendingOAuthRedirect: () => {
        const val = consumedUrl;
        consumedUrl = '';
        return val;
      },
    };
    const signInResumePromise = authManager.signInWithGoogle();
    await new Promise((r) => setTimeout(r, 25));
    const lastOpened = openedChromeUrls[openedChromeUrls.length - 1];
    const resumeAttemptMatch = lastOpened.match(/attemptId=(oauth_[^&]+)/);
    const resumeAttemptId = resumeAttemptMatch ? decodeURIComponent(resumeAttemptMatch[1]) : '';
    consumedUrl = `jarvis://oauth2redirect?status=completed&attemptId=${encodeURIComponent(resumeAttemptId)}&idToken=hdr2.pay2.sig2&accessToken=ya29.resume`;
    window.dispatchEvent(new CustomEvent('jarvis-native-resume', { detail: {} }));
    const resumeUser = await signInResumePromise;
    assert.equal((resumeUser as any).uid, 'u_chrome_1');
    assert.equal(receivedTokens[receivedTokens.length - 1].idToken, 'hdr2.pay2.sig2');
  } finally {
    authManager.cancelPendingGoogleSignIn();
    (authManager as any).completeFirebaseSignInWithTokens = prevCompleteTokens;
    (window as any).JarvisAndroid = prevBridge;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('Auth-Gate Neural TTS cooldown prevents repeated automatic-speak blocks and opt-in Phone Voice Backup speaks cleanly', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { probeServerHealth } = await import('../src/utils/apiOrigin');

  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  const prevBridge = (window as any).JarvisAndroid;
  const prevSpeechSynth = (window as any).speechSynthesis;
  const prevUtterance = (globalThis as any).SpeechSynthesisUtterance;
  const prevAllowOffline = voiceManager.getAllowOfflineDeviceFallback();
  const prevSysVoice = voiceManager.getSelectedSystemVoiceURI();

  let fetchCount = 0;
  let nativeTtsCalls = 0;
  let browserSynthCalls = 0;

  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    (voiceManager as any).ttsAudioCache?.clear?.();
    (voiceManager as any).ttsPendingPromises?.clear?.();
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setVoiceProfile('jarvis-default');

    // 1. Auth-gated server health probe explains public HTTPS hosting requirement clearly
    globalThis.fetch = (async () =>
      new Response('<html><script src="/_aistudio-iframe.js"></script></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })) as any;

    const health = await probeServerHealth('https://ais-pre-example.run.app');
    assert.equal(health.ok, false);
    assert.equal(health.errorType, 'auth');
    assert.match(health.reason, /Auth Gate|302|public HTTPS|Phone Voice/i);

    // 2. Auth-gated /api/jarvis/tts sets 15s cooldown so immediate second automatic chunk does not re-hammer blocked URL
    voiceManager.setAllowOfflineDeviceFallback(false);
    voiceManager.resetNeuralTtsState();
    (window as any).JarvisAndroid = undefined;
    (window as any).speechSynthesis = {
      paused: false,
      speaking: false,
      pending: false,
      getVoices: () => [],
      resume: () => {},
      cancel: () => {},
      speak: () => {
        browserSynthCalls += 1;
      },
    };
    (globalThis as any).SpeechSynthesisUtterance = class MockUtt {
      text = '';
      lang = 'en-IN';
      pitch = 1;
      rate = 1;
      volume = 1;
      onend: any;
      onerror: any;
      constructor(t: string) {
        this.text = t;
      }
    };

    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response('<html><script src="/_aistudio-iframe.js"></script></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as any;

    await voiceManager.speak('Pehli automatic line.');
    const fetchesAfterFirst = fetchCount;
    assert.equal(fetchesAfterFirst, 1);
    assert.ok((voiceManager as any).neuralTtsUnavailableUntil > Date.now() + 5000);
    assert.equal(browserSynthCalls, 0, 'Default mode never falls back silently to browser TTS');

    await voiceManager.speak('Doosri automatic line.');
    assert.equal(fetchCount, fetchesAfterFirst, 'Cooldown must skip redundant auth-gated fetches on next automatic chunk');

    // 3. Explicit opt-in Phone Voice Backup speaks via Browser SpeechSynthesis when Neural TTS is Auth Blocked
    voiceManager.setAllowOfflineDeviceFallback(true);
    (window as any).speechSynthesis.speak = (utt: any) => {
      browserSynthCalls += 1;
      setTimeout(() => utt.onend?.(), 5);
    };
    await voiceManager.speak('Ab phone voice backup ON hai.');
    assert.equal(browserSynthCalls, 1);

    // 4. Inside Android APK, opt-in Phone Voice Backup uses JarvisAndroid.speakNativeTts cleanly
    (window as any).JarvisAndroid = {
      speakNativeTts: () => {
        nativeTtsCalls += 1;
        setTimeout(() => window.dispatchEvent(new CustomEvent('jarvis-native-tts-end')), 5);
        return true;
      },
      stopNativeTts: () => {},
      setJsVoiceSpeaking: () => {},
      unmuteMusicForTts: () => {},
    };
    await voiceManager.speak('APK me phone native voice chalegi.');
    assert.equal(nativeTtsCalls, 1);

    // 5. resetNeuralTtsState() clears cooldown immediately for manual Speak / Save & Test
    voiceManager.resetNeuralTtsState();
    assert.equal((voiceManager as any).neuralTtsUnavailableUntil, 0);

    // 6. Verify Phone Voice UI controls are removed per user request and Retry Voice is available
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const settingsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SettingsModal.tsx'), 'utf8');
    assert.equal(appSrc.includes('Use Phone Voice'), false);
    assert.ok(appSrc.includes('Retry Voice'));
    assert.equal(settingsSrc.includes('Phone / Offline Voice Backup'), false);
    assert.equal(settingsSrc.includes('Enable Phone Voice'), false);
  } finally {
    voiceManager.stop();
    voiceManager.setAllowOfflineDeviceFallback(prevAllowOffline);
    voiceManager.setSelectedSystemVoiceURI(prevSysVoice);
    voiceManager.resetNeuralTtsState();
    (window as any).JarvisAndroid = prevBridge;
    (window as any).speechSynthesis = prevSpeechSynth;
    (globalThis as any).SpeechSynthesisUtterance = prevUtterance;
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});

test('Phase 33: Eliminate insta/battery/game-mode intent hijacks, enforce zero fake FPS work, deep thinking routing & app install guide/export', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { commandManager } = await import('../src/modules/CommandManager');
  const { aiManager } = await import('../src/modules/AIManager');
  const { dynamicFeatureManager } = await import('../src/modules/DynamicFeatureManager');
  const { terminalManager } = await import('../src/modules/TerminalManager');

  // 1. Substring regression audit: no unanchored .includes('insta') in src/modules or server.ts
  const filesToAudit = [
    'src/modules/CommandManager.ts',
    'src/modules/UniversalActionEngine.ts',
    'src/modules/AIManager.ts',
    'server.ts',
  ];
  for (const rel of filesToAudit) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(
      /\.includes\(\s*['"]insta['"]\s*\)/.test(content),
      false,
      `${rel} must never use raw .includes('insta') because "install" contains "insta"`
    );
  }

  // 2. "Install kese Karu is app ko" must NEVER parse to Instagram or launch generic apps
  const installParse = commandManager.parseNaturalCommand('Install kese Karu is app ko');
  assert.notEqual(installParse.app, 'Instagram');
  assert.equal(installParse.action, 'none');

  // 3. Long compound terminal + FPS + battery performance + install prompt must NOT match Game Mode, Battery Status, or generic open app
  const compoundPrompt =
    'Tum terminal kholo aur terminal Mein yah bnao jisse ki 20 MS Wale Bhi MI player ko 40 MS mil jaaye FPS ko increase karna hai aur battery performance dilana Hai aur isko install Karne Ka Tarika batao';
  const compoundParse = commandManager.parseNaturalCommand(compoundPrompt);
  assert.equal(compoundParse.action, 'none');

  // Verify genuine offline/fallback self-coding for BGMI FPS has ZERO fake work & includes real install guide
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('offline', { status: 503 })) as any;

    const fpsBuildRes = await aiManager.processCommand(
      'Mere liye app banao jo real me bgmi fps ko inkrij kare or stable fps de koi bhi tarike se fake work na kare',
      [],
      'Mohit'
    );
    assert.ok(fpsBuildRes.dynamicFeatureId, 'FPS build request must create a real interactive feature');
    const fpsFeat = dynamicFeatureManager.getById(fpsBuildRes.dynamicFeatureId!);
    assert.ok(fpsFeat);
    assert.ok(fpsFeat!.widgetHtml?.includes('requestAnimationFrame'), 'Must measure real browser frame rate via requestAnimationFrame');
    assert.equal(
      /thermal\s+throttle\s+bypass|cpu\s+priority\s+set\s+to\s+maximum/i.test(
        `${fpsFeat!.description} ${fpsFeat!.widgetHtml || ''} ${fpsBuildRes.displayText}`
      ),
      false,
      'Must NOT output fake hardware/thermal bypass claims'
    );
    assert.match(fpsBuildRes.displayText, /Install Kaise Karein|Download \.html|Add to Home screen/i);

    // Compound terminal build opens Terminal + logs preview + installs honest FPS toolkit + install guide
    let terminalOpenedCount = 0;
    const unsubTermOpen = terminalManager.onOpenRequest(() => {
      terminalOpenedCount += 1;
    });
    const termBuildRes = await aiManager.processCommand(compoundPrompt, [], 'Mohit');
    unsubTermOpen();
    assert.equal(termBuildRes.structuredAction?.action, 'open_terminal');
    assert.notEqual(termBuildRes.structuredAction?.screen, 'Battery');
    assert.notEqual(termBuildRes.structuredAction?.app, 'BGMI');
    assert.ok(termBuildRes.dynamicFeatureId);
    assert.ok(terminalOpenedCount >= 1);
    assert.equal(terminalManager.getLatestPreviewFeatureId(), termBuildRes.dynamicFeatureId);
    assert.match(termBuildRes.displayText, /Install Kaise Karein|Download \.html/i);

    // Follow-up: "Install kese Karu is app ko" returns clear install steps for latest built app (never Instagram!)
    const installHelpRes = await aiManager.processCommand('Install kese Karu is app ko', [], 'Mohit');
    assert.notEqual(installHelpRes.structuredAction?.app, 'Instagram');
    assert.match(installHelpRes.displayText, /App Install Guide/i);
    assert.match(installHelpRes.displayText, /Download \.html/i);
    assert.match(installHelpRes.displayText, /Add to Home screen|Capacitor|Android Studio/i);
  } finally {
    globalThis.fetch = prevFetch;
  }

  // 4. Server deep thinking & zero-fake prompts + UI Download .html export verification
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /function selectThinkingLevel[\s\S]*?sochkar\|advance[\s\S]*?ThinkingLevel\.HIGH/);
  assert.match(serverSrc, /STRICT ZERO FAKE WORK RULE/);
  assert.match(serverSrc, /selectThinkingLevel\(cleanReq, false\), 26000/);

  const widgetModalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/DynamicWidgetModal.tsx'), 'utf8');
  const chatViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ChatView.tsx'), 'utf8');
  assert.ok(widgetModalSrc.includes('downloadDynamicFeatureHtml'));
  assert.ok(widgetModalSrc.includes('Phone par Install Kaise Karein'));
  assert.ok(chatViewSrc.includes('downloadDynamicFeatureHtml'));
});

test('Phase 34: Zero-website APK startup, fast offline/public answers under Auth Gate & offline Photo Editor Studio', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { authManager } = await import('../src/modules/AuthManager');
  const { aiManager } = await import('../src/modules/AIManager');
  const {
    clearRemoteOriginBlocked,
    markRemoteOriginBlocked,
    shouldSkipBlockedRemoteOrigin,
  } = await import('../src/utils/apiOrigin');
  const {
    DEFAULT_PHOTO_EDIT_STATE,
    parseNaturalPhotoEditCommand,
  } = await import('../src/utils/photoEditorEngine');

  const prevFetch = globalThis.fetch;
  const prevBridge = (window as any).JarvisAndroid;
  const prevOnLine = navigator.onLine;
  const origSession = localStorage.getItem('jarvis_auth_session_v2');

  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    clearRemoteOriginBlocked();

    // 1. Instant website-free APK login works offline with zero network calls
    let networkCalledDuringLocalStart = false;
    globalThis.fetch = (async () => {
      networkCalledDuringLocalStart = true;
      return new Response('blocked', { status: 302 });
    }) as any;

    const localUser = authManager.continueWithoutWebsiteLogin('Mohit');
    assert.equal(networkCalledDuringLocalStart, false);
    assert.equal(localUser.authProvider, 'local');
    assert.equal(localUser.isLocalGuest, true);
    assert.equal(authManager.isAuthenticated(), true);

    // 2. Auth-gated default preview URL circuit-breaker activates inside native WebView APK
    (window as any).JarvisAndroid = { isNativeAndroid: true };
    markRemoteOriginBlocked('https://ais-pre-cvqodqapa7dn2jdepckq5c-177179059689.asia-southeast1.run.app');
    assert.equal(shouldSkipBlockedRemoteOrigin(), true);

    // 3. Instant 0ms math & unit conversion works without backend website
    const mathRes = await aiManager.processCommand('2500 ka 18% kitna hota hai', [], 'Mohit');
    assert.equal(mathRes.isError, undefined);
    assert.match(mathRes.displayText, /450/);

    const unitRes = await aiManager.processCommand('5 km in m', [], 'Mohit');
    assert.equal(unitRes.isError, undefined);
    assert.match(unitRes.displayText, /5000|5,000/);

    // 4. Wikipedia Knowledge fallback still works even when default ais-pre backend is Auth-Gated (HTTP 302)
    clearRemoteOriginBlocked();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('en.wikipedia.org/w/api.php')) {
        return new Response(
          JSON.stringify({
            query: { search: [{ title: 'Nikola Tesla' }] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('en.wikipedia.org/api/rest_v1/page/summary')) {
        return new Response(
          JSON.stringify({
            title: 'Nikola Tesla',
            extract: 'Nikola Tesla was an inventor and electrical engineer best known for alternating current.',
            content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Nikola_Tesla' } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/jarvis/chat')) {
        return new Response('<html><script src="/_aistudio-iframe.js"></script></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response('not found', { status: 404 });
    }) as any;

    const wikiRes = await aiManager.processCommand('Who is Nikola Tesla', [], 'Mohit');
    assert.equal(wikiRes.isError, undefined);
    assert.match(wikiRes.displayText, /Nikola Tesla|alternating current/i);

    // 5. Photo Editor natural-language Hinglish command parser + AIManager routing
    const parsedEdit = parseNaturalPhotoEditCommand(
      'black and white filter lagao aur brightness badhao, 1:1 crop aur rotate karo',
      DEFAULT_PHOTO_EDIT_STATE
    );
    assert.equal(parsedEdit.matched, true);
    assert.equal(parsedEdit.state.preset, 'noir');
    assert.ok(parsedEdit.state.adjustments.brightness > 0);
    assert.equal(parsedEdit.state.cropAspect, '1:1');
    assert.equal(parsedEdit.state.rotationDeg, 90);

    const openEditorRes = await aiManager.processCommand('Photo editor kholo', [], 'Mohit');
    assert.equal(openEditorRes.structuredAction?.action, 'open_photo_editor');

    const editAttachedRes = await aiManager.processCommand(
      'Is photo ko vintage filter me edit karo',
      [],
      'Mohit',
      { base64: 'ZmFrZQ==', mimeType: 'image/jpeg' }
    );
    assert.equal(editAttachedRes.structuredAction?.action, 'open_photo_editor');
    assert.match(editAttachedRes.structuredAction?.photoEditPrompt || '', /vintage/i);

    // 6. Verify UI + Android MediaStore bridge presence
    const loginSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/LoginScreen.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const mainJavaSrc = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
      'utf8'
    );
    assert.ok(loginSrc.includes('Start JARVIS (Bina Website Link ke)'));
    assert.ok(appSrc.includes('PhotoEditorModal'));
    assert.ok(mainJavaSrc.includes('saveEditedPhotoToGallery'));
  } finally {
    clearRemoteOriginBlocked();
    globalThis.fetch = prevFetch;
    (window as any).JarvisAndroid = prevBridge;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
    if (origSession !== null) {
      localStorage.setItem('jarvis_auth_session_v2', origSession);
    } else {
      localStorage.removeItem('jarvis_auth_session_v2');
    }
  }
});

test('Phase 35: Fast 0ms GST/discount/sqrt/unit answers, Hinglish weather/wiki shortcuts & Photo Studio Pro upgrades', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { aiManager } = await import('../src/modules/AIManager');
  const {
    computeAspectFittedCropRect,
    DEFAULT_PHOTO_EDIT_STATE,
    parseNaturalPhotoEditCommand,
    PHOTO_FILTER_PRESETS,
    renderEditedPhotoToCanvas,
  } = await import('../src/utils/photoEditorEngine');

  const prevFetch = globalThis.fetch;
  const prevOnLine = navigator.onLine;
  try {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    // 1. 0ms GST, Discount, Square Root, Square & Unit Matrix
    const gstRes = await aiManager.processCommand('1000 par 18% gst', [], 'Mohit');
    assert.match(gstRes.displayText, /180/);
    assert.match(gstRes.displayText, /1180/);

    const discRes = await aiManager.processCommand('1500 par 20% discount', [], 'Mohit');
    assert.match(discRes.displayText, /300/);
    assert.match(discRes.displayText, /1200/);

    const sqrtRes = await aiManager.processCommand('144 ka square root', [], 'Mohit');
    assert.match(sqrtRes.displayText, /12/);

    const sqRes = await aiManager.processCommand('12 ka square', [], 'Mohit');
    assert.match(sqRes.displayText, /144/);

    const feetRes = await aiManager.processCommand('10 feet in cm', [], 'Mohit');
    assert.match(feetRes.displayText, /304\.8/);

    // 2. "Mumbai weather" city extraction hits Open-Meteo directly even under 302 auth gate
    let geoSearchedCity = '';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('geocoding-api.open-meteo.com')) {
        geoSearchedCity = url;
        return new Response(
          JSON.stringify({ results: [{ name: 'Mumbai', admin1: 'Maharashtra', latitude: 19.076, longitude: 72.8777 }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.open-meteo.com/v1/forecast')) {
        return new Response(
          JSON.stringify({
            current: { temperature_2m: 31, apparent_temperature: 34, relative_humidity_2m: 68, weather_code: 1, wind_speed_10m: 12 },
            daily: { temperature_2m_max: [33], temperature_2m_min: [26], precipitation_probability_max: [10] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('<html><script src="/_aistudio-iframe.js"></script></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as any;

    const mumbaiWx = await aiManager.processCommand('Mumbai weather today', [], 'Mohit');
    assert.match(geoSearchedCity, /name=Mumbai/i);
    assert.match(mumbaiWx.displayText, /Mumbai, Maharashtra/);
    assert.match(mumbaiWx.displayText, /31°C/);

    // 3. Photo Studio Pro Engine: 12 presets, custom cropRect math, extended Hinglish parser, pixel canvas export
    assert.equal(PHOTO_FILTER_PRESETS.length, 12);
    const cropSquare = computeAspectFittedCropRect(1600, 900, '1:1');
    assert.ok(Math.abs(cropSquare.height - 1) < 0.01);
    assert.ok(cropSquare.width < 0.6);

    const parsedPro = parseNaturalPhotoEditCommand(
      'portrait filter lagao, sharpness badhao, shadows badhao, straighten 4, 3:4 crop aur fire sticker lagao',
      DEFAULT_PHOTO_EDIT_STATE
    );
    assert.equal(parsedPro.matched, true);
    assert.equal(parsedPro.state.preset, 'portrait');
    assert.ok(parsedPro.state.adjustments.sharpness >= 38);
    assert.ok(parsedPro.state.adjustments.shadows >= 32);
    assert.equal(parsedPro.state.straightenDeg, 4);
    assert.equal(parsedPro.state.cropAspect, '3:4');
    assert.ok(parsedPro.state.textLayers.some((l) => l.isSticker && l.text === '🔥'));

    // Verify renderEditedPhotoToCanvas handles splitCompareRatio cleanly on mock 2d context
    const drewOps: string[] = [];
    const mockCtx: any = {
      filter: 'none',
      globalCompositeOperation: 'source-over',
      fillStyle: '#000',
      strokeStyle: '#000',
      save: () => drewOps.push('save'),
      restore: () => drewOps.push('restore'),
      clearRect: () => drewOps.push('clearRect'),
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      drawImage: () => drewOps.push('drawImage'),
      beginPath: () => {},
      rect: () => {},
      clip: () => drewOps.push('clip'),
      fillRect: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      measureText: () => ({ width: 40 }),
      fillText: () => drewOps.push('fillText'),
      strokeText: () => {},
    };
    const mockCanvas: any = { width: 0, height: 0, getContext: () => mockCtx };
    const mockImg: any = { naturalWidth: 800, naturalHeight: 600 };
    const renderDims = renderEditedPhotoToCanvas(mockImg, parsedPro.state, mockCanvas, 800, {
      splitCompareRatio: 0.5,
    });
    assert.ok(renderDims.width > 0 && renderDims.height > 0);
    assert.ok(drewOps.includes('clip'), 'Split compare must clip original left region');
    assert.equal(drewOps.filter((op) => op === 'drawImage').length, 2, 'Split compare renders both edited and original');

    // 4. PhotoEditorModal Pro UI wiring checks
    const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PhotoEditorModal.tsx'), 'utf8');
    assert.ok(modalSrc.includes('SplitSquareHorizontal'), 'PhotoEditorModal must expose Before/After Split toggle');
    assert.ok(modalSrc.includes('Crop corner'), 'PhotoEditorModal must render 4 draggable crop corners');
    assert.ok(modalSrc.includes('Straighten'), 'PhotoEditorModal must render Straighten slider');
    assert.ok(modalSrc.includes('QUICK_STICKERS'), 'PhotoEditorModal must render emoji stickers');
    assert.ok(modalSrc.includes("'image/png'"), 'PhotoEditorModal must support PNG/JPG export switch');

    // 5. Restored LoginScreen default + Opt-In Phone Voice Backup (never auto-switches JARVIS voice)
    const { authManager } = await import('../src/modules/AuthManager');
    await authManager.signOut();
    assert.equal(authManager.wasExplicitlySignedOut(), true);
    assert.equal(authManager.getUser(), null, 'Signed-out user stays null so LoginScreen is shown');
    authManager.continueWithoutWebsiteLogin('Mohit');
    assert.equal(authManager.wasExplicitlySignedOut(), false);
    assert.ok(authManager.getUser(), 'Explicit Direct Mode still works when user clicks Start JARVIS');

    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const settingsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SettingsModal.tsx'), 'utf8');
    assert.ok(
      !appSrc.includes('isAndroidNativeEnvironment() && !authManager.wasExplicitlySignedOut()'),
      'APK startup must NOT auto-bypass LoginScreen'
    );
    assert.ok(
      appSrc.includes('jarvis_restore_original_voice_v1'),
      'Startup settings loader must restore original JARVIS voice if silently flipped'
    );
    assert.ok(settingsSrc.includes("'Direct Mode'"));

    // 6. Built-Game Install Guide & Command Precision (never launches game when asking how to install it)
    const { dynamicFeatureManager } = await import('../src/modules/DynamicFeatureManager');
    const dummyGame = dynamicFeatureManager.installFeature({
      name: 'Nitro Drift 3D Racing',
      description: '3D racing game built by JARVIS',
      userRequest: 'ek realistic racing game banao',
      triggers: ['racing game', 'nitro drift', 'game'],
      executionKind: 'interactive_widget',
      widgetHtml: '<!DOCTYPE html><html><body>Racing</body></html>',
      generatedTsCode: '// game',
      builtBy: 'offline-template',
    });
    try {
      const installGuideRes1 = await aiManager.processCommand(
        'mene game banwaya is game ko install karne ka tarika batao',
        [],
        'Mohit'
      );
      assert.equal(installGuideRes1.structuredAction?.element, 'install_guide');
      assert.ok(installGuideRes1.displayText?.includes('Game Install Guide'));
      assert.ok(installGuideRes1.displayText?.includes('Download .html'));

      const installGuideRes2 = await aiManager.processCommand(
        'isko phone me kaise install karu',
        [],
        'Mohit'
      );
      assert.equal(installGuideRes2.structuredAction?.element, 'install_guide');

      const launchBuiltGameRes = await aiManager.processCommand(
        'mera banaya hua game kholo',
        [],
        'Mohit'
      );
      assert.equal(launchBuiltGameRes.structuredAction?.action, 'launch_dynamic_feature');
      assert.equal(launchBuiltGameRes.dynamicFeatureId, dummyGame.id);
    } finally {
      dynamicFeatureManager.deleteFeature(dummyGame.id);
    }
  } finally {
    globalThis.fetch = prevFetch;
    Object.defineProperty(navigator, 'onLine', { value: prevOnLine, configurable: true });
  }
});


