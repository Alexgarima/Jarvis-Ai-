import { ConnectionModeState, OfflineModePreference } from '../types/jarvis';
import { personalMemoryManager } from './PersonalMemoryManager';
import { reminderManager } from './ReminderManager';

function safeEvalArithmetic(expr: string): number | null {
  const cleaned = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  if (!/^[0-9+\-*/().%]+$/.test(cleaned) || cleaned.length > 64) return null;
  let idx = 0;
  const parseExpr = (): number => {
    let left = parseTerm();
    while (idx < cleaned.length && (cleaned[idx] === '+' || cleaned[idx] === '-')) {
      const op = cleaned[idx++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };
  const parseTerm = (): number => {
    let left = parseFactor();
    while (idx < cleaned.length && (cleaned[idx] === '*' || cleaned[idx] === '/' || cleaned[idx] === '%')) {
      const op = cleaned[idx++];
      const right = parseFactor();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('div0');
        left /= right;
      } else {
        left %= right;
      }
    }
    return left;
  };
  const parseFactor = (): number => {
    if (cleaned[idx] === '+') {
      idx++;
      return parseFactor();
    }
    if (cleaned[idx] === '-') {
      idx++;
      return -parseFactor();
    }
    if (cleaned[idx] === '(') {
      idx++;
      const val = parseExpr();
      if (cleaned[idx] !== ')') throw new Error('paren');
      idx++;
      return val;
    }
    const start = idx;
    while (idx < cleaned.length && /[0-9.]/.test(cleaned[idx])) idx++;
    if (start === idx) throw new Error('num');
    const n = Number(cleaned.slice(start, idx));
    if (!Number.isFinite(n)) throw new Error('nan');
    return n;
  };
  try {
    const val = parseExpr();
    if (idx !== cleaned.length || !Number.isFinite(val)) return null;
    return Math.round(val * 10000) / 10000;
  } catch {
    return null;
  }
}

function tryFastMathOrUnitAnswer(prompt: string): { spokenResponse: string; displayText: string } | null {
  const s = prompt.trim();
  const gst = s.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupaye|rupees|₹)?\s*(?:ka|par|on)?\s*(\d+(?:\.\d+)?)\s*%\s*gst/i);
  if (gst) {
    const base = Number(gst[1]);
    const rate = Number(gst[2]);
    const tax = Math.round(((base * rate) / 100) * 100) / 100;
    const total = Math.round((base + tax) * 100) / 100;
    return {
      spokenResponse: `${base} par ${rate}% GST ₹${tax} hai. Total amount ₹${total} hoga.`,
      displayText: `🧮 **GST Calculation**\n- Base: ₹${base}\n- GST (${rate}%): ₹${tax}\n- **Total: ₹${total}**`,
    };
  }
  const disc = s.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupaye|rupees|₹)?\s*(?:ka|par|on)?\s*(\d+(?:\.\d+)?)\s*%\s*(?:discount|off|chhut)/i);
  if (disc) {
    const base = Number(disc[1]);
    const pct = Number(disc[2]);
    const saved = Math.round(((base * pct) / 100) * 100) / 100;
    const finalAmt = Math.round((base - saved) * 100) / 100;
    return {
      spokenResponse: `${base} par ${pct}% discount ₹${saved} hai. Final price ₹${finalAmt} hogi.`,
      displayText: `🧮 **Discount Calculation**\n- Price: ₹${base}\n- Discount (${pct}%): −₹${saved}\n- **Final Price: ₹${finalAmt}**`,
    };
  }
  const sqrtM = s.match(/(?:sqrt|square\s*root|vargmool|वर्गमूल)\s*(?:of|ka)?\s*(\d+(?:\.\d+)?)/i);
  if (sqrtM) {
    const n = Number(sqrtM[1]);
    const res = Math.round(Math.sqrt(n) * 10000) / 10000;
    return {
      spokenResponse: `${n} ka square root ${res} hai.`,
      displayText: `🧮 **√${n} = ${res}**`,
    };
  }
  const unitM = s.match(/(\d+(?:\.\d+)?)\s*(km|m|cm|kg|g|lb|c|f)\s*(?:to|in|mein|me)\s*(km|m|cm|kg|g|lb|c|f)\b/i);
  if (unitM) {
    const val = Number(unitM[1]);
    const from = unitM[2].toLowerCase();
    const to = unitM[3].toLowerCase();
    const pair = `${from}->${to}`;
    const map: Record<string, number | ((x: number) => number)> = {
      'km->m': 1000,
      'm->km': 0.001,
      'm->cm': 100,
      'cm->m': 0.01,
      'kg->g': 1000,
      'g->kg': 0.001,
      'kg->lb': 2.20462,
      'lb->kg': 0.453592,
      'c->f': (x) => (x * 9) / 5 + 32,
      'f->c': (x) => ((x - 32) * 5) / 9,
    };
    const fn = map[pair];
    if (fn !== undefined) {
      const out = Math.round((typeof fn === 'function' ? fn(val) : val * fn) * 1000) / 1000;
      return {
        spokenResponse: `${val} ${from} barabar ${out} ${to} hota hai.`,
        displayText: `📏 **${val} ${from} = ${out} ${to}**`,
      };
    }
  }
  const exprMatch = s.match(/^(?:calculate|calc|hisab|kitna\s+hoga|what\s+is)?\s*([0-9][0-9\s+\-*/().%×÷−]+[0-9)])\s*(?:=|\?|kitna|hota\s+hai)?$/i);
  if (exprMatch && /[+\-*/%×÷−]/.test(exprMatch[1])) {
    const result = safeEvalArithmetic(exprMatch[1]);
    if (result !== null) {
      return {
        spokenResponse: `${exprMatch[1].trim()} ka jawab ${result} hai.`,
        displayText: `🧮 **${exprMatch[1].trim()} = ${result}**`,
      };
    }
  }
  return null;
}

const MODE_PREF_KEY = 'jarvis_offline_mode_pref_v1';
const SELECTED_MODEL_KEY = 'jarvis_offline_selected_model_v1';
const LOCAL_LLM_URL_KEY = 'jarvis_offline_local_llm_url_v1';
const OFFLINE_NOTES_KEY = 'jarvis_offline_notes_v1';
const OFFLINE_CHAT_LOG_KEY = 'jarvis_offline_conversations_v1';
const MODEL_META_KEY = 'jarvis_offline_model_meta_v1';

const MODEL_DB_NAME = 'jarvis_offline_models_v1';
const MODEL_DB_STORE = 'weights';

export interface OfflineModelSpec {
  id: string;
  name: string;
  engine: 'builtin' | 'llama.cpp' | 'mediapipe';
  sizeMB: number;
  minRamGB: number;
  recommendedRamGB: number;
  license: string;
  commercialAllowed: boolean;
  hindiSupport: 'good' | 'basic' | 'limited';
  englishSupport: 'good' | 'basic';
  hinglishSupport: 'basic' | 'limited';
  description: string;
  compatibilityNote: string;
  defaultDownloadUrl?: string;
  contextWindow: number;
  requiresNativeRunner: boolean;
}

export type LocalModelInstallStatus =
  | 'builtin_ready'
  | 'not_installed'
  | 'downloading'
  | 'installed'
  | 'error';

export interface LocalModelRuntimeState {
  status: LocalModelInstallStatus;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  errorMessage?: string;
  customUrl?: string;
  installedAt?: number;
}

export interface OfflineNote {
  id: string;
  text: string;
  createdAt: number;
}

export interface OfflineChatEntry {
  id: string;
  sender: 'user' | 'jarvis';
  text: string;
  timestamp: number;
  source: 'builtin' | 'local_llm';
}

export interface DeviceResourceInfo {
  approxRamGB: number | null;
  storageQuotaMB: number | null;
  storageUsedMB: number | null;
  storageFreeMB: number | null;
  isAndroidWebView: boolean;
  isLowRam4GB: boolean;
}

export interface OfflineModeSnapshot {
  preference: OfflineModePreference;
  connectionState: ConnectionModeState;
  networkOnline: boolean;
  effectiveOffline: boolean;
  selectedModelId: string;
  isModelLoading: boolean;
  localLlmUrl: string;
  localLlmReachable: boolean;
}

export interface OfflineAIResponse {
  displayText: string;
  spokenResponse: string;
  engineUsed: 'builtin' | 'local_llm';
  modelName: string;
  noteUpdated?: boolean;
}

export const OFFLINE_MODEL_CATALOG: OfflineModelSpec[] = [
  {
    id: 'builtin-engine',
    name: 'Built-in Offline Command Engine',
    engine: 'builtin',
    sizeMB: 0,
    minRamGB: 1,
    recommendedRamGB: 2,
    license: 'Built-in (JARVIS)',
    commercialAllowed: true,
    hindiSupport: 'good',
    englishSupport: 'good',
    hinglishSupport: 'basic',
    description:
      'Instant deterministic offline assistant for greetings, date/time, math, conversions, notes, reminders, personal memory, and Android commands.',
    compatibilityNote: 'Runs immediately on every Android 12+ and browser device with zero download.',
    contextWindow: 0,
    requiresNativeRunner: false,
  },
  {
    id: 'qwen2.5-0.5b-q4',
    name: 'Qwen2.5 0.5B Instruct (Q4_K_M GGUF)',
    engine: 'llama.cpp',
    sizeMB: 469,
    minRamGB: 3,
    recommendedRamGB: 4,
    license: 'Apache 2.0',
    commercialAllowed: true,
    hindiSupport: 'basic',
    englishSupport: 'good',
    hinglishSupport: 'limited',
    description:
      'Smallest practical open-source conversational LLM. Best balance for Android 12 devices with 4 GB RAM.',
    compatibilityNote:
      'Saves weights locally in IndexedDB or download directly via browser. On-device inference requires a native llama.cpp runner or Termux llama-server at http://127.0.0.1:8080.',
    defaultDownloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    contextWindow: 1024,
    requiresNativeRunner: true,
  },
  {
    id: 'gemma-3-1b-it-q4',
    name: 'Gemma 3 1B IT (Q4_K_M GGUF)',
    engine: 'llama.cpp',
    sizeMB: 769,
    minRamGB: 4,
    recommendedRamGB: 6,
    license: 'Gemma Terms of Use',
    commercialAllowed: true,
    hindiSupport: 'good',
    englishSupport: 'good',
    hinglishSupport: 'basic',
    description:
      'Stronger multilingual Hindi/English quality. Tight memory fit on 4 GB RAM — keep context capped at 1024 tokens.',
    compatibilityNote:
      'Run via local Termux llama-server or native runner. May trigger Low Memory Killer on 4 GB devices under heavy multitasking.',
    defaultDownloadUrl:
      'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    contextWindow: 1024,
    requiresNativeRunner: true,
  },
  {
    id: 'qwen2.5-1.5b-q4',
    name: 'Qwen2.5 1.5B Instruct (Q4_K_M GGUF)',
    engine: 'llama.cpp',
    sizeMB: 1066,
    minRamGB: 5,
    recommendedRamGB: 6,
    license: 'Apache 2.0',
    commercialAllowed: true,
    hindiSupport: 'basic',
    englishSupport: 'good',
    hinglishSupport: 'basic',
    description:
      'Higher reasoning accuracy, but high RAM usage. Recommended for 6 GB+ RAM phones.',
    compatibilityNote:
      'Not recommended for 4 GB RAM Vivo V2065 due to OS memory pressure (~1.5–2 GB reserved by Android).',
    defaultDownloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    contextWindow: 1024,
    requiresNativeRunner: true,
  },
];

type ModeListener = (snapshot: OfflineModeSnapshot) => void;

function isLoopbackUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  } catch {
    return false;
  }
}

function openModelDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable on this device.'));
      return;
    }
    const req = indexedDB.open(MODEL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MODEL_DB_STORE)) {
        db.createObjectStore(MODEL_DB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local model store.'));
  });
}

async function saveModelBlobToDb(modelId: string, blob: Blob): Promise<void> {
  const db = await openModelDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MODEL_DB_STORE, 'readwrite');
    tx.objectStore(MODEL_DB_STORE).put(blob, modelId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not save model weights to device storage.'));
    };
  });
}

async function deleteModelBlobFromDb(modelId: string): Promise<void> {
  const db = await openModelDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MODEL_DB_STORE, 'readwrite');
    tx.objectStore(MODEL_DB_STORE).delete(modelId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not delete local model file.'));
    };
  });
}

async function clearModelDb(): Promise<void> {
  const db = await openModelDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MODEL_DB_STORE, 'readwrite');
    tx.objectStore(MODEL_DB_STORE).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not clear local model storage.'));
    };
  });
}

export class OfflineAIManager {
  private preference: OfflineModePreference = 'auto';
  private networkOnline: boolean = true;
  private connectionState: ConnectionModeState = 'online';
  private selectedModelId: string = 'builtin-engine';
  private localLlmUrl: string = '';
  private localLlmReachable: boolean = false;
  private isModelLoading: boolean = false;
  private switchingTimer: number | null = null;
  private listeners: Set<ModeListener> = new Set();
  private downloadControllers: Map<string, AbortController> = new Map();
  private modelStates: Map<string, LocalModelRuntimeState> = new Map();
  private initialized: boolean = false;

  constructor() {
    this.initDefaults();
  }

  private initDefaults() {
    // Initialize builtin engine always ready
    this.modelStates.set('builtin-engine', {
      status: 'builtin_ready',
      progressPercent: 100,
      downloadedBytes: 0,
      totalBytes: 0,
    });
    for (const m of OFFLINE_MODEL_CATALOG) {
      if (m.id !== 'builtin-engine') {
        this.modelStates.set(m.id, {
          status: 'not_installed',
          progressPercent: 0,
          downloadedBytes: 0,
          totalBytes: m.sizeMB * 1024 * 1024,
        });
      }
    }

    if (typeof window === 'undefined') return;
    this.loadPersistedState();
    this.networkOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    this.connectionState = this.computeTargetConnectionState();
    this.attachNetworkListeners();
    this.initialized = true;
  }

  private loadPersistedState() {
    try {
      const pref = window.localStorage.getItem(MODE_PREF_KEY) as OfflineModePreference | null;
      if (pref === 'auto' || pref === 'online' || pref === 'offline') {
        this.preference = pref;
      }
      const modelId = window.localStorage.getItem(SELECTED_MODEL_KEY);
      if (modelId && OFFLINE_MODEL_CATALOG.some((m) => m.id === modelId)) {
        this.selectedModelId = modelId;
      }
      const llmUrl = window.localStorage.getItem(LOCAL_LLM_URL_KEY) || '';
      if (llmUrl && isLoopbackUrl(llmUrl)) {
        this.localLlmUrl = llmUrl;
      }
      const rawMeta = window.localStorage.getItem(MODEL_META_KEY);
      if (rawMeta) {
        const parsed = JSON.parse(rawMeta) as Record<string, Partial<LocalModelRuntimeState>>;
        for (const [id, meta] of Object.entries(parsed)) {
          if (id === 'builtin-engine') continue;
          const existing = this.modelStates.get(id);
          if (!existing) continue;
          this.modelStates.set(id, {
            ...existing,
            status: meta.status === 'installed' ? 'installed' : 'not_installed',
            progressPercent: meta.status === 'installed' ? 100 : 0,
            downloadedBytes: meta.downloadedBytes || 0,
            totalBytes: meta.totalBytes || existing.totalBytes,
            customUrl: meta.customUrl,
            installedAt: meta.installedAt,
          });
        }
      }
    } catch {
      // Ignore corrupted local storage safely
    }
  }

  private persistModelMeta() {
    if (typeof window === 'undefined') return;
    try {
      const obj: Record<string, Partial<LocalModelRuntimeState>> = {};
      for (const [id, st] of this.modelStates.entries()) {
        if (id === 'builtin-engine') continue;
        obj[id] = {
          status: st.status === 'installed' ? 'installed' : 'not_installed',
          downloadedBytes: st.downloadedBytes,
          totalBytes: st.totalBytes,
          customUrl: st.customUrl,
          installedAt: st.installedAt,
        };
      }
      window.localStorage.setItem(MODEL_META_KEY, JSON.stringify(obj));
    } catch {
      // Storage full
    }
  }

  private attachNetworkListeners() {
    if (this.initialized || typeof window === 'undefined') return;
    window.addEventListener('online', () => this.handleNetworkTransition(true));
    window.addEventListener('offline', () => this.handleNetworkTransition(false));
  }

  private computeTargetConnectionState(): ConnectionModeState {
    if (this.preference === 'offline') return 'offline';
    if (!this.networkOnline) return 'offline';
    return 'online';
  }

  private handleNetworkTransition(online: boolean) {
    this.networkOnline = online;
    const target = this.computeTargetConnectionState();
    if (target === this.connectionState) {
      this.emit();
      return;
    }
    this.transitionTo(target);
  }

  private transitionTo(target: ConnectionModeState) {
    if (typeof window === 'undefined') {
      this.connectionState = target;
      this.emit();
      return;
    }
    if (this.switchingTimer !== null) {
      window.clearTimeout(this.switchingTimer);
      this.switchingTimer = null;
    }
    this.connectionState = 'switching';
    this.emit();
    this.switchingTimer = window.setTimeout(() => {
      this.switchingTimer = null;
      this.connectionState = target;
      this.emit();
    }, 350);
  }

  public subscribe(listener: ModeListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  public getSnapshot(): OfflineModeSnapshot {
    if (typeof navigator !== 'undefined') {
      this.networkOnline = navigator.onLine !== false;
    }
    const effectiveOffline =
      this.preference === 'offline' || !this.networkOnline;
    return {
      preference: this.preference,
      connectionState: this.connectionState,
      networkOnline: this.networkOnline,
      effectiveOffline,
      selectedModelId: this.selectedModelId,
      isModelLoading: this.isModelLoading,
      localLlmUrl: this.localLlmUrl,
      localLlmReachable: this.localLlmReachable,
    };
  }

  public isEffectiveOffline(): boolean {
    if (typeof navigator !== 'undefined') {
      this.networkOnline = navigator.onLine !== false;
    }
    return this.preference === 'offline' || !this.networkOnline;
  }

  public setModePreference(pref: OfflineModePreference): void {
    this.preference = pref;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(MODE_PREF_KEY, pref);
      } catch {}
    }
    const target = this.computeTargetConnectionState();
    this.transitionTo(target);
  }

  public getModelCatalog(): OfflineModelSpec[] {
    return OFFLINE_MODEL_CATALOG;
  }

  public getSelectedModel(): OfflineModelSpec {
    return (
      OFFLINE_MODEL_CATALOG.find((m) => m.id === this.selectedModelId) ||
      OFFLINE_MODEL_CATALOG[0]
    );
  }

  public getModelState(modelId: string): LocalModelRuntimeState {
    return (
      this.modelStates.get(modelId) || {
        status: 'not_installed',
        progressPercent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
      }
    );
  }

  public setSelectedModel(modelId: string): void {
    if (!OFFLINE_MODEL_CATALOG.some((m) => m.id === modelId)) return;
    this.selectedModelId = modelId;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SELECTED_MODEL_KEY, modelId);
      } catch {}
    }
    this.emit();
  }

  public setLocalLlmUrl(url: string): { ok: boolean; error?: string } {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (!cleaned) {
      this.localLlmUrl = '';
      this.localLlmReachable = false;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(LOCAL_LLM_URL_KEY);
        } catch {}
      }
      this.emit();
      return { ok: true };
    }
    if (!isLoopbackUrl(cleaned)) {
      return {
        ok: false,
        error:
          'Security & Offline guarantee: Sirf local loopback URL allow hai (e.g. http://127.0.0.1:8080 ya http://localhost:11434). Cloud URLs yahan blocked hain.',
      };
    }
    this.localLlmUrl = cleaned;
    this.localLlmReachable = false;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LOCAL_LLM_URL_KEY, cleaned);
      } catch {}
    }
    this.emit();
    return { ok: true };
  }

  public async probeLocalLlm(): Promise<{ ok: boolean; message: string }> {
    if (!this.localLlmUrl || !isLoopbackUrl(this.localLlmUrl)) {
      this.localLlmReachable = false;
      this.emit();
      return {
        ok: false,
        message: 'Koi local loopback URL configured nahi hai (e.g. http://127.0.0.1:8080).',
      };
    }
    this.isModelLoading = true;
    this.emit();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${this.localLlmUrl}/v1/models`, {
        method: 'GET',
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (res.ok) {
        this.localLlmReachable = true;
        return {
          ok: true,
          message: `Local LLM server connected (${this.localLlmUrl}). Genuine on-device inference active!`,
        };
      }
      this.localLlmReachable = false;
      return {
        ok: false,
        message: `Local server responded with HTTP ${res.status}. Verify llama-server is running.`,
      };
    } catch {
      this.localLlmReachable = false;
      return {
        ok: false,
        message:
          'Local LLM server reachable nahi hai. Termux/PC par llama-server chalu karein ya Built-in Offline Engine use karein.',
      };
    } finally {
      this.isModelLoading = false;
      this.emit();
    }
  }

  public async getDeviceResourceInfo(): Promise<DeviceResourceInfo> {
    const isAndroidWebView =
      typeof window !== 'undefined' && Boolean((window as any).JarvisAndroid);
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    const approxRamGB =
      nav && typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0
        ? nav.deviceMemory
        : null;

    let storageQuotaMB: number | null = null;
    let storageUsedMB: number | null = null;
    let storageFreeMB: number | null = null;

    try {
      if (nav?.storage?.estimate) {
        const est = await nav.storage.estimate();
        if (typeof est.quota === 'number') {
          storageQuotaMB = Math.round(est.quota / (1024 * 1024));
        }
        if (typeof est.usage === 'number') {
          storageUsedMB = Math.round(est.usage / (1024 * 1024));
        }
        if (storageQuotaMB !== null && storageUsedMB !== null) {
          storageFreeMB = Math.max(0, storageQuotaMB - storageUsedMB);
        }
      }
    } catch {
      // Storage estimate unavailable
    }

    return {
      approxRamGB,
      storageQuotaMB,
      storageUsedMB,
      storageFreeMB,
      isAndroidWebView,
      isLowRam4GB: approxRamGB !== null ? approxRamGB <= 4 : isAndroidWebView,
    };
  }

  /**
   * Real streaming download into IndexedDB ONLY when explicitly requested by user with a real HTTPS URL.
   * Never fakes progress or auto-downloads large models.
   */
  public normalizeModelDownloadUrl(rawUrl: string): string {
    const trimmed = String(rawUrl || '').trim();
    // Automatically turn Hugging Face browser /blob/ links into direct binary /resolve/ links
    if (/^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/blob\//i.test(trimmed)) {
      return trimmed.replace('/blob/', '/resolve/');
    }
    return trimmed;
  }

  public async downloadModelWeights(
    modelId: string,
    downloadUrl: string,
    onProgress?: (state: LocalModelRuntimeState) => void
  ): Promise<{ ok: boolean; error?: string }> {
    const spec = OFFLINE_MODEL_CATALOG.find((m) => m.id === modelId);
    if (!spec || spec.id === 'builtin-engine') {
      return { ok: false, error: 'Built-in engine already installed hai.' };
    }
    const cleanUrl = this.normalizeModelDownloadUrl(downloadUrl || spec.defaultDownloadUrl || '');
    if (!/^https:\/\//i.test(cleanUrl) && !isLoopbackUrl(cleanUrl)) {
      return {
        ok: false,
        error: 'Valid HTTPS (ya local http://127.0.0.1) model file URL daalein (.gguf / .task).',
      };
    }

    const resources = await this.getDeviceResourceInfo();
    if (resources.storageFreeMB !== null && resources.storageFreeMB < spec.sizeMB + 100) {
      return {
        ok: false,
        error: `Storage kam hai! Is model ke liye ~${spec.sizeMB + 100} MB free chahiye, lekin device mein sirf ~${resources.storageFreeMB} MB available hai. Direct Browser Download link try kar sakte hain.`,
      };
    }

    this.cancelModelDownload(modelId);
    const controller = new AbortController();
    this.downloadControllers.set(modelId, controller);

    const startState: LocalModelRuntimeState = {
      status: 'downloading',
      progressPercent: 0,
      downloadedBytes: 0,
      totalBytes: spec.sizeMB * 1024 * 1024,
      customUrl: cleanUrl,
    };
    this.modelStates.set(modelId, startState);
    this.isModelLoading = true;
    onProgress?.(startState);
    this.emit();

    try {
      const res = await fetch(cleanUrl, {
        signal: controller.signal,
        redirect: 'follow',
      });
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}.`);
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        throw new Error('URL ne model file ke bajay HTML page return kiya. Direct /resolve/main/... URL use karein.');
      }
      const headerLen = Number(res.headers.get('content-length') || 0);
      const totalBytes = headerLen > 0 ? headerLen : spec.sizeMB * 1024 * 1024;
      const chunks: BlobPart[] = [];
      let downloaded = 0;
      let lastEmitAt = 0;
      let lastPercent = -1;

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            downloaded += value.byteLength;
            const pct = Math.min(99, Math.round((downloaded / totalBytes) * 100));
            const now = Date.now();
            if (pct !== lastPercent || now - lastEmitAt >= 180) {
              lastPercent = pct;
              lastEmitAt = now;
              const st: LocalModelRuntimeState = {
                status: 'downloading',
                progressPercent: pct,
                downloadedBytes: downloaded,
                totalBytes,
                customUrl: cleanUrl,
              };
              this.modelStates.set(modelId, st);
              onProgress?.(st);
            }
          }
        }
      } else {
        const ab = await res.arrayBuffer();
        chunks.push(ab);
        downloaded = ab.byteLength;
      }

      if (downloaded < 1024 * 100) {
        throw new Error('Downloaded file bahut chhoti hai — valid model file nahi lagti.');
      }

      const blob = new Blob(chunks, { type: 'application/octet-stream' });
      await saveModelBlobToDb(modelId, blob);

      const doneState: LocalModelRuntimeState = {
        status: 'installed',
        progressPercent: 100,
        downloadedBytes: downloaded,
        totalBytes: downloaded,
        customUrl: cleanUrl,
        installedAt: Date.now(),
      };
      this.modelStates.set(modelId, doneState);
      this.persistModelMeta();
      onProgress?.(doneState);
      this.emit();
      return { ok: true };
    } catch (err: any) {
      const cancelled = err?.name === 'AbortError';
      const rawMsg = String(err?.message || '');
      const isCorsOrNet = /failed to fetch|networkerror|load failed/i.test(rawMsg);
      const errMsg = cancelled
        ? 'Download cancel kar diya gaya.'
        : isCorsOrNet
        ? 'In-app download block/fail hua (network ya WebView limit). Neeche "Direct Download" button se browser/phone download manager mein save karein.'
        : rawMsg || 'Model download failed (network/CORS/storage error).';
      const errState: LocalModelRuntimeState = {
        status: cancelled ? 'not_installed' : 'error',
        progressPercent: 0,
        downloadedBytes: 0,
        totalBytes: spec.sizeMB * 1024 * 1024,
        errorMessage: errMsg,
        customUrl: cleanUrl,
      };
      this.modelStates.set(modelId, errState);
      onProgress?.(errState);
      this.emit();
      return { ok: false, error: errMsg };
    } finally {
      this.downloadControllers.delete(modelId);
      this.isModelLoading = this.downloadControllers.size > 0;
      this.emit();
    }
  }

  public cancelModelDownload(modelId: string): void {
    const ctrl = this.downloadControllers.get(modelId);
    if (ctrl) {
      ctrl.abort();
      this.downloadControllers.delete(modelId);
    }
  }

  public async deleteModelWeights(modelId: string): Promise<void> {
    if (modelId === 'builtin-engine') return;
    this.cancelModelDownload(modelId);
    await deleteModelBlobFromDb(modelId).catch(() => {});
    const spec = OFFLINE_MODEL_CATALOG.find((m) => m.id === modelId);
    this.modelStates.set(modelId, {
      status: 'not_installed',
      progressPercent: 0,
      downloadedBytes: 0,
      totalBytes: (spec?.sizeMB || 0) * 1024 * 1024,
    });
    if (this.selectedModelId === modelId) {
      this.setSelectedModel('builtin-engine');
    }
    this.persistModelMeta();
    this.emit();
  }

  // ----- Private On-Device Notes -----
  public getNotes(): OfflineNote[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(OFFLINE_NOTES_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  public addNote(text: string): OfflineNote | null {
    const clean = text.trim();
    if (!clean) return null;
    const note: OfflineNote = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      createdAt: Date.now(),
    };
    const next = [note, ...this.getNotes()].slice(0, 100);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(OFFLINE_NOTES_KEY, JSON.stringify(next));
      } catch {}
    }
    return note;
  }

  public deleteNote(id: string): void {
    const next = this.getNotes().filter((n) => n.id !== id);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(OFFLINE_NOTES_KEY, JSON.stringify(next));
      } catch {}
    }
  }

  // ----- Private On-Device Offline Conversation Log -----
  public getOfflineLog(): OfflineChatEntry[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(OFFLINE_CHAT_LOG_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  private appendOfflineLog(entry: OfflineChatEntry) {
    if (typeof window === 'undefined') return;
    try {
      const next = [...this.getOfflineLog(), entry].slice(-80);
      window.localStorage.setItem(OFFLINE_CHAT_LOG_KEY, JSON.stringify(next));
    } catch {}
  }

  public async clearAllOfflineData(): Promise<void> {
    for (const id of this.downloadControllers.keys()) {
      this.cancelModelDownload(id);
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(OFFLINE_NOTES_KEY);
        window.localStorage.removeItem(OFFLINE_CHAT_LOG_KEY);
        window.localStorage.removeItem(MODEL_META_KEY);
      } catch {}
    }
    await clearModelDb().catch(() => {});
    for (const m of OFFLINE_MODEL_CATALOG) {
      if (m.id !== 'builtin-engine') {
        this.modelStates.set(m.id, {
          status: 'not_installed',
          progressPercent: 0,
          downloadedBytes: 0,
          totalBytes: m.sizeMB * 1024 * 1024,
        });
      }
    }
    this.selectedModelId = 'builtin-engine';
    this.emit();
  }

  /**
   * Genuine Offline Inference Entry Point:
   * 1) If a local loopback llama.cpp / OpenAI-compatible server is configured (127.0.0.1/localhost ONLY), uses it.
   * 2) Otherwise executes the enhanced Built-in Deterministic Offline Engine with zero cloud/network calls.
   */
  public async generateOfflineResponse(
    prompt: string,
    userName: string = 'Boss',
    recentContext: { sender: 'user' | 'jarvis'; text: string }[] = []
  ): Promise<OfflineAIResponse> {
    const clean = prompt.trim();
    const boss = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    this.appendOfflineLog({
      id: `u_${Date.now()}`,
      sender: 'user',
      text: clean,
      timestamp: Date.now(),
      source: 'builtin',
    });

    // 1. Try local loopback LLM (strictly 127.0.0.1 / localhost — NEVER cloud!)
    if (this.localLlmUrl && isLoopbackUrl(this.localLlmUrl)) {
      this.isModelLoading = true;
      this.emit();
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 18000);
        const memorySummary = personalMemoryManager
          .getAllMemories()
          .slice(0, 6)
          .map((m) => `- ${m.content}`)
          .join('\n');

        const messages = [
          {
            role: 'system',
            content: `You are JARVIS, a helpful offline AI assistant speaking natural Hindi/Hinglish/English to ${boss}. Keep answers concise, accurate, and honest.${
              memorySummary ? `\nSaved local memory:\n${memorySummary}` : ''
            }`,
          },
          ...recentContext.slice(-6).map((c) => ({
            role: c.sender === 'user' ? 'user' : 'assistant',
            content: c.text.slice(0, 600),
          })),
          { role: 'user', content: clean },
        ];

        const res = await fetch(`${this.localLlmUrl}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages,
            temperature: 0.6,
            max_tokens: 320,
            stream: false,
          }),
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));

        if (res.ok) {
          const data = await res.json();
          const reply = String(data?.choices?.[0]?.message?.content || '').trim();
          if (reply) {
            this.localLlmReachable = true;
            this.appendOfflineLog({
              id: `a_${Date.now()}`,
              sender: 'jarvis',
              text: reply,
              timestamp: Date.now(),
              source: 'local_llm',
            });
            return {
              displayText: `${reply}\n\n*— Offline Local LLM (${this.getSelectedModel().name})*`,
              spokenResponse: reply,
              engineUsed: 'local_llm',
              modelName: this.getSelectedModel().name,
            };
          }
        }
      } catch {
        this.localLlmReachable = false;
      } finally {
        this.isModelLoading = false;
        this.emit();
      }
    }

    // 2. Enhanced Built-in Deterministic Offline Engine (0 MB, 100% on-device)
    const builtIn = this.runBuiltInOfflineEngine(clean, boss);
    this.appendOfflineLog({
      id: `a_${Date.now()}`,
      sender: 'jarvis',
      text: builtIn.displayText,
      timestamp: Date.now(),
      source: 'builtin',
    });
    return builtIn;
  }

  private runBuiltInOfflineEngine(prompt: string, boss: string): OfflineAIResponse {
    const lower = prompt.toLowerCase().trim();
    const wrap = (spoken: string, display?: string, noteUpdated = false): OfflineAIResponse => ({
      spokenResponse: spoken,
      displayText: display || spoken,
      engineUsed: 'builtin',
      modelName: 'Built-in Offline Command Engine',
      noteUpdated,
    });

    // Fast Math / GST / Discount / Sqrt / Unit Conversions
    const mathAns = tryFastMathOrUnitAnswer(prompt);
    if (mathAns) {
      return wrap(mathAns.spokenResponse, `${mathAns.displayText}\n\n*— Offline Engine (0 ms, no internet)*`);
    }

    // Private Offline Notes: Save
    const noteSaveMatch = prompt.match(
      /^(?:note\s+(?:karo|kardo|likho|save\s+karo|banao)|save\s+note|add\s+note|नोट\s*(?:करो|लिखो|सेव\s*करो))\s*[:\-]?\s*(.+)$/i
    );
    if (noteSaveMatch && noteSaveMatch[1].trim().length > 1) {
      const saved = this.addNote(noteSaveMatch[1].trim());
      if (saved) {
        return wrap(
          `Done ${boss}, note phone par locally save kar diya hai: ${saved.text}`,
          `📝 **Offline Note Saved** (sirf is device par):\n\n> ${saved.text}`,
          true
        );
      }
    }

    // Private Offline Notes: List / Show
    if (/\b(?:my\s+notes|show\s+notes|list\s+notes|mere\s+notes|notes\s+dikhao|notes\s+batao|read\s+notes)\b/i.test(lower)) {
      const notes = this.getNotes();
      if (notes.length === 0) {
        return wrap(
          `${boss}, abhi koi offline note save nahi hai. "Note karo ..." bol kar save kar sakte hain.`,
          '📝 Abhi koi offline note save nahi hai. Example: **"Note karo kal subah doodh lana hai"**.'
        );
      }
      const list = notes
        .slice(0, 10)
        .map((n, i) => `${i + 1}. ${n.text}`)
        .join('\n');
      return wrap(
        `${boss}, aapke paas ${notes.length} offline notes saved hain. Pehla note hai: ${notes[0].text}`,
        `📝 **Aapke Offline Notes (${notes.length}):**\n\n${list}`
      );
    }

    // Reminders Summary
    if (/\b(?:reminders?\s+(?:list|dikhao|batao|show|check)|mere\s+reminders?|my\s+reminders?)\b/i.test(lower)) {
      const active = reminderManager.getActiveReminders();
      if (active.length === 0) {
        return wrap(
          `${boss}, abhi koi active reminder set nahi hai.`,
          '⏰ Abhi koi active reminder set nahi hai. Example: **"5 minute baad paani peene ka reminder lagao"**.'
        );
      }
      const list = active
        .slice(0, 6)
        .map(
          (r, i) =>
            `${i + 1}. **${r.title}** — ${new Date(r.triggerAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            })}`
        )
        .join('\n');
      return wrap(
        `${boss}, aapke ${active.length} active reminders hain. Agla reminder hai: ${active[0].title}.`,
        `⏰ **Active Reminders (${active.length}):**\n\n${list}`
      );
    }

    // Personal Memory Recall
    if (/\b(?:mera\s+naam|my\s+name|meri\s+memory|saved\s+memory|what\s+do\s+you\s+remember|kya\s+yaad\s+hai|yaad\s+kya\s+hai)\b/i.test(lower)) {
      const memories = personalMemoryManager.getAllMemories();
      if (memories.length === 0) {
        return wrap(
          `${boss}, abhi local memory khaali hai. "Yaad rakhna ..." bol kar aap kuchh save kar sakte hain.`,
          '🧠 Abhi local memory mein kuchh save nahi hai. Example: **"Yaad rakhna mujhe chai pasand hai"**.'
        );
      }
      const list = memories
        .slice(0, 8)
        .map((m, i) => `${i + 1}. ${m.content}`)
        .join('\n');
      return wrap(
        `${boss}, mujhe aapki ${memories.length} baatein locally yaad hain. Jaise: ${memories[0].content}.`,
        `🧠 **Local Personal Memory (${memories.length}):**\n\n${list}`
      );
    }

    // Date, Time & Day
    if (/\b(?:time|samay|kitne\s+baje|waqt|date|tarikh|tareekh|aaj\s+ka\s+din|what\s+day|today)\b/i.test(lower)) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      const dateStr = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return wrap(
        `${boss}, abhi time ${timeStr} ho raha hai, aur aaj ${dateStr} hai.`,
        `🕒 **Time:** ${timeStr}\n📅 **Date:** ${dateStr}\n\n*— Offline Clock (no internet needed)*`
      );
    }

    // Greetings & Casual Chat
    if (/^(?:hi|hello|hey|namaste|namaskar|ram\s*ram|radhe\s*radhe|good\s*(?:morning|afternoon|evening|night)|hlo|kaise\s+ho|kya\s+haal|who\s+are\s+you|tum\s+kaun\s+ho|aap\s+kaun\s+ho)/i.test(lower)) {
      const hr = new Date().getHours();
      const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
      if (/kaise\s+ho|kya\s+haal/.test(lower)) {
        return wrap(
          `Main bilkul badiya hoon ${boss}! Abhi Offline Mode active hai, lekin notes, reminders, math, date/time aur phone commands turant chalenge. Bataiye kya kaam hai?`
        );
      }
      if (/who\s+are\s+you|kaun\s+ho/.test(lower)) {
        return wrap(
          `Main JARVIS hoon — aapka Hybrid Online + Offline personal AI assistant. Abhi Offline Engine active hai, jo bina internet ke aapke device par kaam karta hai.`
        );
      }
      return wrap(
        `${greet} ${boss}! Abhi **Offline Mode** active hai. Local commands, notes, reminders, calculations, personal memory aur installed apps bina internet ke ready hain.`
      );
    }

    // Capabilities Query
    if (/\b(?:offline\s+(?:kya|what|help|commands)|what\s+can\s+you\s+do|kya\s+kar\s+sakte\s+ho)\b/i.test(lower)) {
      return wrap(
        `${boss}, Offline Mode mein main date aur time, calculations, notes, reminders, personal memory, offline music, aur supported apps open kar sakta hoon. Live web search, weather aur deep AI chat ke liye internet ya local llama-server chahiye.`,
        `### Offline Mode mein kya kaam karta hai:\n- ✅ **Date, Time & Day**\n- ✅ **Math, GST, Discount, Sqrt & Unit Conversion**\n- ✅ **Private Notes** ("Note karo ...", "Notes dikhao")\n- ✅ **Reminders & Local Personal Memory**\n- ✅ **Installed Apps, Flashlight, Settings & Offline Music**\n\n### Internet ya Local LLM chahiye:\n- ⚠️ Deep conversational Q&A (ya local \`llama-server\` connect karein)\n- ⚠️ Live weather, news, prices & Google Search`
      );
    }

    // Common General Facts (small curated offline reference)
    if (/capital\s+of\s+india|bharat\s+ki\s+rajdhani/i.test(lower)) {
      return wrap(`${boss}, Bharat (India) ki rajdhani **New Delhi** hai.`);
    }
    if (/national\s+(?:bird|animal|flower)\s+of\s+india/i.test(lower)) {
      if (/bird/.test(lower)) return wrap(`India ka national bird **Peacock (Mor)** hai.`);
      if (/animal/.test(lower)) return wrap(`India ka national animal **Royal Bengal Tiger** hai.`);
      return wrap(`India ka national flower **Lotus (Kamal)** hai.`);
    }
    if (/thank\s*you|thanks|shukriya|dhanyavaad/i.test(lower)) {
      return wrap(`Welcome ${boss}! Kuchh aur madad chahiye ho to zaroor bataiye.`);
    }

    // Honest Limitation Notice (NEVER fake an online LLM answer!)
    return wrap(
      `${boss}, abhi Offline Mode active hai aur koi local LLM connected nahi hai, isliye is sawal ka deep AI jawab nahi de sakta. Internet ON karein ya Offline AI Manager mein local llama.cpp server connect karein.`,
      `### Offline Mode Limitation\n\nAbhi **Offline Mode** active hai (Built-in Deterministic Engine — 0 MB).\n\nMain is sawal (**"${prompt.slice(0, 120)}"**) ka deep AI jawab bina internet ya local LLM ke nahi bana sakta — main galat ya fake jawab nahi dunga.\n\n**Options:**\n- 📶 **Internet ON** karein aur **Auto / Online Mode** par switch karein.\n- 🧠 **Offline AI & Model Manager** (header badge par tap karein) se local **\`llama.cpp\`** loopback server connect karein.\n- ⚡ Ya offline commands try karein: *"Note karo ..."*, *"1500 ka 18% GST"*, *"Time kya hai"*, *"Reminders dikhao"*, *"Memory dikhao"*.`
    );
  }
}

export const offlineAIManager = new OfflineAIManager();
