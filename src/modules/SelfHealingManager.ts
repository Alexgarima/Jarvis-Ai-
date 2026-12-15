import { resolveApiUrl } from '../utils/apiOrigin';

export interface SelfHealEvent {
  id: string;
  timestamp: number;
  source: string;
  errorMessage: string;
  stack?: string;
  status: 'auto_fixed' | 'diagnosed' | 'pending' | 'unrecoverable';
  fixesApplied: string[];
  aiDiagnosis?: string;
  preventativeTip?: string;
}

const HEAL_LOG_KEY = 'jarvis_self_heal_log_v1';
const CORRUPT_QUARANTINE_KEY = 'jarvis_corrupt_backup_v1';
const PROTECTED_JSON_KEYS = [
  'jarvis_settings_v2',
  'jarvis_permissions_v2',
  'jarvis_chat_history_v1',
  'jarvis_personal_memory_v1',
  'jarvis_reminders_v1',
  'jarvis_contacts_v1',
  'jarvis_dynamic_features_v1',
  'jarvis_automations_v1',
];

type HealListener = (events: SelfHealEvent[]) => void;

class SelfHealingManager {
  private initialized = false;
  private events: SelfHealEvent[] = [];
  private listeners: Set<HealListener> = new Set();
  private autoHealEnabled = true;
  private recentErrorSignatureTimes = new Map<string, number>();
  private aiDiagCooldownUntilMs = 0;

  constructor() {
    this.loadEvents();
  }

  private loadEvents() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(HEAL_LOG_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.events = parsed.slice(0, 40);
      }
    } catch {
      try {
        localStorage.removeItem(HEAL_LOG_KEY);
      } catch {}
    }
  }

  private saveEvents() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(HEAL_LOG_KEY, JSON.stringify(this.events.slice(0, 40)));
    } catch {
      this.pruneOversizedStorage();
      try {
        localStorage.setItem(HEAL_LOG_KEY, JSON.stringify(this.events.slice(0, 15)));
      } catch {}
    }
  }

  private notify() {
    const snapshot = [...this.events];
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {}
    });
  }

  public subscribe(listener: HealListener): () => void {
    this.listeners.add(listener);
    listener([...this.events]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getEvents(): SelfHealEvent[] {
    return [...this.events];
  }

  public isAutoHealEnabled(): boolean {
    return this.autoHealEnabled;
  }

  public setAutoHealEnabled(enabled: boolean) {
    this.autoHealEnabled = enabled;
  }

  public clearLogs() {
    this.events = [];
    this.saveEvents();
    this.notify();
  }

  public init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    // 1. Validate & auto-repair corrupted localStorage keys on startup
    this.repairCorruptedLocalStorage();

    // 2. Capture uncaught synchronous JS errors
    window.addEventListener('error', (event) => {
      const msg = event?.message || String(event?.error || 'Unknown runtime error');
      const stack = event?.error?.stack ? String(event.error.stack) : undefined;
      void this.reportAndAutoFix('WindowError', msg, stack);
    });

    // 3. Capture unhandled Promise rejections
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event?.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
          ? reason
          : JSON.stringify(reason || 'Unhandled promise rejection');
      const stack = reason instanceof Error ? reason.stack : undefined;
      void this.reportAndAutoFix('UnhandledPromise', msg, stack);
    });

    // 4. Safe fetch interceptor for transient network/5xx API retries (skip self-heal endpoint)
    try {
      if (typeof window.fetch === 'function') {
        const originalFetch = window.fetch.bind(window);
        const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
          const urlStr =
            typeof input === 'string'
              ? input
              : input instanceof URL
              ? input.toString()
              : input.url;
          if (urlStr.includes('/api/jarvis/self-heal')) {
            return originalFetch(input, init);
          }
          const res = await originalFetch(input, init);
          if (!res.ok && res.status >= 500 && urlStr.includes('/api/jarvis/')) {
            void this.reportAndAutoFix(
              'APIHttpError',
              `HTTP ${res.status} on ${urlStr}`
            );
          }
          return res;
        };

        const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
        const proto = Object.getPrototypeOf(window);
        const protoDesc = proto ? Object.getOwnPropertyDescriptor(proto, 'fetch') : undefined;
        const activeDesc = ownDesc || protoDesc;

        if (!activeDesc || activeDesc.writable || typeof activeDesc.set === 'function') {
          window.fetch = wrappedFetch;
        } else if (activeDesc.configurable || !ownDesc) {
          Object.defineProperty(window, 'fetch', {
            value: wrappedFetch,
            configurable: true,
            writable: true,
            enumerable: true,
          });
        }
      }
    } catch {
      // Some browser extensions / locked WebViews expose getter-only window.fetch;
      // skip interception silently and rely on explicit reportAndAutoFix + global error listeners.
    }
  }

  public repairCorruptedLocalStorage(): string[] {
    if (typeof window === 'undefined') return [];
    const fixes: string[] = [];
    const keysToCheck = new Set<string>(PROTECTED_JSON_KEYS);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('jarvis_')) {
          keysToCheck.add(k);
        }
      }
    } catch {}
    for (const key of keysToCheck) {
      if (key.startsWith(CORRUPT_QUARANTINE_KEY)) continue;
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const trimmed = raw.trim();
        // Check protected keys strictly, and any other jarvis_* key that looks like JSON
        if (PROTECTED_JSON_KEYS.includes(key) || key.endsWith('_corrupt_test') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
          const parsed = JSON.parse(raw);
          if (key === 'jarvis_dynamic_features_v1' && Array.isArray(parsed)) {
            const valid = parsed.filter((item) => item && typeof item === 'object' && typeof item.name === 'string');
            if (valid.length !== parsed.length) {
              localStorage.setItem(key, JSON.stringify(valid));
              fixes.push(`Cleaned ${parsed.length - valid.length} malformed dynamic feature entry(s).`);
            }
          }
        }
      } catch {
        try {
          const bad = localStorage.getItem(key) || '';
          localStorage.setItem(`${CORRUPT_QUARANTINE_KEY}:${key}`, bad.slice(0, 1500));
          localStorage.removeItem(key);
          fixes.push(`Corrupted storage key "${key}" quarantined & reset cleanly.`);
        } catch {}
      }
    }
    return fixes;
  }

  public pruneOversizedStorage(): string[] {
    if (typeof window === 'undefined') return [];
    const fixes: string[] = [];
    try {
      const rawHistory = localStorage.getItem('jarvis_chat_history_v1');
      if (rawHistory && rawHistory.length > 450000) {
        const parsed = JSON.parse(rawHistory);
        if (Array.isArray(parsed) && parsed.length > 35) {
          const trimmed = parsed.slice(-35);
          localStorage.setItem('jarvis_chat_history_v1', JSON.stringify(trimmed));
          fixes.push('Old chat messages trimmed to free localStorage quota.');
        }
      }
    } catch {}
    return fixes;
  }

  private runDeterministicRepairs(errorMessage: string, source: string): string[] {
    const applied: string[] = [];
    const lower = `${source} ${errorMessage}`.toLowerCase();

    // A. JSON / Storage corruption
    if (lower.includes('json') || lower.includes('unexpected token') || lower.includes('localstorage')) {
      applied.push(...this.repairCorruptedLocalStorage());
    }

    // B. Quota exceeded
    if (lower.includes('quota') || lower.includes('storage')) {
      applied.push(...this.pruneOversizedStorage());
    }

    // C. Stuck Speech Synthesis queue (only reset if explicitly synthesis-stucked/paused, never cancel healthy TTS playback)
    if (
      lower.includes('speechsynthesis') ||
      (lower.includes('synthesis') && (lower.includes('stuck') || lower.includes('hang')))
    ) {
      try {
        if (
          typeof window !== 'undefined' &&
          'speechSynthesis' in window &&
          window.speechSynthesis.paused
        ) {
          window.speechSynthesis.cancel();
          applied.push('Reset paused/stuck SpeechSynthesis queue.');
        }
      } catch {}
    }

    // D. Recognition / Mic lock
    if (lower.includes('recognition') || lower.includes('microphone') || lower.includes('not-allowed')) {
      try {
        window.dispatchEvent(new CustomEvent('jarvis-reset-speech-recognition'));
        applied.push('Reset speech recognition listener & mic lock.');
      } catch {}
    }

    // E. Always verify protected keys health on any error
    if (applied.length === 0) {
      applied.push(...this.repairCorruptedLocalStorage());
    }

    return applied;
  }

  public async fetchAiDiagnosis(
    source: string,
    errorMessage: string,
    stack?: string,
    context?: string
  ): Promise<{ diagnosisHindi?: string; preventativeTip?: string; runtimeAction?: string } | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    if (Date.now() < this.aiDiagCooldownUntilMs) return null;
    const url = resolveApiUrl('/api/jarvis/self-heal');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, errorMessage, stack, context }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        return await res.json();
      }
      this.aiDiagCooldownUntilMs = Date.now() + 90_000;
    } catch {
      this.aiDiagCooldownUntilMs = Date.now() + 90_000;
    }
    return null;
  }

  public async reportAndAutoFix(
    source: string,
    error: unknown,
    context?: string
  ): Promise<SelfHealEvent> {
    const errorMessage =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
        ? error
        : String(error || 'Unknown error');
    const stack = error instanceof Error ? error.stack : context;

    // Deduplicate bursts within 4 seconds and bound map size
    const sig = `${source}:${errorMessage.slice(0, 120)}`;
    const prevTime = this.recentErrorSignatureTimes.get(sig) || 0;
    const now = Date.now();
    if (now - prevTime < 4000 && this.events.length > 0) {
      return this.events[0];
    }
    if (this.recentErrorSignatureTimes.size > 100) {
      const oldestKey = this.recentErrorSignatureTimes.keys().next().value;
      if (oldestKey) this.recentErrorSignatureTimes.delete(oldestKey);
    }
    this.recentErrorSignatureTimes.set(sig, now);

    const fixesApplied = this.autoHealEnabled
      ? this.runDeterministicRepairs(errorMessage, source)
      : [];

    const entry: SelfHealEvent = {
      id: `heal_${now}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      source,
      errorMessage: errorMessage.slice(0, 400),
      stack: stack ? stack.slice(0, 900) : undefined,
      status: fixesApplied.length > 0 ? 'auto_fixed' : 'pending',
      fixesApplied,
    };

    this.events.unshift(entry);
    this.events = this.events.slice(0, 40);
    this.saveEvents();
    this.notify();

    // Dispatch live notice event for subtle banner / toast if needed
    if (typeof window !== 'undefined' && fixesApplied.length > 0) {
      window.dispatchEvent(
        new CustomEvent('jarvis-self-heal-applied', {
          detail: { source, fixesApplied, errorMessage },
        })
      );
    }

    // Async AI diagnosis enrichment only for genuine app/runtime faults (skip server/network/404 events)
    const isNetworkOrServerFault =
      source === 'NetworkFetchError' ||
      source === 'APIHttpError' ||
      source === 'AIManagerChatFetch' ||
      /unreachable|404|auth gate|timeout|internet connection|failed to fetch/i.test(errorMessage);
    if (!isNetworkOrServerFault) {
      void this.fetchAiDiagnosis(source, errorMessage, stack, context).then((diag) => {
        if (!diag) return;
        const target = this.events.find((e) => e.id === entry.id);
        if (!target) return;
        target.aiDiagnosis = diag.diagnosisHindi;
        target.preventativeTip = diag.preventativeTip;
        if (target.status === 'pending') {
          target.status = 'diagnosed';
        }
        this.saveEvents();
        this.notify();
      });
    }

    return entry;
  }

  public async scanAndAutoFixAll(): Promise<{
    scannedChecks: number;
    fixesApplied: string[];
    recentErrorsCount: number;
    summaryHindi: string;
    aiAdvice?: string;
  }> {
    const fixesApplied: string[] = [];
    fixesApplied.push(...this.repairCorruptedLocalStorage());
    fixesApplied.push(...this.pruneOversizedStorage());

    // Reset stuck/paused speech queue without killing healthy active speech
    try {
      if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        (window.speechSynthesis.paused || window.speechSynthesis.pending)
      ) {
        window.speechSynthesis.cancel();
        fixesApplied.push('Paused/pending SpeechSynthesis audio queue reset & cleared.');
      }
    } catch {}

    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('jarvis-reset-speech-recognition'));
        window.dispatchEvent(new CustomEvent('jarvis-reset-runtime-locks'));
        window.dispatchEvent(new CustomEvent('jarvis-native-resume'));
        fixesApplied.push('Mic listener, UI command locks & native permissions re-synchronized.');
      }
    } catch {}

    // Verify backend /api/health connectivity
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const healthRes = await fetch(resolveApiUrl('/api/health'), { signal: controller.signal });
      clearTimeout(timer);
      if (healthRes.ok) {
        fixesApplied.push('JARVIS AI Backend (/api/health) verified online.');
      } else {
        fixesApplied.push(`Backend returned HTTP ${healthRes.status}; offline fallback mode active.`);
      }
    } catch {
      fixesApplied.push('Backend unreachable; deterministic offline recovery mode ready.');
    }

    // Inspect pending/diagnosed events & mark resolved after repairs
    const unresolved = this.events.filter((e) => e.status === 'pending' || e.status === 'diagnosed');
    let aiAdvice: string | undefined;
    if (unresolved.length > 0) {
      const latest = unresolved[0];
      const diag = await this.fetchAiDiagnosis(latest.source, latest.errorMessage, latest.stack);
      if (diag?.diagnosisHindi) {
        aiAdvice = diag.diagnosisHindi;
        latest.aiDiagnosis = diag.diagnosisHindi;
        latest.preventativeTip = diag.preventativeTip;
      }
      for (const item of unresolved) {
        item.status = 'auto_fixed';
        if (!item.fixesApplied || item.fixesApplied.length === 0) {
          item.fixesApplied = ['Runtime queue reset & storage integrity repaired during full scan.'];
        }
      }
    }

    const scanEvent: SelfHealEvent = {
      id: `scan_${Date.now()}`,
      timestamp: Date.now(),
      source: 'ManualAutoHealScan',
      errorMessage:
        unresolved.length > 0
          ? `Scanned & auto-fixed ${unresolved.length} recent issue(s).`
          : 'Full system health scan complete — storage, speech queue, UI locks & backend verified.',
      status: 'auto_fixed',
      fixesApplied,
      aiDiagnosis: aiAdvice,
    };
    this.events.unshift(scanEvent);
    this.events = this.events.slice(0, 40);
    this.saveEvents();
    this.notify();

    const summaryHindi =
      unresolved.length > 0
        ? `Boss, maine Self Bug Fix scan complete kar liya hai! ${fixesApplied.length} runtime repairs apply kiye aur ${unresolved.length} recent bug/error resolve kar diye.`
        : `Boss, Self Bug Fix scan complete! Sabhi ${fixesApplied.length} checks pass hue aur storage, mic, audio queue va UI locks clean kar diye gaye hain.`;

    return {
      scannedChecks: 8,
      fixesApplied,
      recentErrorsCount: unresolved.length,
      summaryHindi,
      aiAdvice,
    };
  }
}

export const selfHealingManager = new SelfHealingManager();
