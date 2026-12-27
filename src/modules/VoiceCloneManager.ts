import {
  ClonedVoiceData,
  CustomVoiceEngineType,
  VoiceLanguageOption,
  VoiceProfile,
} from '../types/jarvis';
import { speechManager } from './SpeechManager';

const VOICE_DB_NAME = 'jarvis_voice_studio_v1';
const VOICE_DB_STORE = 'samples';
const CLONE_CACHE_DB_NAME = 'jarvis_cloned_audio_cache_v1';
const CLONE_CACHE_DB_STORE = 'clips';
const MAX_CACHED_CLIPS = 120;
const CLONE_SERVER_URL_KEY = 'jarvis_voice_clone_server_url_v1';
const CLONE_ENGINE_PREF_KEY = 'jarvis_voice_clone_engine_pref_v1';
const CLONE_LANG_PREF_KEY = 'jarvis_voice_clone_lang_pref_v1';
const CLONE_CONSENT_KEY = 'jarvis_voice_clone_consent_v1';

export const LOCAL_CLONE_SERVER_URL = 'http://127.0.0.1:8020';

export interface OfflineClonePackPhrase {
  id: string;
  text: string;
  lang: 'hi' | 'hinglish' | 'en';
}

export const OFFLINE_CLONE_PACK_PHRASES: OfflineClonePackPhrase[] = [
  { id: 'greet_hi', text: 'नमस्ते, मैं जार्विस हूँ। बताइए, मैं आपकी क्या मदद करूँ?', lang: 'hi' },
  { id: 'greet_hinglish', text: 'Hello! Main Jarvis hoon, batao kya kaam hai?', lang: 'hinglish' },
  { id: 'greet_en', text: 'Hello! I am Jarvis, ready whenever you need me.', lang: 'en' },
  { id: 'offline_on', text: 'Internet band hai, lekin main offline mode mein ready hoon.', lang: 'hinglish' },
  { id: 'online_back', text: 'Internet wapas aa gaya hai. Main ab online mode mein hoon.', lang: 'hinglish' },
  { id: 'ready_short', text: 'Ji, main sun raha hoon.', lang: 'hinglish' },
  { id: 'done_short', text: 'Ho gaya.', lang: 'hinglish' },
  { id: 'note_saved', text: 'Aapka note device par save kar liya gaya hai.', lang: 'hinglish' },
  { id: 'reminder_set', text: 'Aapka reminder set kar diya gaya hai.', lang: 'hinglish' },
  { id: 'app_opening', text: 'App khol raha hoon.', lang: 'hinglish' },
  { id: 'not_found', text: 'Maaf kijiye, yeh jaankari offline uplabdh nahi hai.', lang: 'hinglish' },
  { id: 'thanks_reply', text: 'Koi baat nahi, main hamesha madad ke liye ready hoon.', lang: 'hinglish' },
  { id: 'bye_reply', text: 'Theek hai, phir milte hain. Apna dhyan rakhna.', lang: 'hinglish' },
  { id: 'offline_en', text: 'Offline mode is active. I can still help with notes, math, time, and apps.', lang: 'en' },
  { id: 'hi_ready', text: 'जी, मैं आपकी बात सुन रहा हूँ।', lang: 'hi' },
  { id: 'hi_done', text: 'काम पूरा हो गया है।', lang: 'hi' },
];

export interface CachedClonedAudioRecord {
  key: string;
  normalizedText: string;
  language: 'hi' | 'hinglish' | 'en';
  sampleId: string;
  audioBase64: string;
  mimeType: string;
  engineName: string;
  sizeBytes: number;
  isPackPhrase: boolean;
  createdAt: number;
  lastUsedAt: number;
}

export interface VoiceSampleRecord {
  id: string;
  label: string;
  mimeType: string;
  durationSec: number;
  pitchHz: number;
  calibratedPitch: number;
  calibratedRate: number;
  sizeBytes: number;
  createdAt: number;
  source: 'microphone' | 'file_import';
  avgRms?: number;
  qualityNote?: string;
  audioDataUrl?: string;
}

export interface VoiceCloningEngineSpec {
  id: string;
  name: string;
  category: 'acoustic_calibration' | 'zero_shot_clone' | 'local_tts_fallback';
  license: string;
  commercialAllowed: boolean;
  modelSize: string;
  ramRequirement: string;
  androidOnDevice: boolean;
  offlineCapable: boolean;
  hindiSupport: string;
  englishSupport: string;
  hinglishLimitation: string;
  minSampleSec: number;
  summary: string;
}

export const VOICE_CLONING_ENGINE_CATALOG: VoiceCloningEngineSpec[] = [
  {
    id: 'openvoice-v2',
    name: 'OpenVoice v2 (MIT)',
    category: 'zero_shot_clone',
    license: 'MIT License (code & official checkpoints)',
    commercialAllowed: true,
    modelSize: '~350 MB – 600 MB (base + tone converter)',
    ramRequirement: '4–8 GB RAM/VRAM recommended (server)',
    androidOnDevice: false,
    offlineCapable: false,
    hindiSupport: 'Via cross-lingual tone transfer / compatible base speaker',
    englishSupport: 'Strong zero-shot tone cloning',
    hinglishLimitation: 'Mixed Hindi-English prosody depends on the base speaker; not verified on Vivo V2065.',
    minSampleSec: 6,
    summary: 'Permissive MIT zero-shot tone-color cloning ideal for a self-hosted cloning server.',
  },
  {
    id: 'chatterbox-multilingual',
    name: 'Chatterbox Multilingual / Nano (MIT)',
    category: 'zero_shot_clone',
    license: 'MIT License',
    commercialAllowed: true,
    modelSize: '~220 MB (Nano 110M) to ~1 GB (Multilingual 500M)',
    ramRequirement: '4–6 GB VRAM/RAM (server recommended)',
    androidOnDevice: false,
    offlineCapable: false,
    hindiSupport: 'Multilingual checkpoint supports Hindi',
    englishSupport: 'Strong natural zero-shot cloning',
    hinglishLimitation: 'Code-switched Hinglish pronunciation can shift accents between words.',
    minSampleSec: 5,
    summary: 'Lightweight permissive open-source cloning model; best run on a companion server or GPU.',
  },
  {
    id: 'xtts-v2',
    name: 'Coqui XTTS-v2 (CPML)',
    category: 'zero_shot_clone',
    license: 'Coqui Public Model License (CPML — non-commercial without license)',
    commercialAllowed: false,
    modelSize: '~1.8 GB (~750M parameters)',
    ramRequirement: '6 GB VRAM / 8–16 GB system RAM',
    androidOnDevice: false,
    offlineCapable: false,
    hindiSupport: 'Native Hindi (hi) + cross-language cloning',
    englishSupport: 'High quality (24 kHz)',
    hinglishLimitation: 'Romanized Hinglish often needs Devanagari conversion for clean pronunciation.',
    minSampleSec: 6,
    summary: 'Well-known multilingual zero-shot cloning model; too heavy for 4 GB Android RAM directly.',
  },
  {
    id: 'f5-tts-indic',
    name: 'F5-TTS / IndicF5',
    category: 'zero_shot_clone',
    license: 'MIT code / CC-BY-NC-4.0 official weights (Non-Commercial)',
    commercialAllowed: false,
    modelSize: '~1.2 GB – 1.5 GB',
    ramRequirement: '6–8 GB VRAM (server)',
    androidOnDevice: false,
    offlineCapable: false,
    hindiSupport: 'Very strong via IndicF5 fine-tunes',
    englishSupport: 'Strong flow-matching zero-shot cloning',
    hinglishLimitation: 'Requires Devanagari or mixed-script testing; heavy DiT architecture unsuitable for 4 GB phones.',
    minSampleSec: 5,
    summary: 'High-prosody flow-matching cloning for Hindi/Indian languages on a remote server.',
  },
  {
    id: 'piper-tts',
    name: 'Piper TTS (Non-Cloning Local Fallback)',
    category: 'local_tts_fallback',
    license: 'MIT (legacy core) / GPL-3.0 (Open Home Foundation fork); model dataset licenses vary (e.g. CC BY 4.0)',
    commercialAllowed: true,
    modelSize: '50 MB – 150 MB per Hindi ONNX voice',
    ramRequirement: '50 MB – 150 MB RAM',
    androidOnDevice: true,
    offlineCapable: true,
    hindiSupport: 'Good (IndicTTS-derived ONNX voices)',
    englishSupport: 'Good (fast local ONNX)',
    hinglishLimitation: 'Does NOT clone your voice — fixed speaker models only.',
    minSampleSec: 0,
    summary: 'Lightweight offline TTS fallback candidate for Android 12 (4 GB RAM). Not voice cloning.',
  },
];

export const RECORDING_GUIDANCE_TIPS = [
  'Record in a quiet room — turn off fans, TV, and background music.',
  'Hold the phone 15–20 cm away and speak at your normal, relaxed pace.',
  'Read 2–3 natural sentences (minimum 6–15 seconds total) for reliable cloning quality.',
  'Include both Hindi/Hinglish and English words if you want bilingual replies.',
  'Avoid whispering, shouting, or clipping the microphone.',
];

export const SAMPLE_SCRIPTS: Record<'hi' | 'hinglish' | 'en', string> = {
  hi: 'नमस्ते, मैं जार्विस के लिए अपनी आवाज़ रिकॉर्ड कर रहा हूँ। आज मौसम बहुत अच्छा है और मैं बिल्कुल स्पष्ट बोल रहा हूँ।',
  hinglish:
    'Hello Jarvis, main apni natural voice record kar raha hoon. Mujhe Hindi aur English dono mein clear aur friendly jawab pasand hain.',
  en: 'Hello Jarvis, I am recording my own voice sample with explicit permission. I speak clearly at a steady, natural pace for testing.',
};

/**
 * Detect primary language of a response text for Hindi / Hinglish / English routing.
 */
export function detectSpeechLanguage(text: string): 'hi' | 'hinglish' | 'en' {
  const s = (text || '').trim();
  if (!s) return 'en';
  const devanagariCount = (s.match(/[\u0900-\u097F]/g) || []).length;
  if (devanagariCount >= 3 || devanagariCount / Math.max(1, s.length) > 0.12) {
    return 'hi';
  }
  const hinglishHits = (
    s
      .toLowerCase()
      .match(
        /\b(namaste|namaskar|hai|hain|hoon|hu|ho|tha|thi|kya|kaise|kaisa|kaisi|nahi|nhi|haan|haanji|karo|kardo|mera|meri|mere|aap|aapka|aapki|tum|tumhara|batao|bata|sakte|sakti|mein|me|aur|bhi|abhi|aaj|kal|parso|bahut|accha|achha|thik|theek|yaar|bhai|chahiye|hoga|hogi|karein|karna|lagao|banao|dikhao|sunao|kholo|band|chalu|shukriya|dhanyawad|kripya|ka|ki|ke|ko|se|par|yeh|ye|woh|wo|sab|kuch)\b/g
      ) || []
  ).length;
  if (hinglishHits >= 2) return 'hinglish';
  return 'en';
}

export function isLocalOrPrivateCloneUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]') {
      return true;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (m172) {
      const second = Number(m172[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function validateCloneServerUrl(url: string): { ok: boolean; cleaned?: string; error?: string } {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned) return { ok: true, cleaned: '' };
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:') {
      return { ok: true, cleaned };
    }
    if (parsed.protocol === 'http:' && isLocalOrPrivateCloneUrl(cleaned)) {
      return { ok: true, cleaned };
    }
    if (parsed.protocol === 'http:') {
      return {
        ok: false,
        error: 'Security ke liye public server https:// hona chahiye. Local http:// sirf 127.0.0.1 / localhost / LAN (192.168.x.x) ke liye allowed hai.',
      };
    }
    return { ok: false, error: 'URL https:// ya local http://127.0.0.1:8020 hona chahiye.' };
  } catch {
    return { ok: false, error: 'Valid cloning server URL daalein (e.g. http://127.0.0.1:8020 ya https://...).' };
  }
}

export function normalizeCloneCacheText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\u2018\u2019'".,!?;:()\[\]{}\-—–/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCloneCacheKey(
  text: string,
  language: 'hi' | 'hinglish' | 'en',
  sampleId: string = 'default'
): string {
  return `${sampleId}::${language}::${normalizeCloneCacheText(text)}`;
}

/**
 * Picks the highest-quality reference sample for zero-shot cloning:
 * prefers 6–18s duration, healthy RMS (0.015–0.35), and real mic recordings.
 */
export function pickBestReferenceSample(samples: VoiceSampleRecord[]): VoiceSampleRecord | null {
  const withAudio = (samples || []).filter((s) => Boolean(s.audioDataUrl));
  if (withAudio.length === 0) return null;

  let best = withAudio[0];
  let bestScore = -1;
  for (const s of withAudio) {
    let score = 0;
    const dur = Number(s.durationSec || 0);
    if (dur >= 6 && dur <= 18) score += 50;
    else if (dur >= 4 && dur <= 25) score += 35;
    else if (dur >= 2) score += 15;

    const rms = typeof s.avgRms === 'number' ? s.avgRms : 0;
    if (rms >= 0.015 && rms <= 0.35) score += 30;
    else if (rms > 0.005 && rms < 0.5) score += 12;

    if (s.source === 'microphone') score += 10;
    if (s.sizeBytes >= 16000) score += 5;

    if (score > bestScore || (score === bestScore && s.createdAt > best.createdAt)) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable on this device.'));
      return;
    }
    const req = indexedDB.open(VOICE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VOICE_DB_STORE)) {
        db.createObjectStore(VOICE_DB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open private voice sample store.'));
  });
}

function openCloneCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable on this device.'));
      return;
    }
    const req = indexedDB.open(CLONE_CACHE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CLONE_CACHE_DB_STORE)) {
        db.createObjectStore(CLONE_CACHE_DB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline cloned audio cache.'));
  });
}

class VoiceCloneManager {
  private mediaRecorder: MediaRecorder | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private microphoneStream: MediaStream | null = null;
  private recordingStartTime: number = 0;
  private recordedChunks: Blob[] = [];
  private currentAudioElement: HTMLAudioElement | null = null;
  private animFrameId: number | null = null;

  public getEngineCatalog(): VoiceCloningEngineSpec[] {
    return VOICE_CLONING_ENGINE_CATALOG;
  }

  public getCloneServerUrl(): string {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(CLONE_SERVER_URL_KEY) || '';
    } catch {
      return '';
    }
  }

  public setCloneServerUrl(url: string): { ok: boolean; error?: string } {
    const check = validateCloneServerUrl(url);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const cleaned = check.cleaned || '';
    if (!cleaned) {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(CLONE_SERVER_URL_KEY);
        } catch {}
      }
      return { ok: true };
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(CLONE_SERVER_URL_KEY, cleaned);
      } catch {}
    }
    return { ok: true };
  }

  public getEnginePreference(): CustomVoiceEngineType {
    if (typeof window === 'undefined') return 'acoustic_calibration';
    try {
      const raw = window.localStorage.getItem(CLONE_ENGINE_PREF_KEY);
      return raw === 'neural_clone_server' ? 'neural_clone_server' : 'acoustic_calibration';
    } catch {
      return 'acoustic_calibration';
    }
  }

  public setEnginePreference(pref: CustomVoiceEngineType): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(CLONE_ENGINE_PREF_KEY, pref);
    } catch {}
  }

  public getLanguagePreference(): VoiceLanguageOption {
    if (typeof window === 'undefined') return 'auto';
    try {
      const raw = window.localStorage.getItem(CLONE_LANG_PREF_KEY);
      if (raw === 'hi' || raw === 'hinglish' || raw === 'en' || raw === 'auto') return raw;
      return 'auto';
    } catch {
      return 'auto';
    }
  }

  public setLanguagePreference(lang: VoiceLanguageOption): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(CLONE_LANG_PREF_KEY, lang);
    } catch {}
  }

  public getConsentState(): { confirmed: boolean; confirmedAt: number | null } {
    if (typeof window === 'undefined') return { confirmed: false, confirmedAt: null };
    try {
      const raw = window.localStorage.getItem(CLONE_CONSENT_KEY);
      if (!raw) return { confirmed: false, confirmedAt: null };
      const parsed = JSON.parse(raw);
      return {
        confirmed: Boolean(parsed?.confirmed),
        confirmedAt: typeof parsed?.confirmedAt === 'number' ? parsed.confirmedAt : null,
      };
    } catch {
      return { confirmed: false, confirmedAt: null };
    }
  }

  public setConsentConfirmed(confirmed: boolean): void {
    if (typeof window === 'undefined') return;
    try {
      if (confirmed) {
        window.localStorage.setItem(
          CLONE_CONSENT_KEY,
          JSON.stringify({ confirmed: true, confirmedAt: Date.now() })
        );
      } else {
        window.localStorage.removeItem(CLONE_CONSENT_KEY);
      }
    } catch {}
  }

  // ----- Private On-Device Sample Vault (IndexedDB) -----
  public async listSamples(): Promise<VoiceSampleRecord[]> {
    try {
      const db = await openVoiceDb();
      return new Promise((resolve) => {
        const tx = db.transaction(VOICE_DB_STORE, 'readonly');
        const req = tx.objectStore(VOICE_DB_STORE).getAll();
        req.onsuccess = () => {
          db.close();
          const items = (req.result || []) as VoiceSampleRecord[];
          items.sort((a, b) => b.createdAt - a.createdAt);
          resolve(items);
        };
        req.onerror = () => {
          db.close();
          resolve([]);
        };
      });
    } catch {
      return [];
    }
  }

  public async saveSample(record: VoiceSampleRecord): Promise<void> {
    const db = await openVoiceDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(VOICE_DB_STORE, 'readwrite');
      tx.objectStore(VOICE_DB_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Voice sample save failed.'));
      };
    });
  }

  public async deleteSample(id: string): Promise<void> {
    try {
      const db = await openVoiceDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(VOICE_DB_STORE, 'readwrite');
        tx.objectStore(VOICE_DB_STORE).delete(id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      });
    } catch {}
  }

  public async clearAllSamplesAndConsent(): Promise<void> {
    this.stopAudio();
    this.setConsentConfirmed(false);
    await this.clearOfflineCloneCache();
    try {
      const db = await openVoiceDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(VOICE_DB_STORE, 'readwrite');
        tx.objectStore(VOICE_DB_STORE).clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      });
    } catch {}
  }

  // ----- Offline Cloned Audio Cache (IndexedDB) -----
  public async getCachedClonedAudio(
    text: string,
    language?: VoiceLanguageOption,
    sampleId?: string
  ): Promise<CachedClonedAudioRecord | null> {
    const normText = normalizeCloneCacheText(text);
    if (!normText) return null;
    try {
      const resolvedLang: 'hi' | 'hinglish' | 'en' =
        !language || language === 'auto' ? detectSpeechLanguage(text) : language;
      const db = await openCloneCacheDb();
      const all: CachedClonedAudioRecord[] = await new Promise((resolve) => {
        const tx = db.transaction(CLONE_CACHE_DB_STORE, 'readonly');
        const req = tx.objectStore(CLONE_CACHE_DB_STORE).getAll();
        req.onsuccess = () => {
          db.close();
          resolve((req.result || []) as CachedClonedAudioRecord[]);
        };
        req.onerror = () => {
          db.close();
          resolve([]);
        };
      });

      // Exact match on text + language + active sampleId first, then text + sampleId, then text alone
      const exact = all.find(
        (c) =>
          c.normalizedText === normText &&
          c.language === resolvedLang &&
          (!sampleId || c.sampleId === sampleId)
      );
      if (exact) return exact;

      if (sampleId) {
        const sameSample = all.find((c) => c.normalizedText === normText && c.sampleId === sampleId);
        if (sameSample) return sameSample;
      }

      const anyMatch = all.find((c) => c.normalizedText === normText);
      return anyMatch || null;
    } catch {
      return null;
    }
  }

  public async cacheClonedAudio(params: {
    text: string;
    language: 'hi' | 'hinglish' | 'en';
    sampleId: string;
    audioBase64: string;
    mimeType: string;
    engineName?: string;
    isPackPhrase?: boolean;
  }): Promise<void> {
    const normalizedText = normalizeCloneCacheText(params.text);
    if (!normalizedText || !params.audioBase64) return;
    try {
      const key = buildCloneCacheKey(params.text, params.language, params.sampleId);
      const sizeBytes = Math.round((params.audioBase64.length * 3) / 4);
      const record: CachedClonedAudioRecord = {
        key,
        normalizedText,
        language: params.language,
        sampleId: params.sampleId,
        audioBase64: params.audioBase64,
        mimeType: params.mimeType || 'audio/wav',
        engineName: params.engineName || 'Offline Clone Cache',
        sizeBytes,
        isPackPhrase: Boolean(params.isPackPhrase),
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
      };
      const db = await openCloneCacheDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(CLONE_CACHE_DB_STORE, 'readwrite');
        const store = tx.objectStore(CLONE_CACHE_DB_STORE);
        store.put(record);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      });
      await this.pruneCloneCacheIfNeeded();
    } catch {}
  }

  private async pruneCloneCacheIfNeeded(): Promise<void> {
    try {
      const db = await openCloneCacheDb();
      const all: CachedClonedAudioRecord[] = await new Promise((resolve) => {
        const tx = db.transaction(CLONE_CACHE_DB_STORE, 'readonly');
        const req = tx.objectStore(CLONE_CACHE_DB_STORE).getAll();
        req.onsuccess = () => {
          db.close();
          resolve((req.result || []) as CachedClonedAudioRecord[]);
        };
        req.onerror = () => {
          db.close();
          resolve([]);
        };
      });
      if (all.length <= MAX_CACHED_CLIPS) return;
      const evictable = all
        .filter((c) => !c.isPackPhrase)
        .sort((a, b) => a.lastUsedAt - b.lastUsedAt);
      const toDelete = evictable.slice(0, Math.max(0, all.length - MAX_CACHED_CLIPS));
      if (toDelete.length === 0) return;

      const db2 = await openCloneCacheDb();
      await new Promise<void>((resolve) => {
        const tx = db2.transaction(CLONE_CACHE_DB_STORE, 'readwrite');
        const store = tx.objectStore(CLONE_CACHE_DB_STORE);
        for (const item of toDelete) {
          store.delete(item.key);
        }
        tx.oncomplete = () => {
          db2.close();
          resolve();
        };
        tx.onerror = () => {
          db2.close();
          resolve();
        };
      });
    } catch {}
  }

  public async getOfflineClonePackStats(): Promise<{
    count: number;
    packCount: number;
    totalBytes: number;
  }> {
    try {
      const db = await openCloneCacheDb();
      return new Promise((resolve) => {
        const tx = db.transaction(CLONE_CACHE_DB_STORE, 'readonly');
        const req = tx.objectStore(CLONE_CACHE_DB_STORE).getAll();
        req.onsuccess = () => {
          db.close();
          const all = (req.result || []) as CachedClonedAudioRecord[];
          const packCount = all.filter((c) => c.isPackPhrase).length;
          const totalBytes = all.reduce((sum, c) => sum + (c.sizeBytes || 0), 0);
          resolve({ count: all.length, packCount, totalBytes });
        };
        req.onerror = () => {
          db.close();
          resolve({ count: 0, packCount: 0, totalBytes: 0 });
        };
      });
    } catch {
      return { count: 0, packCount: 0, totalBytes: 0 };
    }
  }

  public async clearOfflineCloneCache(): Promise<void> {
    try {
      const db = await openCloneCacheDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(CLONE_CACHE_DB_STORE, 'readwrite');
        tx.objectStore(CLONE_CACHE_DB_STORE).clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      });
    } catch {}
  }

  /**
   * Downloads genuinely synthesized cloned clips for core offline JARVIS phrases
   * from the user's connected zero-shot cloning server into local IndexedDB.
   * ZERO fake audio: requires consent, saved sample, and reachable clone server.
   */
  public async downloadOfflineClonePack(params: {
    serverUrlOverride?: string;
    speed?: number;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number, currentPhrase: string) => void;
  }): Promise<{ ok: boolean; downloaded: number; failed: number; error?: string }> {
    const serverUrl = (params.serverUrlOverride ?? this.getCloneServerUrl()).trim().replace(/\/+$/, '');
    const check = validateCloneServerUrl(serverUrl);
    if (!serverUrl || !check.ok) {
      return {
        ok: false,
        downloaded: 0,
        failed: 0,
        error: check.error || 'Pehle valid cloning server URL daalein (e.g. http://127.0.0.1:8020).',
      };
    }
    if (!this.getConsentState().confirmed) {
      return {
        ok: false,
        downloaded: 0,
        failed: 0,
        error: 'Offline voice pack download karne se pehle consent checkbox tick karein.',
      };
    }
    const samples = await this.listSamples();
    const bestSample = pickBestReferenceSample(samples);
    if (!bestSample?.audioDataUrl) {
      return {
        ok: false,
        downloaded: 0,
        failed: 0,
        error: 'Pehle kam se kam 1 voice sample record ya import karein.',
      };
    }

    let downloaded = 0;
    let failed = 0;
    const total = OFFLINE_CLONE_PACK_PHRASES.length;
    for (let i = 0; i < total; i++) {
      if (params.signal?.aborted) {
        return {
          ok: downloaded > 0,
          downloaded,
          failed,
          error: 'Download cancelled.',
        };
      }
      const phrase = OFFLINE_CLONE_PACK_PHRASES[i];
      params.onProgress?.(i, total, phrase.text);
      const res = await this.synthesizeWithCloneServer({
        text: phrase.text,
        language: phrase.lang,
        speed: params.speed ?? 1.0,
        signal: params.signal,
        serverUrlOverride: serverUrl,
        useOfflineCache: false,
        isPackPhrase: true,
      });
      if (res.ok && res.audioBase64) {
        downloaded++;
      } else {
        failed++;
        if (i === 0 && failed === 1 && !res.ok) {
          return {
            ok: false,
            downloaded: 0,
            failed: 1,
            error: res.error || 'Cloning server reachable nahi hai — server start karke dobara try karein.',
          };
        }
      }
    }
    params.onProgress?.(total, total, 'Complete');
    return {
      ok: downloaded > 0,
      downloaded,
      failed,
      error: downloaded === 0 ? 'Koi bhi clip clone server se download nahi ho paya.' : undefined,
    };
  }

  public async probeCloneServer(overrideUrl?: string): Promise<{ ok: boolean; message: string }> {
    const url = (overrideUrl !== undefined ? overrideUrl : this.getCloneServerUrl())
      .trim()
      .replace(/\/+$/, '');
    if (!url) {
      return {
        ok: false,
        message: 'Koi Voice Cloning server URL configured nahi hai. Neeche self-hosted OpenVoice v2 / Chatterbox / XTTS-v2 URL daalein.',
      };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (!isLocalOrPrivateCloneUrl(url)) {
        return {
          ok: false,
          message: 'Internet offline hai — remote cloning server reachable nahi hoga. Offline ke liye local http://127.0.0.1:8020 ya downloaded Offline Clone Pack use karein.',
        };
      }
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${url}/health`, { method: 'GET', signal: controller.signal }).finally(() =>
        clearTimeout(timer)
      );
      if (res.ok) {
        return { ok: true, message: `Cloning server connected (${url}). Genuine zero-shot synthesis ready!` };
      }
      return { ok: false, message: `Server responded HTTP ${res.status}. Expected GET /health -> 200 OK.` };
    } catch {
      return {
        ok: false,
        message: 'Cloning server unreachable hai (CORS, network, ya server band ho sakta hai).',
      };
    }
  }

  /**
   * Optional Genuine Neural Voice Cloning synthesis via a user-configured open-source server
   * (e.g. OpenVoice v2, Chatterbox Multilingual, XTTS-v2, or IndicF5 implementing POST /synthesize).
   * Supports BOTH online HTTPS servers and offline local loopback (http://127.0.0.1:8020 / LAN).
   * Every genuinely synthesized clip is cached locally in IndexedDB for offline replay.
   * Never fakes cloning — if unavailable or unconsented, returns ok:false with an honest reason.
   */
  public async synthesizeWithCloneServer(params: {
    text: string;
    language?: VoiceLanguageOption;
    speed?: number;
    signal?: AbortSignal;
    serverUrlOverride?: string;
    useOfflineCache?: boolean;
    preferCache?: boolean;
    isPackPhrase?: boolean;
  }): Promise<{
    ok: boolean;
    audioBase64?: string;
    mimeType?: string;
    error?: string;
    engineName?: string;
    fromCache?: boolean;
  }> {
    const chosenLang =
      !params.language || params.language === 'auto'
        ? detectSpeechLanguage(params.text)
        : params.language;
    const serverLang = chosenLang === 'hinglish' ? 'hi' : chosenLang;
    const allowCache = params.useOfflineCache !== false;

    const samples = await this.listSamples();
    const refSample = pickBestReferenceSample(samples);
    const activeSampleId = refSample?.id || 'default';

    // 1. Check real cached cloned audio first when explicitly requested or when remote server is offline
    const serverUrl = (params.serverUrlOverride ?? this.getCloneServerUrl()).trim().replace(/\/+$/, '');
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const remoteAndOffline = Boolean(serverUrl) && isOffline && !isLocalOrPrivateCloneUrl(serverUrl);

    if (allowCache && (params.preferCache || !serverUrl || remoteAndOffline)) {
      const hit = await this.getCachedClonedAudio(params.text, chosenLang, refSample?.id);
      if (hit?.audioBase64) {
        return {
          ok: true,
          audioBase64: hit.audioBase64,
          mimeType: hit.mimeType || 'audio/wav',
          engineName: `${hit.engineName} (Offline Cache)`,
          fromCache: true,
        };
      }
      if (!serverUrl) {
        return {
          ok: false,
          error: 'No voice cloning server URL configured and this phrase is not in the Offline Clone Cache.',
        };
      }
      if (remoteAndOffline) {
        return {
          ok: false,
          error: 'Internet offline hai aur yeh phrase Offline Clone Pack mein cached nahi hai. Naye offline sentences ke liye local clone server (http://127.0.0.1:8020) chalayein.',
        };
      }
    }

    const urlCheck = validateCloneServerUrl(serverUrl);
    if (!urlCheck.ok) {
      return { ok: false, error: urlCheck.error || 'Invalid cloning server URL.' };
    }
    const consent = this.getConsentState();
    if (!consent.confirmed) {
      return {
        ok: false,
        error: 'Voice cloning consent confirm nahi hai. Custom Voice Studio mein consent checkbox check karein.',
      };
    }
    if (!refSample?.audioDataUrl) {
      return {
        ok: false,
        error: 'Koi reference voice recording saved nahi hai. Custom Voice Studio mein pehle apni awaaz record karein.',
      };
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 24000);

    try {
      const res = await fetch(`${serverUrl}/synthesize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: params.text,
          language: serverLang,
          rawLanguage: chosenLang,
          speed: params.speed ?? 1.0,
          referenceAudioDataUrl: refSample.audioDataUrl,
          referenceMimeType: refSample.mimeType,
          consentConfirmed: true,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (allowCache) {
          const hit = await this.getCachedClonedAudio(params.text, chosenLang, refSample.id);
          if (hit?.audioBase64) {
            return {
              ok: true,
              audioBase64: hit.audioBase64,
              mimeType: hit.mimeType || 'audio/wav',
              engineName: `${hit.engineName} (Offline Cache)`,
              fromCache: true,
            };
          }
        }
        return {
          ok: false,
          error: `Cloning server returned HTTP ${res.status}.`,
        };
      }

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('audio/')) {
        const blob = await res.blob();
        const dataUrl = await this.blobToDataUrl(blob);
        const comma = dataUrl.indexOf(',');
        const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
        if (!base64) return { ok: false, error: 'Empty audio response from cloning server.' };
        const mimeType = blob.type || ct || 'audio/wav';
        void this.cacheClonedAudio({
          text: params.text,
          language: chosenLang,
          sampleId: activeSampleId,
          audioBase64: base64,
          mimeType,
          engineName: 'Custom Clone Server',
          isPackPhrase: params.isPackPhrase,
        });
        return {
          ok: true,
          audioBase64: base64,
          mimeType,
          engineName: 'Custom Clone Server',
          fromCache: false,
        };
      }

      const json = await res.json();
      if (json?.audioBase64) {
        const base64 = String(json.audioBase64);
        const mimeType = String(json.mimeType || 'audio/wav');
        const engineName = String(json.engine || 'Custom Clone Server');
        void this.cacheClonedAudio({
          text: params.text,
          language: chosenLang,
          sampleId: activeSampleId,
          audioBase64: base64,
          mimeType,
          engineName,
          isPackPhrase: params.isPackPhrase,
        });
        return {
          ok: true,
          audioBase64: base64,
          mimeType,
          engineName,
          fromCache: false,
        };
      }
      return { ok: false, error: String(json?.error || 'Invalid audio response from cloning server.') };
    } catch (err: any) {
      if (allowCache) {
        const hit = await this.getCachedClonedAudio(params.text, chosenLang, refSample.id);
        if (hit?.audioBase64) {
          return {
            ok: true,
            audioBase64: hit.audioBase64,
            mimeType: hit.mimeType || 'audio/wav',
            engineName: `${hit.engineName} (Offline Cache)`,
            fromCache: true,
          };
        }
      }
      return {
        ok: false,
        error:
          err?.name === 'AbortError'
            ? 'Cloning server timed out (24s).'
            : err?.message || 'Cloning server connection failed.',
      };
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  /**
   * Request REAL hardware microphone access and begin recording user's actual voice.
   */
  public async startRecording(onAudioLevel?: (level: number) => void): Promise<void> {
    this.stopAudio();
    this.recordedChunks = [];
    this.recordingStartTime = Date.now();

    try {
      if (speechManager.isListening()) {
        speechManager.stopRecording(false);
      }
    } catch {}

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Is browser me direct microphone recording supported nahi hai. Neeche "Import Audio File" button se apni awaaz select karein.'
      );
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        throw new Error(
          'Microphone permission OFF/Blocked hai. Address bar ya Phone Settings mein Microphone ko "Allow" karein, ya audio file import karein.'
        );
      }
    }

    const audioTracks = stream ? stream.getAudioTracks() : [];
    if (!stream || audioTracks.length === 0 || audioTracks[0].readyState === 'ended') {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      throw new Error('Microphone open nahi ho paya. Permission check karke dubara try karein.');
    }

    this.microphoneStream = stream;

    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    this.audioContext = new AudioContextClass();
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume().catch(() => {});
    }

    const source = this.audioContext.createMediaStreamSource(stream);
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 1024;
    source.connect(this.analyser);

    if (onAudioLevel) {
      const pcmData = new Uint8Array(this.analyser.frequencyBinCount);
      const updateMeter = () => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(pcmData);
        let sum = 0;
        for (let i = 0; i < pcmData.length; i++) {
          sum += pcmData[i];
        }
        onAudioLevel(sum / pcmData.length / 255);
        this.animFrameId = requestAnimationFrame(updateMeter);
      };
      updateMeter();
    }

    const mimeTypes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    let chosenMime = '';
    for (const m of mimeTypes) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
        chosenMime = m;
        break;
      }
    }

    this.mediaRecorder = chosenMime
      ? new MediaRecorder(stream, { mimeType: chosenMime })
      : new MediaRecorder(stream);

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.recordedChunks.push(event.data);
      }
    };

    this.mediaRecorder.start(100);
  }

  public async stopRecording(): Promise<{
    blob: Blob;
    audioUrl: string;
    pitchHz: number;
    calibratedPitch: number;
    calibratedRate: number;
    durationSec: number;
    avgRms: number;
    qualityNote: string;
  }> {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    const elapsedSec = Math.max(
      1.0,
      Number(((Date.now() - this.recordingStartTime) / 1000).toFixed(1))
    );

    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        if (this.microphoneStream) {
          this.microphoneStream.getTracks().forEach((t) => t.stop());
          this.microphoneStream = null;
        }
        reject(new Error('Microphone recording active nahi thi. Kripya dobara record karein.'));
        return;
      }

      this.mediaRecorder.onstop = async () => {
        try {
          const blob = new Blob(this.recordedChunks, {
            type: this.mediaRecorder?.mimeType || 'audio/webm',
          });

          if (this.microphoneStream) {
            this.microphoneStream.getTracks().forEach((t) => t.stop());
            this.microphoneStream = null;
          }

          if (blob.size === 0) {
            reject(new Error('Microphone se koi audio receive nahi hui.'));
            return;
          }

          const audioUrl = await this.blobToDataUrl(blob);
          const analysis = await this.analyzeAudioAcoustics(blob, elapsedSec);

          resolve({
            blob,
            audioUrl,
            ...analysis,
          });
        } catch (err) {
          reject(err);
        } finally {
          if (this.audioContext && this.audioContext.state !== 'closed') {
            this.audioContext.close().catch(() => {});
            this.audioContext = null;
          }
        }
      };

      try {
        this.mediaRecorder.stop();
      } catch (err) {
        reject(err);
      }
    });
  }

  public async absorbAudioFile(file: File): Promise<{
    blob: Blob;
    audioUrl: string;
    pitchHz: number;
    calibratedPitch: number;
    calibratedRate: number;
    durationSec: number;
    avgRms: number;
    qualityNote: string;
  }> {
    this.stopAudio();
    const audioUrl = await this.blobToDataUrl(file);
    const analysis = await this.analyzeAudioAcoustics(file, 4.0);

    return {
      blob: file,
      audioUrl,
      ...analysis,
    };
  }

  private async analyzeAudioAcoustics(
    blob: Blob,
    fallbackDuration: number = 3.0
  ): Promise<{
    pitchHz: number;
    calibratedPitch: number;
    calibratedRate: number;
    durationSec: number;
    avgRms: number;
    qualityNote: string;
  }> {
    try {
      const arrayBuffer = await blob.arrayBuffer();
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const offlineCtx = new AudioContextClass();
      const audioBuffer = await offlineCtx.decodeAudioData(arrayBuffer);
      await offlineCtx.close();

      const durationSec = Math.max(0.5, Number(audioBuffer.duration.toFixed(1)));
      const channelData = audioBuffer.getChannelData(0);
      const sampleRate = audioBuffer.sampleRate;

      let pitchSum = 0;
      let pitchCount = 0;
      let totalRmsSum = 0;
      let rmsCount = 0;

      const frameSize = 2048;
      const stepSize = 1024;

      for (let i = 0; i < channelData.length - frameSize; i += stepSize) {
        const frame = channelData.subarray(i, i + frameSize);
        let energy = 0;
        for (let j = 0; j < frame.length; j++) {
          energy += frame[j] * frame[j];
        }
        const rms = Math.sqrt(energy / frame.length);
        totalRmsSum += rms;
        rmsCount++;
        if (energy < 0.01) continue;

        const fundamental = this.autoCorrelatePitch(frame, sampleRate);
        if (fundamental >= 70 && fundamental <= 350) {
          pitchSum += fundamental;
          pitchCount++;
        }
      }

      const avgRms = rmsCount > 0 ? Number((totalRmsSum / rmsCount).toFixed(4)) : 0;
      const pitchHz = pitchCount > 0 ? Math.round(pitchSum / pitchCount) : 122;

      let calibratedPitch = Number((pitchHz / 125).toFixed(2));
      calibratedPitch = Math.max(0.8, Math.min(1.25, calibratedPitch));

      let energyPeaks = 0;
      const peakWindow = 2048;
      let lastPeak = false;
      for (let i = 0; i < channelData.length - peakWindow; i += peakWindow) {
        let frameEnergy = 0;
        for (let j = 0; j < peakWindow; j++) {
          frameEnergy += Math.abs(channelData[i + j]);
        }
        const isPeak = frameEnergy > 35;
        if (isPeak && !lastPeak) energyPeaks++;
        lastPeak = isPeak;
      }

      const syllablesPerSecond = energyPeaks / durationSec;
      let calibratedRate = 1.0;
      if (syllablesPerSecond > 4.5) calibratedRate = 1.08;
      else if (syllablesPerSecond < 2.5 && syllablesPerSecond > 0) calibratedRate = 0.95;

      const qualityNote =
        durationSec < 5
          ? 'Short sample (<5s) — record 6–15s for better cloning quality.'
          : avgRms < 0.015
          ? 'Low volume detected — speak slightly closer to the microphone.'
          : avgRms > 0.35
          ? 'Audio may be loud/clipping — move the phone slightly back.'
          : 'Good clarity and duration for voice cloning reference.';

      return { pitchHz, calibratedPitch, calibratedRate, durationSec, avgRms, qualityNote };
    } catch {
      return {
        pitchHz: 122,
        calibratedPitch: 1.0,
        calibratedRate: 1.0,
        durationSec: fallbackDuration,
        avgRms: 0,
        qualityNote: 'Audio saved (acoustic decoder unavailable in this browser).',
      };
    }
  }

  private autoCorrelatePitch(buffer: Float32Array, sampleRate: number): number {
    const SIZE = buffer.length;
    let rms = 0;
    for (let i = 0; i < SIZE; i++) rms += buffer[i] * buffer[i];
    rms = Math.sqrt(rms / SIZE);
    if (rms < 0.01) return -1;

    let r1 = 0;
    let r2 = SIZE - 1;
    const thres = 0.2;
    for (let i = 0; i < SIZE / 2; i++) {
      if (Math.abs(buffer[i]) < thres) {
        r1 = i;
        break;
      }
    }
    for (let i = 1; i < SIZE / 2; i++) {
      if (Math.abs(buffer[SIZE - i]) < thres) {
        r2 = SIZE - i;
        break;
      }
    }

    const trimmed = buffer.subarray(r1, r2);
    const c = new Float32Array(trimmed.length);
    for (let i = 0; i < trimmed.length; i++) {
      for (let j = 0; j < trimmed.length - i; j++) {
        c[i] = c[i] + trimmed[j] * trimmed[j + i];
      }
    }

    let d = 0;
    while (d + 1 < c.length && c[d] > c[d + 1]) d++;
    let maxval = -1;
    let maxpos = -1;
    for (let i = d; i < trimmed.length; i++) {
      if (c[i] > maxval) {
        maxval = c[i];
        maxpos = i;
      }
    }
    const T0 = maxpos;
    if (T0 > 0 && c[0] > 0 && maxval / c[0] > 0.35) {
      return sampleRate / T0;
    }
    return -1;
  }

  private blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  public playAudio(dataUrl: string, onEnded?: () => void): void {
    this.stopAudio();
    if (!dataUrl) {
      if (onEnded) onEnded();
      return;
    }
    this.currentAudioElement = new Audio(dataUrl);
    this.currentAudioElement.onended = () => {
      this.currentAudioElement = null;
      if (onEnded) onEnded();
    };
    this.currentAudioElement.play().catch(() => {
      if (onEnded) onEnded();
    });
  }

  public stopAudio(): void {
    if (this.currentAudioElement) {
      this.currentAudioElement.pause();
      this.currentAudioElement = null;
    }
  }

  /**
   * Honest Custom VoiceProfile builder — NEVER labels pitch/rate tuning as "Neural clone".
   */
  public createClonedVoiceProfile(userName: string, cloneData: ClonedVoiceData): VoiceProfile {
    const isGenuineServerClone =
      cloneData.engineType === 'neural_clone_server' && Boolean(cloneData.cloneServerUrl);
    const labelBase = cloneData.profileName?.trim() || `${userName}'s Voice`;
    return {
      id: 'cloned-user-voice',
      name: isGenuineServerClone
        ? `${labelBase} (Clone Server)`
        : `${labelBase} (Pitch/Rate Calibration)`,
      description: isGenuineServerClone
        ? `Zero-shot cloning via configured server (${cloneData.cloneServerUrl}) · reference ${cloneData.sampleDurationSec || '?'}s`
        : `Acoustic pitch/rate calibration only (${cloneData.pitchHz || 122}Hz, ${cloneData.calibratedPitch}x pitch, ${cloneData.calibratedRate}x speed) — NOT neural voice cloning`,
      type: 'clone',
      pitch: cloneData.calibratedPitch,
      rate: cloneData.calibratedRate,
      volume: 1.0,
      lang: cloneData.languagePreference === 'hi' ? 'hi-IN' : 'en-IN',
      isCustom: true,
      clonedData: cloneData,
    };
  }
}

export const voiceCloneManager = new VoiceCloneManager();
