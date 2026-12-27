// Gemini / maintainer note: selects available system/native TTS voices. Actual Hindi/male/offline voice support depends on installed Android voice data.
import { VoiceProfile, VoiceStyle } from '../types/jarvis';
import { soundEffects } from './SoundEffects';
import { audioFocusManager } from './AudioFocusManager';
import {
  classifyApiFailure,
  ClientApiErrorType,
  getApiEndpointCandidates,
  isAuthGateUrlOrBody,
  isRelativeEndpointAuthoritativeResponse,
  nativeHttpRequestViaBridge,
  shouldRetryTransientFailure,
} from '../utils/apiOrigin';
import {
  prepareNaturalSpeechText as normalizeSpeechText,
  resolveFullSpokenText,
  splitIntoSpeechChunks,
} from '../utils/speechText';

export function applyVoiceStyleModifiers(
  pitch: number,
  rate: number,
  style: VoiceStyle = 'normal'
): { pitch: number; rate: number } {
  const clamp = (val: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number(val.toFixed(2))));

  if (style === 'calm') {
    return {
      pitch: clamp((pitch || 1.0) * 0.96, 0.55, 1.5),
      rate: clamp((rate || 1.0) * 0.9, 0.55, 1.5),
    };
  }
  if (style === 'energetic') {
    return {
      pitch: clamp((pitch || 1.0) * 1.04, 0.55, 1.55),
      rate: clamp((rate || 1.0) * 1.08, 0.55, 1.55),
    };
  }
  return {
    pitch: clamp(pitch || 1.0, 0.55, 1.55),
    rate: clamp(rate || 1.0, 0.55, 1.55),
  };
}

// Tiny 44-byte silent WAV data URI used to unlock mobile HTMLAudioElement on user tap/submit
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export const DEFAULT_VOICES: VoiceProfile[] = [
  {
    id: 'jarvis-default',
    name: 'Jarvis (Natural Male)',
    description: '100% Natural human Male voice (Hindi, Hinglish & English)',
    type: 'jarvis',
    pitch: 1.0,
    rate: 1.0,
    volume: 1.0,
    lang: 'hi-IN',
  },
  {
    id: 'friday-cyber',
    name: 'Friday (Sweet Young Girl)',
    description: 'Warm, natural young girl voice (Hindi, Hinglish & English)',
    type: 'friday',
    pitch: 1.0,
    rate: 1.0,
    volume: 1.0,
    lang: 'hi-IN',
  },
];

interface CachedTTSAudio {
  base64: string;
  mimeType: string;
  isNeuralHuman?: boolean;
}

export interface DetailedSystemVoice {
  voiceURI: string;
  name: string;
  lang: string;
  gender: 'Male' | 'Female' | 'Natural';
  engine: 'Browser SpeechSynthesis' | 'Android Native TTS';
  localService: boolean;
  rawBrowserVoice?: SpeechSynthesisVoice;
}

const ALLOW_OFFLINE_DEVICE_TTS_KEY = 'jarvis_allow_offline_device_tts';

interface StreamingSpeechSession {
  reqId: number;
  processedRawLength: number;
  spokenAny: boolean;
  queue: Promise<void>;
  active: boolean;
  hasCodeBlock: boolean;
  profile: VoiceProfile;
}

class VoiceManager {
  private currentProfile: VoiceProfile = DEFAULT_VOICES[0];
  private customProfiles: VoiceProfile[] = [];
  private isSpeakingState: boolean = false;
  private onSpeakingChangeCallbacks: ((speaking: boolean) => void)[] = [];
  private onVoiceNoticeCallbacks: ((notice: string) => void)[] = [];
  private lastEngineNotice: string = '';
  private availableVoices: SpeechSynthesisVoice[] = [];
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private currentAudioElement: HTMLAudioElement | null = null;
  private sharedAudioElement: HTMLAudioElement | null = null;
  private webAudioCtx: AudioContext | null = null;
  private activeSourceNode: AudioBufferSourceNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputAnalyserData: Uint8Array<ArrayBuffer> | null = null;
  private isAudioUnlocked: boolean = false;
  private isSharedAudioElementUnlocked: boolean = false;
  private isUnlockingSharedAudio: boolean = false;
  private ttsAudioCache: Map<string, CachedTTSAudio> = new Map();
  private ttsPendingPromises: Map<string, Promise<CachedTTSAudio | null>> = new Map();
  private voicesLoaded: boolean = false;
  private selectedSystemVoiceURI: string | null = null;
  private allowOfflineDeviceFallback: boolean = false;
  private voiceReadyListeners: (() => void)[] = [];
  private speakRequestId: number = 0;
  private neuralTtsUnavailableUntil: number = 0;
  private neuralTtsConfirmedWorking: boolean = false;
  private activeNativeAbortFn: (() => void) | null = null;
  private activeHtmlAudioAbortFn: (() => void) | null = null;
  private activeTtsAbortControllers: Set<AbortController> = new Set();
  private voiceStyle: VoiceStyle = 'normal';
  private streamingSession: StreamingSpeechSession | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.allowOfflineDeviceFallback =
          localStorage.getItem(ALLOW_OFFLINE_DEVICE_TTS_KEY) === 'true';
      } catch {
        this.allowOfflineDeviceFallback = false;
      }
      this.selectedSystemVoiceURI = null;

      if ('speechSynthesis' in window) {
        this.loadVoices();

        window.speechSynthesis.onvoiceschanged = () => {
          this.loadVoices();
        };

        setTimeout(() => {
          if (!this.voicesLoaded || this.availableVoices.length === 0) {
            this.loadVoices();
          }
        }, 250);
      }

      // Automatically unlock Web Audio & HTMLAudio on genuine user activation (click/touchend/pointerdown)
      const unlockHandler = () => {
        this.unlockAudio();
      };
      window.addEventListener('pointerdown', unlockHandler, { passive: true });
      window.addEventListener('touchstart', unlockHandler, { passive: true });
      window.addEventListener('touchend', unlockHandler, { passive: true });
      window.addEventListener('click', unlockHandler, { passive: true });
      window.addEventListener('keydown', unlockHandler, { passive: true });
      window.addEventListener('jarvis-audio-focus-lost', () => {
        this.stop();
      });
      window.addEventListener('online', () => {
        this.neuralTtsUnavailableUntil = 0;
      });
    }
  }

  /**
   * Synchronously unlocks Web Audio API, HTMLAudioElement, and SpeechSynthesis during any user gesture.
   * Because Web Audio API AudioContext stays unlocked for the entire session once resumed,
   * JARVIS can automatically speak responses after async AI commands without needing a second click!
   */
  public unlockAudio() {
    if (typeof window === 'undefined') return;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        if (!this.webAudioCtx || this.webAudioCtx.state === 'closed') {
          this.webAudioCtx = new AudioCtx();
        }
        if (this.webAudioCtx.state === 'suspended') {
          this.webAudioCtx
            .resume()
            .then(() => {
              if (this.webAudioCtx?.state === 'running') {
                this.isAudioUnlocked = true;
              }
            })
            .catch(() => {});
        }
        if (this.webAudioCtx.state === 'running') {
          if (!this.isAudioUnlocked) {
            const buffer = this.webAudioCtx.createBuffer(1, 1, 22050);
            const source = this.webAudioCtx.createBufferSource();
            source.buffer = buffer;
            source.connect(this.webAudioCtx.destination);
            source.start(0);
          }
          this.isAudioUnlocked = true;
        }
      }
    } catch {}

    try {
      if ('speechSynthesis' in window && window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {}

    try {
      if (!this.sharedAudioElement && typeof Audio !== 'undefined') {
        this.sharedAudioElement = new Audio();
        this.sharedAudioElement.dataset.jarvisTts = 'true';
        this.sharedAudioElement.preload = 'auto';
      }
      if (this.sharedAudioElement) {
        this.sharedAudioElement.muted = false;
        if (this.sharedAudioElement.volume === 0) {
          this.sharedAudioElement.volume = 1.0;
        }
        // Unlock the actual sharedAudioElement instance inside user gesture so async AI TTS auto-plays with sound
        if (
          !this.isSharedAudioElementUnlocked &&
          !this.isUnlockingSharedAudio &&
          !this.isSpeakingState &&
          this.currentAudioElement !== this.sharedAudioElement &&
          this.sharedAudioElement.paused
        ) {
          this.isUnlockingSharedAudio = true;
          const el = this.sharedAudioElement;
          el.muted = false;
          el.volume = 0.01;
          el.src = SILENT_WAV_DATA_URI;
          const p = el.play();
          if (p !== undefined) {
            p.then(() => {
              this.isUnlockingSharedAudio = false;
              this.isAudioUnlocked = true;
              this.isSharedAudioElementUnlocked = true;
              if (this.currentAudioElement !== el && !this.isSpeakingState) {
                try {
                  el.pause();
                  el.currentTime = 0;
                  el.volume = 1.0;
                } catch {}
              }
            }).catch(() => {
              this.isUnlockingSharedAudio = false;
              try {
                if (this.currentAudioElement !== el && !this.isSpeakingState) {
                  el.volume = 1.0;
                }
              } catch {}
            });
          } else {
            this.isUnlockingSharedAudio = false;
            this.isSharedAudioElementUnlocked = true;
            el.volume = 1.0;
          }
        }
      }
    } catch {
      this.isUnlockingSharedAudio = false;
    }
  }

  private loadVoices() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const v = window.speechSynthesis.getVoices();
      if (v && v.length > 0) {
        this.availableVoices = v;
        this.voicesLoaded = true;
        this.notifyVoiceReady();
      }
    }
  }

  private notifyVoiceReady() {
    this.voiceReadyListeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  public onVoicesReady(callback: () => void): () => void {
    if (this.voicesLoaded && this.availableVoices.length > 0) {
      callback();
    }
    this.voiceReadyListeners.push(callback);
    return () => {
      this.voiceReadyListeners = this.voiceReadyListeners.filter((fn) => fn !== callback);
    };
  }

  public async ensureVoicesLoaded(timeoutMs = 350): Promise<SpeechSynthesisVoice[]> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return [];
    }

    const current = window.speechSynthesis.getVoices();
    if (current && current.length > 0) {
      this.availableVoices = current;
      this.voicesLoaded = true;
      return current;
    }

    return new Promise((resolve) => {
      let resolved = false;

      const finish = () => {
        if (resolved) return;
        resolved = true;
        this.loadVoices();
        resolve(this.availableVoices);
      };

      const handler = () => {
        finish();
      };

      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.addEventListener('voiceschanged', handler, { once: true });
      }

      setTimeout(finish, timeoutMs);
    });
  }

  public getAvailableSystemVoices(): SpeechSynthesisVoice[] {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const live = window.speechSynthesis.getVoices();
      if (live && live.length > 0) {
        this.availableVoices = live;
        this.voicesLoaded = true;
      }
    }
    return this.availableVoices;
  }

  public isVoiceDefinitivelyFemale(voiceOrName?: SpeechSynthesisVoice | string | null): boolean {
    const raw = typeof voiceOrName === 'string' ? voiceOrName : voiceOrName?.name || voiceOrName?.voiceURI || '';
    const lower = raw.toLowerCase();
    if (!lower) return false;

    // Fast-path: If voice name/URI explicitly matches definitive male voice tokens, it is NOT female!
    if (
      lower.includes('male') ||
      lower.includes('guy') ||
      lower.includes('man') ||
      lower.includes('hid') ||
      lower.includes('hie') ||
      lower.includes('enc') ||
      lower.includes('end') ||
      lower.includes('rjs') ||
      lower.includes('gbd') ||
      lower.includes('iom') ||
      lower.includes('tpc') ||
      lower.includes('madhur') ||
      lower.includes('prabhat') ||
      lower.includes('ravi') ||
      lower.includes('rishi') ||
      lower.includes('tarun') ||
      lower.includes('madhav') ||
      lower.includes('hemant') ||
      lower.includes('daniel') ||
      lower.includes('david') ||
      lower.includes('george') ||
      lower.includes('oliver') ||
      lower.includes('james') ||
      lower.includes('alex') ||
      lower.includes('mark') ||
      lower.includes('brian') ||
      lower.includes('neil') ||
      lower.includes('fred') ||
      lower.includes('arthur') ||
      lower.includes('tom')
    ) {
      return false;
    }

    return (
      lower.includes('female') ||
      lower.includes('woman') ||
      lower.includes('girl') ||
      lower.includes('swara') ||
      lower.includes('neerja') ||
      lower.includes('heera') ||
      lower.includes('kalpana') ||
      lower.includes('veena') ||
      lower.includes('aditi') ||
      lower.includes('lekha') ||
      lower.includes('samantha') ||
      lower.includes('victoria') ||
      lower.includes('zira') ||
      lower.includes('karen') ||
      lower.includes('serena') ||
      lower.includes('susan') ||
      lower.includes('cynthia') ||
      lower.includes('fiona') ||
      lower.includes('moira') ||
      lower.includes('tessa') ||
      lower.includes('kyoko') ||
      lower.includes('yuna') ||
      lower.includes('hia') ||
      lower.includes('hic') ||
      lower.includes('cfh') ||
      lower.includes('ena') ||
      lower.includes('ene') ||
      lower.includes('cdd') ||
      lower.includes('iof') ||
      lower.includes('sfg') ||
      lower.includes('google us english') ||
      lower.includes('google uk english female') ||
      (lower.includes('google') && lower.includes('हिन्दी') && !lower.includes('hid') && !lower.includes('hie')) ||
      (lower.includes('google') && lower.includes('hindi') && !lower.includes('hid') && !lower.includes('hie'))
    );
  }

  public isVoiceDefinitivelyMale(voiceOrName?: SpeechSynthesisVoice | string | null): boolean {
    const raw = typeof voiceOrName === 'string' ? voiceOrName : voiceOrName?.name || voiceOrName?.voiceURI || '';
    const lower = raw.toLowerCase();
    if (!lower) return false;

    // Check definitive male voice indicators first
    const hasMaleIndicator =
      lower.includes('male') ||
      lower.includes('guy') ||
      lower.includes('man') ||
      lower.includes('madhur') ||
      lower.includes('prabhat') ||
      lower.includes('ravi') ||
      lower.includes('rishi') ||
      lower.includes('tarun') ||
      lower.includes('madhav') ||
      lower.includes('hemant') ||
      lower.includes('daniel') ||
      lower.includes('david') ||
      lower.includes('george') ||
      lower.includes('oliver') ||
      lower.includes('james') ||
      lower.includes('alex') ||
      lower.includes('mark') ||
      lower.includes('brian') ||
      lower.includes('neil') ||
      lower.includes('fred') ||
      lower.includes('arthur') ||
      lower.includes('tom') ||
      lower.includes('uk english male') ||
      lower.includes('hid') ||
      lower.includes('hie') ||
      lower.includes('enc') ||
      lower.includes('end') ||
      lower.includes('iom') ||
      lower.includes('tpc') ||
      lower.includes('rjs') ||
      lower.includes('gbd');

    if (hasMaleIndicator) return true;
    if (this.isVoiceDefinitivelyFemale(voiceOrName)) return false;
    return false;
  }

  public detectVoiceGender(name?: string | null): 'Male' | 'Female' | 'Natural' {
    if (this.isVoiceDefinitivelyMale(name)) {
      return 'Male';
    }
    if (this.isVoiceDefinitivelyFemale(name)) {
      return 'Female';
    }
    return 'Natural';
  }

  public getDetailedSystemVoices(): DetailedSystemVoice[] {
    const results: DetailedSystemVoice[] = [];
    const seenURIs = new Set<string>();

    // 1. Load Browser SpeechSynthesisVoices
    const browserVoices = this.getAvailableSystemVoices();
    for (const v of browserVoices) {
      const uri = v.voiceURI || `${v.name}::${v.lang}`;
      if (seenURIs.has(uri)) continue;
      seenURIs.add(uri);
      results.push({
        voiceURI: uri,
        name: v.name || uri,
        lang: (v.lang || 'en-IN').replace('_', '-'),
        gender: this.detectVoiceGender(v.name),
        engine: 'Browser SpeechSynthesis',
        localService: Boolean(v.localService),
        rawBrowserVoice: v,
      });
    }

    // 2. Load Android Native TTS Voices if available in APK Bridge
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.getNativeTtsVoices === 'function') {
        try {
          const rawJson = w.JarvisAndroid.getNativeTtsVoices();
          if (rawJson) {
            const nativeList = JSON.parse(rawJson);
            if (Array.isArray(nativeList)) {
              for (const nv of nativeList) {
                const uri = `android_native:${nv.name}`;
                if (seenURIs.has(uri)) continue;
                seenURIs.add(uri);
                results.push({
                  voiceURI: uri,
                  name: nv.displayName || nv.name,
                  lang: String(nv.lang || 'en-IN').replace('_', '-'),
                  gender:
                    nv.gender === 'Male' || nv.gender === 'Female'
                      ? nv.gender
                      : this.detectVoiceGender(nv.name),
                  engine: 'Android Native TTS',
                  localService:
                    nv.localService !== undefined
                      ? Boolean(nv.localService)
                      : !Boolean(nv.networkRequired),
                });
              }
            }
          }
        } catch (e) {
          console.warn('Failed to parse Android native TTS voices:', e);
        }
      }
    }

    // Sort Hindi & Indian English voices to the top for convenience
    return results.sort((a, b) => {
      const aIn = a.lang.includes('IN') || a.lang.startsWith('hi') ? 0 : 1;
      const bIn = b.lang.includes('IN') || b.lang.startsWith('hi') ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      return a.name.localeCompare(b.name);
    });
  }

  public getAllProfiles(): VoiceProfile[] {
    return [...DEFAULT_VOICES, ...this.customProfiles];
  }

  public setCustomProfiles(profiles: VoiceProfile[]) {
    const cloned = this.customProfiles.find((p) => p.type === 'clone');
    const filtered = profiles.filter((p) => p.type !== 'clone');
    this.customProfiles = cloned ? [cloned, ...filtered] : filtered;
  }

  public registerClonedVoice(profile: VoiceProfile) {
    const existingIndex = this.customProfiles.findIndex(
      (p) => p.id === profile.id || p.type === 'clone'
    );
    if (existingIndex >= 0) {
      this.customProfiles[existingIndex] = profile;
    } else {
      this.customProfiles.unshift(profile);
    }
    if (this.currentProfile.id === profile.id || this.currentProfile.type === 'clone') {
      this.currentProfile = profile;
    }
  }

  public getClonedVoice(): VoiceProfile | undefined {
    return this.customProfiles.find((p) => p.type === 'clone');
  }

  public addCustomVoice(profile: Omit<VoiceProfile, 'id' | 'isCustom'>): VoiceProfile {
    const newProfile: VoiceProfile = {
      ...profile,
      id: `custom-${Date.now()}`,
      isCustom: true,
    };
    this.customProfiles.push(newProfile);
    return newProfile;
  }

  public deleteCustomVoice(id: string) {
    this.customProfiles = this.customProfiles.filter((p) => p.id !== id);
    if (this.currentProfile.id === id) {
      this.currentProfile = DEFAULT_VOICES[0];
    }
  }

  public setVoiceProfile(id: string) {
    const found = this.getAllProfiles().find((p) => p.id === id);
    if (found) {
      const profileChanged = this.currentProfile?.id !== found.id;
      this.currentProfile = { ...found };
      if (profileChanged) {
        this.neuralTtsUnavailableUntil = 0;
      }
      if (this.streamingSession && this.streamingSession.active && !this.streamingSession.spokenAny) {
        this.streamingSession.profile = { ...found };
      }
    }
  }

  public setSelectedSystemVoiceURI(_voiceURI: string | null) {
    // Mobile / OS device voices are disabled so JARVIS never switches away from Neural Voice.
    this.selectedSystemVoiceURI = null;
  }

  public getSelectedSystemVoiceURI(): string | null {
    return this.selectedSystemVoiceURI;
  }

  public getCurrentProfile(): VoiceProfile {
    return this.currentProfile;
  }

  public updateVoiceParameters(params: { pitch?: number; rate?: number; volume?: number; style?: VoiceStyle }) {
    if (params.style) {
      this.voiceStyle = params.style;
    }
    if (this.currentProfile.type === 'clone' && this.currentProfile.clonedData) {
      this.currentProfile = {
        ...this.currentProfile,
        pitch: this.currentProfile.clonedData.calibratedPitch ?? params.pitch ?? 1.0,
        rate: this.currentProfile.clonedData.calibratedRate ?? params.rate ?? 1.0,
        volume: params.volume ?? this.currentProfile.volume ?? 1.0,
      };
      return;
    }
    this.currentProfile = {
      ...this.currentProfile,
      ...(params.pitch !== undefined ? { pitch: params.pitch } : {}),
      ...(params.rate !== undefined ? { rate: params.rate } : {}),
      ...(params.volume !== undefined ? { volume: params.volume } : {}),
    };
  }

  public setAllowOfflineDeviceFallback(allow: boolean) {
    this.allowOfflineDeviceFallback = Boolean(allow);
    if (typeof window !== 'undefined') {
      try {
        if (this.allowOfflineDeviceFallback) {
          localStorage.setItem(ALLOW_OFFLINE_DEVICE_TTS_KEY, 'true');
        } else {
          localStorage.removeItem(ALLOW_OFFLINE_DEVICE_TTS_KEY);
        }
      } catch {}
    }
  }

  public getAllowOfflineDeviceFallback(): boolean {
    return this.allowOfflineDeviceFallback;
  }

  public onVoiceNotice(cb: (notice: string) => void): () => void {
    this.onVoiceNoticeCallbacks.push(cb);
    return () => {
      this.onVoiceNoticeCallbacks = this.onVoiceNoticeCallbacks.filter((c) => c !== cb);
    };
  }

  private emitVoiceNotice(msg: string) {
    this.lastEngineNotice = msg;
    this.onVoiceNoticeCallbacks.forEach((cb) => {
      try {
        cb(msg);
      } catch {}
    });
  }

  public setVoiceStyle(style: VoiceStyle = 'normal') {
    this.voiceStyle = style;
  }

  public getVoiceStyle(): VoiceStyle {
    return this.voiceStyle;
  }

  public onSpeakingChange(cb: (speaking: boolean) => void) {
    this.onSpeakingChangeCallbacks.push(cb);
    return () => {
      this.onSpeakingChangeCallbacks = this.onSpeakingChangeCallbacks.filter((c) => c !== cb);
    };
  }

  /**
   * Returns real-time normalized Web Audio speech output amplitude (0..1) when active.
   * Returns 0 cleanly when idle or playing via native Android MediaPlayer.
   */
  public getOutputAudioLevel(): number {
    if (!this.isSpeakingState || !this.outputAnalyser || !this.outputAnalyserData) {
      return 0;
    }
    try {
      this.outputAnalyser.getByteTimeDomainData(this.outputAnalyserData);
      let sumSq = 0;
      const arr = this.outputAnalyserData;
      for (let i = 0; i < arr.length; i++) {
        const norm = (arr[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / arr.length);
      return Math.max(0, Math.min(1, rms * 2.8));
    } catch {
      return 0;
    }
  }

  public markNeuralTtsAvailable() {
    this.neuralTtsConfirmedWorking = true;
    this.neuralTtsUnavailableUntil = 0;
    if (this.lastEngineNotice) {
      this.emitVoiceNotice('');
    } else {
      this.lastEngineNotice = '';
    }
  }

  public getLastEngineNotice(): string {
    return this.lastEngineNotice;
  }

  public resetNeuralTtsState() {
    this.neuralTtsUnavailableUntil = 0;
    if (this.lastEngineNotice) {
      this.emitVoiceNotice('');
    } else {
      this.lastEngineNotice = '';
    }
  }

  public markNeuralTtsUnavailable(cooldownMs: number = 15_000) {
    this.neuralTtsConfirmedWorking = false;
    this.neuralTtsUnavailableUntil = Date.now() + Math.max(5_000, cooldownMs);
  }

  private notifySpeaking(speaking: boolean) {
    const changed = this.isSpeakingState !== speaking;
    this.isSpeakingState = speaking;
    if (typeof window !== 'undefined') {
      try {
        (window as any).JarvisAndroid?.setJsVoiceSpeaking?.(speaking);
      } catch {}
    }
    if (speaking) {
      if (typeof window !== 'undefined') {
        try {
          (window as any).JarvisAndroid?.unmuteMusicForTts?.();
        } catch {}
      }
      audioFocusManager.acquireFocus('speaking');
    } else {
      audioFocusManager.releaseFocus('speaking', false);
    }
    if (changed) {
      this.onSpeakingChangeCallbacks.forEach((cb) => cb(speaking));
    }
  }

  public isSpeaking(): boolean {
    return this.isSpeakingState;
  }

  private cancelPlaybackOnly() {
    this.speakRequestId++;
    if (this.streamingSession) {
      this.streamingSession.active = false;
      this.streamingSession = null;
    }
    if (this.activeTtsAbortControllers.size > 0) {
      for (const ctrl of this.activeTtsAbortControllers) {
        try {
          ctrl.abort();
        } catch {}
      }
      this.activeTtsAbortControllers.clear();
    }
    if (this.activeNativeAbortFn) {
      const abortFn = this.activeNativeAbortFn;
      this.activeNativeAbortFn = null;
      try {
        abortFn();
      } catch {}
    }
    if (this.activeSourceNode) {
      try {
        this.activeSourceNode.stop();
        this.activeSourceNode.disconnect();
      } catch {}
      this.activeSourceNode = null;
    }
    if (this.activeHtmlAudioAbortFn) {
      const htmlAbortFn = this.activeHtmlAudioAbortFn;
      this.activeHtmlAudioAbortFn = null;
      try {
        htmlAbortFn();
      } catch {}
    }
    if (this.currentAudioElement) {
      try {
        this.currentAudioElement.pause();
      } catch {}
      this.currentAudioElement = null;
    }
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.stopNativeNeuralAudio === 'function') {
        try {
          w.JarvisAndroid.stopNativeNeuralAudio();
        } catch {}
      }
      if (w.JarvisAndroid && typeof w.JarvisAndroid.stopNativeTts === 'function') {
        try {
          w.JarvisAndroid.stopNativeTts();
        } catch {}
      }
      if ('speechSynthesis' in window) {
        try {
          if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
            window.speechSynthesis.cancel();
          }
        } catch {}
        this.currentUtterance = null;
      }
    }
  }

  public stop() {
    this.cancelPlaybackOnly();
    this.notifySpeaking(false);
  }

  /**
   * Speaks a single chunk via Android Native TextToSpeech engine when running inside the Android APK.
   * Listens to both DOM CustomEvents (`jarvis-native-tts-*`) dispatched by MainActivity.java
   * and legacy `window.onJarvisTts*` hooks so chunk completion resolves accurately without 15s stalls.
   */
  private speakWithAndroidNativeTTS(
    naturalText: string,
    voiceNameOrURI: string | null | undefined,
    lang: string,
    pitch: number,
    rate: number,
    reqId: number
  ): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    const w = window as any;
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.speakNativeTts !== 'function') {
      return Promise.resolve(false);
    }
    if (reqId !== this.speakRequestId) return Promise.resolve(false);

    return new Promise<boolean>((resolve) => {
      let finished = false;
      const cleanVoiceName = voiceNameOrURI
        ? voiceNameOrURI.replace(/^(?:android_native:|android_tts::)/, '')
        : '';

      const effectiveRate = Math.max(0.6, Math.min(1.5, rate || 1.0));
      const dynamicTimeoutMs = Math.max(
        25000,
        Math.round((naturalText.length / Math.max(0.5, effectiveRate)) * 240) + 12000
      );

      let timeoutId = 0;
      const finish = (ok: boolean) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeoutId);
        if (this.activeNativeAbortFn === abortHandler) {
          this.activeNativeAbortFn = null;
        }
        window.removeEventListener('jarvis-native-tts-start', handleStart);
        window.removeEventListener('jarvis-native-tts-end', handleEnd);
        window.removeEventListener('jarvis-native-tts-error', handleError);
        if (w.onJarvisTtsStart === handleStart) w.onJarvisTtsStart = undefined;
        if (w.onJarvisTtsEnd === handleEnd) w.onJarvisTtsEnd = undefined;
        if (w.onJarvisTtsError === handleError) w.onJarvisTtsError = undefined;
        resolve(ok);
      };

      const abortHandler = () => {
        finish(false);
      };
      this.activeNativeAbortFn = abortHandler;

      const handleStart = () => {
        // Speaking state and audio focus remain held continuously by outer speak() loop
      };

      const handleEnd = () => {
        finish(true);
      };

      const handleError = () => {
        finish(false);
      };

      timeoutId = window.setTimeout(() => {
        finish(true);
      }, dynamicTimeoutMs);

      window.addEventListener('jarvis-native-tts-start', handleStart);
      window.addEventListener('jarvis-native-tts-end', handleEnd);
      window.addEventListener('jarvis-native-tts-error', handleError);
      w.onJarvisTtsStart = handleStart;
      w.onJarvisTtsEnd = handleEnd;
      w.onJarvisTtsError = handleError;

      try {
        const started = Boolean(
          w.JarvisAndroid.speakNativeTts(
            naturalText,
            cleanVoiceName,
            lang,
            Math.max(0.5, Math.min(1.6, pitch || 1.0)),
            effectiveRate
          )
        );
        if (!started) {
          finish(false);
        }
      } catch {
        finish(false);
      }
    });
  }

  private detectSpeechEmotion(
    text: string
  ): 'empathetic' | 'affectionate' | 'humorous' | 'serious' | 'warm' | 'neutral' {
    const lower = String(text || '').toLowerCase();
    if (
      /\b(?:sorry|udaas|pareshan|tension|dukh|grief|sad|stressed|thak|himmat|chinta|apna dhyan|take care|rest well|hospital|medicine|dawai)\b/i.test(
        lower
      )
    ) {
      return 'empathetic';
    }
    if (
      /\b(?:love\s*you|i\s*love|pyaar|pyar|mohabbat|ishq|miss\s*(?:you|kiya|karti|karta|kar\s*rah[ai])|jaan|jaanu|baby|babu|shona|sweetheart|darling|girlfriend|boyfriend|dil\s*se|dil\s*mein|blush|hug|khayal\s*rakh|khaas|intezar|intizar)\b/i.test(
        lower
      )
    ) {
      return String(this.currentProfile?.id || '').includes('friday')
        ? 'affectionate'
        : 'warm';
    }
    if (
      /\b(?:haha|hehe|chutkula|joke|funny|mazaak|hasi|comedy|shabash|shabaash)\b/i.test(lower)
    ) {
      return 'humorous';
    }
    if (
      /\b(?:alert|warning|danger|security|sos|emergency|phishing|scam|critical|blocked|denied)\b/i.test(
        lower
      )
    ) {
      return 'serious';
    }
    if (
      /\b(?:good morning|good night|namaste|shukriya|thank|khushi|badhiya|welcome|anytime|shandar)\b/i.test(
        lower
      )
    ) {
      return 'warm';
    }
    return 'neutral';
  }

  private getTtsEndpoints(): string[] {
    return getApiEndpointCandidates('/api/jarvis/tts');
  }

  private async fetchNeuralAudio(
    naturalText: string,
    profile: VoiceProfile,
    timeoutMs: number = 18500
  ): Promise<CachedTTSAudio | null> {
    if (typeof window === 'undefined' || !naturalText || !naturalText.trim()) return null;
    const cleanText = naturalText.trim();
    const emotion = this.detectSpeechEmotion(cleanText);
    const cacheKey = `v3:${profile.type}:${emotion}:${cleanText}`;

    const cached = this.ttsAudioCache.get(cacheKey);
    if (cached) return cached;

    const existingPromise = this.ttsPendingPromises.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lastEngineNotice =
        'Internet band hone ke kaaran Natural Neural Voice abhi play nahi ho payi.';
      return null;
    }
    if (Date.now() < this.neuralTtsUnavailableUntil) {
      return null;
    }

    const job = (async (): Promise<CachedTTSAudio | null> => {
      const endpoints = this.getTtsEndpoints();
      let hadNonCancelFailure = false;
      let failureCooldownMs = 0;
      let lastServerMsg = '';
      let lastErrorType: ClientApiErrorType = 'unknown';
      let cancelledByCaller = false;

      for (const url of endpoints) {
        if (cancelledByCaller) break;

        for (let attempt = 0; attempt < 2; attempt++) {
          const controller = new AbortController();
          this.activeTtsAbortControllers.add(controller);
          let timedOut = false;
          const timer = window.setTimeout(() => {
            timedOut = true;
            try {
              controller.abort();
            } catch {}
          }, timeoutMs);

          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: cleanText,
                voiceType: profile.type || 'jarvis',
                emotion,
              }),
              signal: controller.signal,
            });
            clearTimeout(timer);
            this.activeTtsAbortControllers.delete(controller);

            const resCt = (res.headers?.get?.('content-type') || '').toLowerCase();
            let redirectedToAuth = Boolean(res.redirected && isAuthGateUrlOrBody(res.url || ''));
            const isHtmlOrTextCt = resCt.includes('html') || resCt.includes('text/plain');

            if (res.ok && !redirectedToAuth && !isHtmlOrTextCt) {
              const data = await res.json().catch(() => null);
              if (data?.audioBase64) {
                const isJarvisMale =
                  profile.type === 'jarvis' ||
                  profile.type === 'mohit' ||
                  profile.type === 'titan' ||
                  profile.id === 'jarvis-default';

                if (isJarvisMale && data.voiceGender === 'female') {
                  break;
                }

                this.neuralTtsConfirmedWorking = true;
                this.neuralTtsUnavailableUntil = 0;
                if (this.lastEngineNotice) {
                  this.emitVoiceNotice('');
                } else {
                  this.lastEngineNotice = '';
                }

                const entry: CachedTTSAudio = {
                  base64: data.audioBase64,
                  mimeType: data.mimeType || 'audio/wav',
                  isNeuralHuman: data.isNeuralHuman !== false,
                };
                if (this.ttsAudioCache.size >= 40) {
                  const firstKey = this.ttsAudioCache.keys().next().value;
                  if (firstKey) this.ttsAudioCache.delete(firstKey);
                }
                this.ttsAudioCache.set(cacheKey, entry);
                return entry;
              }
              hadNonCancelFailure = true;
              break;
            }

            // Inside Android APK WebView, if fetch hit an opaque/auth redirect or 0 status, let native HTTP try cleanly.
            const hasNativeHttpBridge =
              typeof window !== 'undefined' &&
              typeof (window as any).JarvisAndroid?.nativeHttpRequestAsync === 'function';
            const shouldTryNativeForResponse =
              hasNativeHttpBridge &&
              /^https?:\/\//i.test(url) &&
              (res.status === 0 || res.type === 'opaque' || redirectedToAuth);
            if (shouldTryNativeForResponse) {
              throw new Error(`WebView HTTP ${res.status || 0} fallback to native`);
            }

            let errJson: any = null;
            let bodySnippet = '';
            if (resCt.includes('json')) {
              try {
                errJson = await res.json();
              } catch {}
            } else {
              try {
                bodySnippet = await res.text();
              } catch {}
              if (!redirectedToAuth && isAuthGateUrlOrBody(res.url || '', bodySnippet)) {
                redirectedToAuth = true;
              }
            }
            const classified = classifyApiFailure({
              status: res.status,
              errorType: errJson?.errorType,
              code: errJson?.code,
              message:
                [errJson?.error, errJson?.details].filter(Boolean).join(' ') || `HTTP ${res.status}`,
              redirectedToAuth,
              nonJsonResponse: !resCt.includes('json'),
            });
            hadNonCancelFailure = true;
            lastErrorType = classified.type;
            lastServerMsg = classified.userMessageHi || String(errJson?.error || '');

            const isGatewayRetryable = res.status === 500 || res.status === 502 || res.status === 503;
            const willRetrySameEndpoint =
              attempt === 0 && isGatewayRetryable && shouldRetryTransientFailure(classified);

            if (isRelativeEndpointAuthoritativeResponse(url, res.status, resCt, redirectedToAuth)) {
              // Same-origin backend already answered; only allow retry on current URL before stopping cascade
              lastErrorType = classified.type;
              if (!willRetrySameEndpoint) {
                cancelledByCaller = false;
                endpoints.length = 0;
                break;
              }
            }

            if (classified.type === 'quota' || classified.type === 'auth') {
              failureCooldownMs = classified.type === 'auth' ? 15_000 : 0;
              endpoints.length = 0;
              break;
            }
            if (!willRetrySameEndpoint) {
              break;
            }
            await new Promise((r) => setTimeout(r, 350));
          } catch (err: any) {
            clearTimeout(timer);
            this.activeTtsAbortControllers.delete(controller);

            if (controller.signal.aborted && !timedOut) {
              cancelledByCaller = true;
              break;
            }

            const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
            let handledByNative = false;
            if (!offlineNow && /^https?:\/\//i.test(url)) {
              const nativeRes = await nativeHttpRequestViaBridge(url, {
                method: 'POST',
                body: JSON.stringify({
                  text: cleanText,
                  voiceType: profile.type || 'jarvis',
                  emotion,
                }),
                timeoutMs: timedOut ? Math.min(timeoutMs, 14000) : timeoutMs,
                signal: timedOut ? undefined : controller.signal,
              }).catch(() => null);
              if (nativeRes?.handled) {
                handledByNative = true;
                const nativeCt = nativeRes.contentType.toLowerCase();
                if (nativeRes.ok && !nativeRes.redirectedToAuth && nativeCt.includes('json')) {
                  try {
                    const data = JSON.parse(nativeRes.body || 'null');
                    if (data?.audioBase64) {
                      const isJarvisMale =
                        profile.type === 'jarvis' ||
                        profile.type === 'mohit' ||
                        profile.type === 'titan' ||
                        profile.id === 'jarvis-default';
                      if (!(isJarvisMale && data.voiceGender === 'female')) {
                        this.neuralTtsConfirmedWorking = true;
                        this.neuralTtsUnavailableUntil = 0;
                        if (this.lastEngineNotice) {
                          this.emitVoiceNotice('');
                        } else {
                          this.lastEngineNotice = '';
                        }
                        const entry: CachedTTSAudio = {
                          base64: data.audioBase64,
                          mimeType: data.mimeType || 'audio/wav',
                          isNeuralHuman: data.isNeuralHuman !== false,
                        };
                        if (this.ttsAudioCache.size >= 40) {
                          const firstKey = this.ttsAudioCache.keys().next().value;
                          if (firstKey) this.ttsAudioCache.delete(firstKey);
                        }
                        this.ttsAudioCache.set(cacheKey, entry);
                        return entry;
                      }
                    }
                  } catch {}
                }
                let errJson: any = null;
                if (nativeCt.includes('json')) {
                  try {
                    errJson = JSON.parse(nativeRes.body || 'null');
                  } catch {}
                }
                const nativeAuthGate =
                  nativeRes.redirectedToAuth ||
                  isAuthGateUrlOrBody(nativeRes.location || '', nativeRes.body || '');
                const classified = classifyApiFailure({
                  status: nativeRes.status,
                  errorType: errJson?.errorType,
                  code: errJson?.code,
                  message:
                    [errJson?.error, errJson?.details].filter(Boolean).join(' ') || nativeRes.error,
                  redirectedToAuth: nativeAuthGate,
                  cleartextBlocked: nativeRes.cleartextBlocked,
                  isTimeout: nativeRes.isTimeout,
                  nonJsonResponse: nativeRes.status > 0 && !nativeCt.includes('json'),
                });
                hadNonCancelFailure = true;
                lastErrorType = classified.type;
                lastServerMsg = classified.userMessageHi || String(errJson?.error || '');
                if (classified.type === 'quota' || classified.type === 'auth' || classified.type === 'not_found') {
                  failureCooldownMs =
                    classified.type === 'auth' || classified.type === 'not_found' ? 15_000 : 0;
                  break;
                }
                if (!shouldRetryTransientFailure(classified) || attempt === 1 || timedOut || nativeRes.isTimeout) {
                  break;
                }
                await new Promise((r) => setTimeout(r, 250));
              }
            }

            if (!handledByNative) {
              const classified = classifyApiFailure({
                isOffline: offlineNow,
                isTimeout: timedOut || err?.name === 'AbortError',
                message: err?.message,
              });
              hadNonCancelFailure = true;
              lastErrorType = classified.type;
              lastServerMsg = classified.userMessageHi;

              if (offlineNow) {
                failureCooldownMs = 0;
                break;
              }
              if (!shouldRetryTransientFailure(classified) || attempt === 1 || timedOut) {
                break;
              }
              await new Promise((r) => setTimeout(r, 250));
            }
          }
        }

        if (lastErrorType === 'quota' || lastErrorType === 'auth') {
          break;
        }
      }

      if (!cancelledByCaller && hadNonCancelFailure && lastErrorType !== 'offline') {
        this.neuralTtsUnavailableUntil = Date.now() + failureCooldownMs;
        this.neuralTtsConfirmedWorking = false;
        this.lastEngineNotice =
          lastServerMsg ||
          'AI Server Neural Voice abhi uplabdh nahi hai.';
      } else if (lastErrorType === 'offline' && lastServerMsg) {
        this.lastEngineNotice = lastServerMsg;
      }
      return null;
    })();

    this.ttsPendingPromises.set(cacheKey, job);
    try {
      return await job;
    } finally {
      if (this.ttsPendingPromises.get(cacheKey) === job) {
        this.ttsPendingPromises.delete(cacheKey);
      }
    }
  }

  /**
   * Pre-fetches TTS audio in the background for next chunks in the queue (Promise-deduplicated).
   */
  public prefetchTTS(naturalText: string, profile: VoiceProfile = this.currentProfile): void {
    if (typeof window === 'undefined' || !naturalText || !naturalText.trim()) return;
    void this.fetchNeuralAudio(naturalText, profile, 18500).catch(() => {});
  }

  private playWithAndroidNativeNeuralPlayer(
    naturalText: string,
    base64Audio: string,
    pitch: number,
    rate: number,
    volume: number,
    reqId: number
  ): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    const w = window as any;
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.playNeuralAudioBase64 !== 'function') {
      return Promise.resolve(false);
    }
    if (reqId !== this.speakRequestId) return Promise.resolve(false);

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const uttId = `jarvis_fg_neural_${reqId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const safeRate = Math.max(0.75, Math.min(1.45, rate || 1.0));
      const safePitch = Math.max(0.75, Math.min(1.35, pitch || 1.0));
      const safeVol = Math.max(0.15, Math.min(1.0, volume || 1.0));
      const maxDurationMs = Math.max(
        18000,
        Math.round((naturalText.length / Math.max(0.5, safeRate)) * 260) + 12000
      );

      let safetyTimer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer);
          safetyTimer = null;
        }
        if (this.activeNativeAbortFn === abortHandler) {
          this.activeNativeAbortFn = null;
        }
        window.removeEventListener('jarvis-native-neural-tts-end', onEnd);
        window.removeEventListener('jarvis-native-neural-tts-error', onError);
      };

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ok);
      };

      const abortHandler = () => {
        try {
          w.JarvisAndroid?.stopNativeNeuralAudio?.();
        } catch {}
        finish(false);
      };

      const onEnd = (ev: Event) => {
        const detail = (ev as CustomEvent)?.detail;
        if (detail?.utteranceId && detail.utteranceId !== uttId) return;
        finish(true);
      };

      const onError = (ev: Event) => {
        const detail = (ev as CustomEvent)?.detail;
        if (detail?.utteranceId && detail.utteranceId !== uttId) return;
        finish(false);
      };

      this.activeNativeAbortFn = abortHandler;
      window.addEventListener('jarvis-native-neural-tts-end', onEnd);
      window.addEventListener('jarvis-native-neural-tts-error', onError);

      safetyTimer = setTimeout(() => {
        finish(true);
      }, maxDurationMs);

      try {
        const started = Boolean(
          w.JarvisAndroid.playNeuralAudioBase64(base64Audio, uttId, safePitch, safeRate, safeVol)
        );
        if (!started) {
          finish(false);
        }
      } catch {
        finish(false);
      }
    });
  }

  /**
   * Fetches and plays speech audio via Android native MediaPlayer (primary on APK),
   * Web Audio API AudioContext (primary on Web), or HTMLAudioElement (secondary).
   */
  private async playWithWebAudio(
    cached: CachedTTSAudio,
    profile: VoiceProfile,
    pitch: number,
    rate: number,
    volume: number,
    reqId: number
  ): Promise<boolean> {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return false;
      if (!this.webAudioCtx || this.webAudioCtx.state === 'closed') {
        this.webAudioCtx = new AudioCtx();
      }
      if (this.webAudioCtx.state === 'suspended') {
        await Promise.race([
          this.webAudioCtx.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 900)),
        ]);
      }
      if (this.webAudioCtx.state !== 'running') {
        return false;
      }

      const binaryString = window.atob(cached.base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const audioBuffer = await this.webAudioCtx.decodeAudioData(bytes.buffer.slice(0));
      if (reqId !== this.speakRequestId) return true;

      return await new Promise<boolean>((resolve) => {
        try {
          if (!this.webAudioCtx || this.webAudioCtx.state !== 'running') {
            resolve(false);
            return;
          }
          const source = this.webAudioCtx.createBufferSource();
          source.buffer = audioBuffer;

          // Honor user Speed & Pitch settings cleanly; keep default 1.0 untouched for natural timbre
          if (cached?.isNeuralHuman) {
            const effectiveRate = Math.max(0.75, Math.min(1.45, rate || 1.0));
            source.playbackRate.value = effectiveRate;
            if ('detune' in source && source.detune && Math.abs((pitch || 1.0) - 1.0) > 0.03) {
              const clampedPitch = Math.max(0.75, Math.min(1.35, pitch));
              source.detune.value = Math.round(1200 * Math.log2(clampedPitch));
            }
          } else if (profile.type === 'jarvis' || profile.type === 'mohit' || profile.id === 'jarvis-default') {
            source.playbackRate.value = Math.max(0.75, Math.min(1.35, (rate || 1.0) * 0.95));
            if ('detune' in source && source.detune) {
              source.detune.value = -420;
            }
          } else if (profile.type === 'friday') {
            source.playbackRate.value = Math.max(0.75, Math.min(1.4, rate || 1.0));
          } else {
            const effectiveRate = Math.max(0.7, Math.min(1.45, rate || 1.0));
            source.playbackRate.value = effectiveRate;
            if ('detune' in source && source.detune) {
              const clampedPitch = Math.max(0.65, Math.min(1.5, pitch || 1.0));
              source.detune.value = Math.round(1200 * Math.log2(clampedPitch));
            }
          }

          const gainNode = this.webAudioCtx.createGain();
          const targetVol = Math.max(0.15, Math.min(1.0, volume || 1.0));
          const now = this.webAudioCtx.currentTime;
          // Server PCM already has 5ms fade-in/out; start at 0.85x so stalled currentTime never silences output
          gainNode.gain.setValueAtTime(targetVol * 0.85, now);
          gainNode.gain.linearRampToValueAtTime(targetVol, now + 0.004);

          let analyser: AnalyserNode | null = null;
          try {
            analyser = this.webAudioCtx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.65;
            this.outputAnalyser = analyser;
            this.outputAnalyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
            source.connect(gainNode);
            gainNode.connect(analyser);
            analyser.connect(this.webAudioCtx.destination);
          } catch {
            source.connect(gainNode);
            gainNode.connect(this.webAudioCtx.destination);
          }

          this.activeSourceNode = source;

          let webAudioSettled = false;
          const cleanupAnalyser = () => {
            if (this.outputAnalyser === analyser) {
              this.outputAnalyser = null;
              this.outputAnalyserData = null;
            }
            try {
              analyser?.disconnect();
            } catch {}
          };
          const effectiveSpeed = Math.max(0.5, source.playbackRate.value || 1.0);
          const expectedDurationMs = Math.max(
            4000,
            Math.round((audioBuffer.duration / effectiveSpeed) * 1000) + 3000
          );
          const webAudioSafetyTimer = setTimeout(() => {
            if (webAudioSettled) return;
            webAudioSettled = true;
            source.onended = null;
            if (this.activeSourceNode === source) {
              this.activeSourceNode = null;
            }
            cleanupAnalyser();
            try {
              source.stop();
              source.disconnect();
              gainNode.disconnect();
            } catch {}
            resolve(true);
          }, expectedDurationMs);

          source.onended = () => {
            if (webAudioSettled) return;
            webAudioSettled = true;
            clearTimeout(webAudioSafetyTimer);
            source.onended = null;
            if (this.activeSourceNode === source) {
              this.activeSourceNode = null;
            }
            cleanupAnalyser();
            try {
              source.disconnect();
              gainNode.disconnect();
            } catch {}
            resolve(true);
          };

          source.start(0);
        } catch {
          resolve(false);
        }
      });
    } catch {
      return false;
    }
  }

  private async playWithHtmlAudioElement(
    cached: CachedTTSAudio,
    naturalText: string,
    profile: VoiceProfile,
    pitch: number,
    rate: number,
    volume: number,
    reqId: number
  ): Promise<{ ok: boolean; blockedByAutoplay: boolean }> {
    if (typeof Audio === 'undefined' || reqId !== this.speakRequestId) {
      return { ok: false, blockedByAutoplay: false };
    }
    return new Promise<{ ok: boolean; blockedByAutoplay: boolean }>((resolve) => {
      let objectUrl: string | null = null;
      try {
        const audio = this.sharedAudioElement || new Audio();
        audio.dataset.jarvisTts = 'true';
        audio.preload = 'auto';
        this.sharedAudioElement = audio;
        this.currentAudioElement = audio;
        this.isUnlockingSharedAudio = false;

        let audioSrc = `data:${cached.mimeType};base64,${cached.base64}`;
        if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          try {
            const bin = window.atob(cached.base64);
            const buf = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) {
              buf[i] = bin.charCodeAt(i);
            }
            objectUrl = URL.createObjectURL(new Blob([buf], { type: cached.mimeType || 'audio/wav' }));
            audioSrc = objectUrl;
          } catch {}
        }

        try {
          if (!audio.paused) audio.pause();
        } catch {}

        const isPitchShifted = Math.abs((pitch || 1.0) - 1.0) > 0.04;
        const targetPlaybackRate =
          profile.type === 'clone' && isPitchShifted
            ? Math.max(0.65, Math.min(1.45, pitch * 0.65 + rate * 0.35))
            : Math.max(0.7, Math.min(1.4, rate || 1.0));

        const applyPlaybackRate = () => {
          if (profile.type === 'clone' && isPitchShifted) {
            if ('preservesPitch' in audio) (audio as any).preservesPitch = false;
            if ('mozPreservesPitch' in audio) (audio as any).mozPreservesPitch = false;
            if ('webkitPreservesPitch' in audio) (audio as any).webkitPreservesPitch = false;
          } else {
            if ('preservesPitch' in audio) (audio as any).preservesPitch = true;
            if ('mozPreservesPitch' in audio) (audio as any).mozPreservesPitch = true;
            if ('webkitPreservesPitch' in audio) (audio as any).webkitPreservesPitch = true;
          }
          audio.playbackRate = targetPlaybackRate;
        };

        audio.muted = false;
        audio.volume = Math.max(0.15, Math.min(1.0, volume || 1.0));
        audio.src = audioSrc;
        applyPlaybackRate();

        let settled = false;
        let safetyTimer: ReturnType<typeof setTimeout> | null = null;
        let abortHandler: (() => void) | null = null;
        const finish = (ok: boolean, blockedByAutoplay: boolean = false) => {
          if (settled) return;
          settled = true;
          if (safetyTimer !== null) {
            clearTimeout(safetyTimer);
            safetyTimer = null;
          }
          if (abortHandler && this.activeHtmlAudioAbortFn === abortHandler) {
            this.activeHtmlAudioAbortFn = null;
          }
          audio.onplay = null;
          audio.onplaying = null;
          audio.onended = null;
          audio.onerror = null;
          if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            try {
              URL.revokeObjectURL(objectUrl);
            } catch {}
            objectUrl = null;
          }
          if (this.currentAudioElement === audio) {
            this.currentAudioElement = null;
          }
          resolve({ ok, blockedByAutoplay });
        };

        abortHandler = () => {
          try {
            audio.pause();
          } catch {}
          finish(false, false);
        };
        this.activeHtmlAudioAbortFn = abortHandler;

        const maxDurationMs = Math.max(15000, naturalText.length * 240 + 10000);
        safetyTimer = setTimeout(() => {
          try {
            audio.pause();
          } catch {}
          finish(false, false);
        }, maxDurationMs);

        audio.onplaying = () => {
          this.isAudioUnlocked = true;
          this.isSharedAudioElementUnlocked = true;
          applyPlaybackRate();
          if (reqId !== this.speakRequestId) {
            try {
              audio.pause();
            } catch {}
            finish(false, false);
          }
        };

        audio.onended = () => {
          finish(true, false);
        };

        audio.onerror = () => {
          finish(false, false);
        };

        const playPromise = audio.play();
        if (playPromise !== undefined) {
          playPromise.catch((err: any) => {
            const errName = String(err?.name || '');
            const blocked = errName === 'NotAllowedError' || /notallowed|gesture|interact/i.test(String(err?.message || ''));
            finish(false, blocked);
          });
        }
      } catch {
        if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {}
        }
        resolve({ ok: false, blockedByAutoplay: false });
      }
    });
  }

  /**
   * Fetches and plays speech audio via Android native MediaPlayer (primary on APK),
   * HTMLAudioElement via OS media stream (primary on Web for crisp unmuted playback after mic usage),
   * or Web Audio API AudioContext (primary when pitch detune is needed & automatic fallback).
   */
  private async tryNeuralHumanTTS(
    naturalText: string,
    profile: VoiceProfile,
    pitch: number,
    rate: number,
    volume: number,
    reqId: number
  ): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (reqId !== this.speakRequestId) return false;

    let cached: CachedTTSAudio | null = null;
    let isRealClonedOutput = false;
    if (
      profile.id === 'cloned-user-voice' &&
      profile.clonedData?.engineType === 'neural_clone_server' &&
      profile.clonedData?.consentConfirmed
    ) {
      const { voiceCloneManager, detectSpeechLanguage } = await import('./VoiceCloneManager');
      const liveCloneUrl =
        voiceCloneManager.getCloneServerUrl() || profile.clonedData?.cloneServerUrl || '';
      const langChoice =
        !profile.clonedData.languagePreference || profile.clonedData.languagePreference === 'auto'
          ? detectSpeechLanguage(naturalText)
          : profile.clonedData.languagePreference;
      const cloneRes = await voiceCloneManager.synthesizeWithCloneServer({
        text: naturalText,
        language: langChoice,
        speed: rate || 1.0,
        serverUrlOverride: liveCloneUrl,
        useOfflineCache: true,
      });
      if (reqId !== this.speakRequestId) return false;
      if (cloneRes.ok && cloneRes.audioBase64) {
        cached = {
          base64: cloneRes.audioBase64,
          mimeType: cloneRes.mimeType || 'audio/wav',
          isNeuralHuman: true,
        };
        isRealClonedOutput = true;
        if (this.lastEngineNotice) {
          this.emitVoiceNotice('');
        }
      } else {
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (offlineNow) {
          this.emitVoiceNotice(
            cloneRes.error ||
              'Offline mein yeh naya sentence cloned voice cache mein nahi hai. Offline Clone Pack download karein ya local clone server (http://127.0.0.1:8020) chalayein.'
          );
          return false;
        }
        this.emitVoiceNotice(
          `Clone server unavailable (${cloneRes.error || 'connection failed'}) — standard voice fallback use hui hai (cloned timbre nahi).`
        );
      }
    }

    if (!cached) {
      cached = await this.fetchNeuralAudio(naturalText, profile, 18500);
    }
    if (!cached || reqId !== this.speakRequestId) return false;

    // 0. Android APK Native MediaPlayer (immune to Chromium WebView AudioContext suspension after mic capture)
    const w = window as any;
    if (w.JarvisAndroid && typeof w.JarvisAndroid.playNeuralAudioBase64 === 'function') {
      const effectivePitch = isRealClonedOutput
        ? 1.0
        : !cached.isNeuralHuman && (profile.type === 'jarvis' || profile.type === 'mohit' || profile.id === 'jarvis-default')
        ? Math.max(0.75, Math.min(0.92, (pitch || 1.0) * 0.86))
        : pitch;
      const playedNatively = await this.playWithAndroidNativeNeuralPlayer(
        naturalText,
        cached.base64,
        effectivePitch,
        rate,
        volume,
        reqId
      );
      if (playedNatively || reqId !== this.speakRequestId) {
        return playedNatively;
      }
    }

    const needsWebAudioDetune =
      !isRealClonedOutput &&
      ((!cached.isNeuralHuman &&
        (profile.type === 'jarvis' || profile.type === 'mohit' || profile.id === 'jarvis-default')) ||
        (profile.type === 'clone' && Math.abs((pitch || 1.0) - 1.0) > 0.04) ||
        Math.abs((pitch || 1.0) - 1.0) > 0.04);

    if (!needsWebAudioDetune) {
      // 1. Prefer HTMLAudioElement (Blob ObjectURL) on Web/Mobile Chrome: routes via OS media loudspeaker even after SpeechRecognition/getUserMedia
      const htmlRes = await this.playWithHtmlAudioElement(
        cached,
        naturalText,
        profile,
        pitch,
        rate,
        volume,
        reqId
      );
      if (htmlRes.ok || reqId !== this.speakRequestId) {
        return htmlRes.ok;
      }

      // 2. Fallback to Web Audio API AudioContext
      const webAudioOk = await this.playWithWebAudio(cached, profile, pitch, rate, volume, reqId);
      if (webAudioOk || reqId !== this.speakRequestId) {
        return webAudioOk;
      }

      if (htmlRes.blockedByAutoplay) {
        this.lastEngineNotice =
          'Browser ne auto-play audio block kiya hai — aawaz sunne ke liye ek baar screen par tap karein ya Retry Voice dabayein.';
      }
      return false;
    }

    // Pitch-shifted profiles use Web Audio API first, then HTMLAudioElement fallback
    const webAudioOk = await this.playWithWebAudio(cached, profile, pitch, rate, volume, reqId);
    if (webAudioOk || reqId !== this.speakRequestId) {
      return webAudioOk;
    }

    const htmlRes = await this.playWithHtmlAudioElement(
      cached,
      naturalText,
      profile,
      pitch,
      rate,
      volume,
      reqId
    );
    if (htmlRes.ok || reqId !== this.speakRequestId) {
      return htmlRes.ok;
    }
    if (htmlRes.blockedByAutoplay) {
      this.lastEngineNotice =
        'Browser ne auto-play audio block kiya hai — aawaz sunne ke liye ek baar screen par tap karein ya Retry Voice dabayein.';
    }
    return false;
  }

  /**
   * Pre-processes raw text to make speech delivery natural, mature, and fluent
   * without dropping or truncating any portion of the response.
   */
  public prepareNaturalSpeechText(text: string): string {
    return normalizeSpeechText(text);
  }

  /**
   * Splits multi-sentence / multi-item speech text into ordered chunks (<= 220 chars)
   * for seamless sequential audio playback from start to finish.
   */
  public splitIntoSpeechSentences(text: string): string[] {
    return splitIntoSpeechChunks(text, 220);
  }

  /**
   * Transliterates Devanagari Hindi text to clean Romanized phonetics for browser SpeechSynthesis English/Indian Male voices.
   * Prevents Chrome from dropping English Male voice and switching to high-pitched Google Hindi Female!
   */
  public transliterateDevanagariToRoman(text: string): string {
    if (!text || !/[\u0900-\u097F]/.test(text)) return text;

    const commonWords: Record<string, string> = {
      'हाँ': 'Haan',
      'हां': 'Haan',
      'नमस्ते': 'Namaste',
      'नमस्कार': 'Namaskar',
      'मैं': 'main',
      'हूँ': 'hoon',
      'हूं': 'hoon',
      'है': 'hai',
      'हैं': 'hain',
      'था': 'tha',
      'थी': 'thee',
      'थे': 'the',
      'हो': 'ho',
      'गया': 'gaya',
      'गई': 'gayi',
      'गए': 'gaye',
      'कर': 'kar',
      'रहा': 'raha',
      'रही': 'rahi',
      'रहे': 'rahe',
      'सकता': 'sakta',
      'सकती': 'sakti',
      'सकते': 'sakte',
      'आप': 'aap',
      'आपका': 'aapka',
      'आपकी': 'aapki',
      'आपके': 'aapke',
      'मुझे': 'mujhe',
      'मेरा': 'mera',
      'मेरी': 'meri',
      'मेरे': 'mere',
      'यह': 'yeh',
      'ये': 'ye',
      'वह': 'woh',
      'वे': 've',
      'क्या': 'kya',
      'क्यों': 'kyun',
      'कैसे': 'kaise',
      'कहाँ': 'kahan',
      'कहा': 'kaha',
      'कॉल': 'call',
      'फोन': 'phone',
      'नंबर': 'number',
      'मैसेज': 'message',
      'ईमेल': 'email',
      'बताओ': 'batao',
      'बताइए': 'bataiye',
      'बोलिए': 'boliye',
      'सुन': 'sun',
      'ठीक': 'theek',
      'बिलकुल': 'bilkul',
      'बिल्कुल': 'bilkul',
      'काम': 'kaam',
      'मदद': 'madad',
      'सहायता': 'sahayata',
      'तैयार': 'taiyar',
      'आज': 'aaj',
      'कल': 'kal',
      'दोस्त': 'dost',
      'घर': 'ghar',
      'समय': 'samay',
      'मौसम': 'mausam',
    };

    let res = text;
    for (const [w, repl] of Object.entries(commonWords)) {
      const reg = new RegExp(`\\b${w}\\b`, 'g');
      res = res.replace(reg, repl);
    }

    if (/[\u0900-\u097F]/.test(res)) {
      const vowels: Record<string, string> = {
        'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
        'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
        'अं': 'an', 'अः': 'ah',
      };

      const matras: Record<string, string> = {
        'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
        'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h',
        '़': '', '्': '',
      };

      const consonants: Record<string, string> = {
        'क': 'ka', 'ख': 'kha', 'ग': 'ga', 'घ': 'gha', 'ङ': 'nga',
        'च': 'cha', 'छ': 'chha', 'ज': 'ja', 'झ': 'jha', 'ञ': 'nya',
        'ट': 'ta', 'ठ': 'tha', 'ड': 'da', 'ढ': 'dha', 'ण': 'na',
        'त': 'ta', 'थ': 'tha', 'द': 'da', 'ध': 'dha', 'न': 'na',
        'प': 'pa', 'फ': 'fa', 'ब': 'ba', 'भ': 'bha', 'म': 'ma',
        'य': 'ya', 'र': 'ra', 'ल': 'la', 'व': 'va',
        'श': 'sha', 'ष': 'sha', 'स': 'sa', 'ह': 'ha',
        'क्ष': 'ksha', 'त्र': 'tra', 'ज्ञ': 'gya', 'श्र': 'shra',
        'क़': 'qa', 'ख़': 'kha', 'ग़': 'gha', 'ज़': 'za', 'ड़': 'da', 'ढ़': 'dha', 'फ़': 'fa',
      };

      let out = '';
      const chars = Array.from(res);
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        const next = chars[i + 1] || '';

        if (vowels[ch]) {
          out += vowels[ch];
        } else if (consonants[ch]) {
          if (next && matras[next]) {
            const base = consonants[ch].replace(/a$/, '');
            out += base + matras[next];
            i++;
          } else if (next === '्') {
            const base = consonants[ch].replace(/a$/, '');
            out += base;
            i++;
          } else {
            const isEndOfWord = !next || /[\s.,!?;:।\n]/.test(next);
            if (isEndOfWord && consonants[ch].endsWith('a') && consonants[ch].length > 1) {
              out += consonants[ch].replace(/a$/, '');
            } else {
              out += consonants[ch];
            }
          }
        } else if (matras[ch]) {
          out += matras[ch];
        } else {
          out += ch;
        }
      }
      res = out;
    }

    return res.replace(/\s+/g, ' ').trim();
  }


  public findSystemVoiceByKey(
    systemVoices: SpeechSynthesisVoice[],
    key: string | null | undefined
  ): SpeechSynthesisVoice | undefined {
    if (!key || key === 'auto' || !systemVoices || systemVoices.length === 0) return undefined;
    return (
      systemVoices.find((v) => v.voiceURI === key) ||
      systemVoices.find((v) => v.name === key) ||
      systemVoices.find((v) => `${v.name}::${v.lang}` === key)
    );
  }

  public selectOptimalMaleVoice(
    systemVoices: SpeechSynthesisVoice[],
    profile: VoiceProfile,
    hasDevanagari: boolean
  ): SpeechSynthesisVoice | undefined {
    if (!systemVoices || systemVoices.length === 0) return undefined;

    if (this.selectedSystemVoiceURI) {
      const explicitVoice = this.findSystemVoiceByKey(systemVoices, this.selectedSystemVoiceURI);
      if (explicitVoice) return explicitVoice;
    }

    const vLang = (v?: SpeechSynthesisVoice | null): string => String(v?.lang || '');

    // 1. FRIDAY (Natural Female Voice)
    if (
      profile.type === 'friday' ||
      (profile.type === 'clone' && (profile.clonedData?.pitchHz || 122) > 175)
    ) {
      const femaleHi = systemVoices.find(
        (v) => vLang(v).startsWith('hi') && this.isVoiceDefinitivelyFemale(v)
      );
      if (femaleHi) return femaleHi;

      const femaleIn = systemVoices.find(
        (v) => vLang(v).includes('IN') && this.isVoiceDefinitivelyFemale(v)
      );
      if (femaleIn) return femaleIn;

      const anyHiFemale = systemVoices.find(
        (v) => vLang(v).startsWith('hi') && !this.isVoiceDefinitivelyMale(v)
      );
      if (anyHiFemale) return anyHiFemale;

      const femaleEn =
        systemVoices.find(
          (v) => vLang(v).startsWith('en') && this.isVoiceDefinitivelyFemale(v)
        ) || systemVoices.find((v) => vLang(v).startsWith('en') && !this.isVoiceDefinitivelyMale(v));
      return femaleEn || systemVoices[0];
    }

    // 2. JARVIS (Natural Male Voice) — STRICT MALE SELECTION (Never switch to Female!)
    // Step 1: Priority: Confirmed Hindi Male voices (madhur, prabhat, rishi, hid, hie, tarun, etc.)
    const maleHi = systemVoices.find(
      (v) => vLang(v).startsWith('hi') && this.isVoiceDefinitivelyMale(v)
    );
    if (maleHi) return maleHi;

    // Step 2: Indian English Male voices (enc, end, ravi, madhav, etc.)
    const maleIn = systemVoices.find(
      (v) => vLang(v).startsWith('en') && vLang(v).includes('IN') && this.isVoiceDefinitivelyMale(v)
    );
    if (maleIn) return maleIn;

    // Step 3: UK English Male voices (Google UK English Male, daniel, oliver, george, rjs, gbd)
    const maleGb = systemVoices.find(
      (v) => (vLang(v).includes('GB') || vLang(v).includes('UK')) && this.isVoiceDefinitivelyMale(v)
    );
    if (maleGb) return maleGb;

    // Step 4: US / Global English Male voices (david, mark, alex, james, iom, tpc, fred)
    const anyMaleEn = systemVoices.find(
      (v) => vLang(v).startsWith('en') && this.isVoiceDefinitivelyMale(v)
    );
    if (anyMaleEn) return anyMaleEn;

    // Step 5: ANY voice confirmed male on the device
    const anyMale = systemVoices.find((v) => this.isVoiceDefinitivelyMale(v));
    if (anyMale) return anyMale;

    // Step 6: Any neutral voice that is NOT confirmed female
    const nonFemale = systemVoices.find((v) => !this.isVoiceDefinitivelyFemale(v));
    if (nonFemale) return nonFemale;

    // Step 7: Only female or ambiguous voices exist on device:
    // Strictly prefer an English voice over Google Hindi Female, because English voices can speak
    // Romanized Hindi with lowered pitch (0.70x) without sounding like a high-pitched female!
    const nonHindiVoice = systemVoices.find(
      (v) => !vLang(v).startsWith('hi') && !v.name?.toLowerCase().includes('हिन्दी')
    );
    if (nonHindiVoice) return nonHindiVoice;

    return systemVoices[0];
  }

  /**
   * Main speech execution pipeline.
   * Automatically speaks every command reply AND works when clicking the Speak button.
   */
  /**
   * Speaks a single sentence/utterance through the optimal audio engine pipeline.
   * Enforces 100% male voice preservation for Jarvis so female voice is never played!
   */
  private async speakWithBrowserSpeechSynthesis(
    naturalText: string,
    profile: VoiceProfile,
    pitch: number,
    rate: number,
    volume: number,
    reqId: number
  ): Promise<boolean> {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      return false;
    }
    if (reqId !== this.speakRequestId) return false;

    const systemVoices = await this.ensureVoicesLoaded(350);
    if (reqId !== this.speakRequestId) return false;

    const hasDevanagari = /[\u0900-\u097F]/.test(naturalText);
    const chosenVoice = this.selectOptimalMaleVoice(systemVoices, profile, hasDevanagari);
    const isFemaleProfile =
      profile.type === 'friday' ||
      (profile.type === 'clone' && (profile.clonedData?.pitchHz || 122) > 175);

    const chosenIsHindiCapable =
      chosenVoice &&
      (String(chosenVoice.lang || '').toLowerCase().startsWith('hi') ||
        String(chosenVoice.name || '').toLowerCase().includes('hindi') ||
        String(chosenVoice.name || '').toLowerCase().includes('हिन्दी'));

    const spokenText =
      hasDevanagari && !chosenIsHindiCapable
        ? this.transliterateDevanagariToRoman(naturalText)
        : naturalText;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      let safetyTimer: ReturnType<typeof setTimeout> | null = null;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer);
          safetyTimer = null;
        }
        if (this.currentUtterance === utt) {
          this.currentUtterance = null;
        }
        resolve(ok);
      };

      const utt = new SpeechSynthesisUtterance(spokenText);
      if (chosenVoice) {
        utt.voice = chosenVoice;
        utt.lang = chosenVoice.lang || 'hi-IN';
      } else {
        utt.lang = hasDevanagari ? 'hi-IN' : 'en-IN';
      }

      const safeRate = Math.max(0.7, Math.min(1.4, rate || 1.0));
      let safePitch = Math.max(0.65, Math.min(1.35, pitch || 1.0));
      if (!isFemaleProfile && chosenVoice && this.isVoiceDefinitivelyFemale(chosenVoice)) {
        safePitch = Math.min(safePitch, 0.78);
      } else if (isFemaleProfile) {
        safePitch = Math.min(1.06, Math.max(0.98, safePitch));
      }

      utt.pitch = safePitch;
      utt.rate = safeRate;
      utt.volume = Math.max(0.2, Math.min(1.0, volume || 1.0));
      utt.onend = () => finish(true);
      utt.onerror = () => finish(false);

      this.currentUtterance = utt;
      const maxDurationMs = Math.max(
        18000,
        Math.round((spokenText.length / Math.max(0.5, safeRate)) * 240) + 12000
      );
      safetyTimer = setTimeout(() => finish(true), maxDurationMs);

      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        window.speechSynthesis.speak(utt);
      } catch {
        finish(false);
      }
    });
  }

  private async speakSingleUtterance(
    naturalText: string,
    profile: VoiceProfile,
    override: {
      pitch?: number;
      rate?: number;
      volume?: number;
      voiceId?: string;
      systemVoiceURI?: string;
    } | undefined,
    currentReqId: number
  ): Promise<boolean> {
    if (!naturalText || !naturalText.trim()) return true;
    if (currentReqId !== this.speakRequestId) return false;

    const rawPitch =
      override?.pitch ??
      (profile.type === 'clone' && profile.clonedData
        ? profile.clonedData.calibratedPitch
        : profile.pitch) ??
      1.0;

    const rawRate =
      override?.rate ??
      (profile.type === 'clone' && profile.clonedData
        ? profile.clonedData.calibratedRate
        : profile.rate) ??
      1.0;

    const styled = applyVoiceStyleModifiers(rawPitch, rawRate, this.voiceStyle);
    const basePitch = styled.pitch;
    const baseRate = styled.rate;
    const baseVolume = Math.max(0.2, Math.min(1.0, override?.volume ?? profile.volume ?? 1.0));

    const neuralSuccess = await this.tryNeuralHumanTTS(
      naturalText,
      profile,
      basePitch,
      baseRate,
      baseVolume,
      currentReqId
    );
    if (neuralSuccess || currentReqId !== this.speakRequestId) {
      return neuralSuccess;
    }

    // Only fall back to Android Native TTS / Browser SpeechSynthesis when explicitly enabled by user
    if (this.allowOfflineDeviceFallback) {
      const normalized = normalizeSpeechText(naturalText);
      const isFemaleProfile =
        profile.type === 'friday' ||
        (profile.type === 'clone' && (profile.clonedData?.pitchHz || 122) > 175);
      const fallbackLang = /[\u0900-\u097F]/.test(normalized) ? 'hi-IN' : 'en-IN';
      const nativePitch = isFemaleProfile
        ? Math.min(1.04, Math.max(0.96, basePitch))
        : Math.min(0.94, Math.max(0.8, basePitch * 0.92));

      const nativeOk = await this.speakWithAndroidNativeTTS(
        normalized,
        this.selectedSystemVoiceURI,
        fallbackLang,
        nativePitch,
        baseRate,
        currentReqId
      );
      if (nativeOk || currentReqId !== this.speakRequestId) {
        return nativeOk;
      }

      const browserOk = await this.speakWithBrowserSpeechSynthesis(
        normalized,
        profile,
        basePitch,
        baseRate,
        baseVolume,
        currentReqId
      );
      if (browserOk || currentReqId !== this.speakRequestId) {
        return browserOk;
      }
    }

    const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
    const notice =
      this.lastEngineNotice ||
      (offlineNow
        ? 'Internet band hone ke kaaran JARVIS Neural Voice abhi play nahi ho payi.'
        : 'JARVIS Neural Voice abhi uplabdh nahi hai.');
    this.emitVoiceNotice(notice);
    return false;
  }

  /**
   * Starts a progressive streaming speech session so sentence 1 speaks while later prose still streams in.
   */
  public startStreamingSpeechSession(): void {
    if (typeof window === 'undefined') return;
    this.cancelPlaybackOnly();
    const currentReqId = this.speakRequestId;
    this.streamingSession = {
      reqId: currentReqId,
      processedRawLength: 0,
      spokenAny: false,
      queue: Promise.resolve(),
      active: true,
      hasCodeBlock: false,
      profile: this.currentProfile,
    };
  }

  /**
   * Feeds partial streamed display text from SSE into the progressive sentence speech queue.
   */
  public pushStreamingTextDelta(partialDisplayText: string): void {
    const sess = this.streamingSession;
    if (!sess || !sess.active || sess.reqId !== this.speakRequestId) return;
    if (!partialDisplayText || sess.hasCodeBlock) return;
    const raw = partialDisplayText;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('{') || trimmed.includes('```')) {
      sess.hasCodeBlock = true;
      return;
    }

    // Only speak completed prose sentences (preserve trailing incomplete sentence until terminated)
    const lastTerminatorIdx = Math.max(
      raw.lastIndexOf('. '),
      raw.lastIndexOf('? '),
      raw.lastIndexOf('! '),
      raw.lastIndexOf('। '),
      raw.lastIndexOf('.\n'),
      raw.lastIndexOf('?\n'),
      raw.lastIndexOf('!\n'),
      raw.lastIndexOf('।\n')
    );
    if (lastTerminatorIdx < 12 || lastTerminatorIdx + 1 <= sess.processedRawLength) return;

    const newSlice = raw.slice(sess.processedRawLength, lastTerminatorIdx + 1).trim();
    if (!newSlice) return;
    sess.processedRawLength = lastTerminatorIdx + 1;

    const newChunks = splitIntoSpeechChunks(newSlice, 220);
    if (newChunks.length === 0) return;
    sess.spokenAny = true;

    const targetSystemVoiceURI =
      sess.profile.voiceURI && sess.profile.voiceURI !== 'auto'
        ? sess.profile.voiceURI
        : this.selectedSystemVoiceURI;

    if (!targetSystemVoiceURI && Date.now() >= this.neuralTtsUnavailableUntil) {
      for (const nc of newChunks) {
        this.prefetchTTS(nc, sess.profile);
      }
    }

    this.notifySpeaking(true);
    sess.queue = sess.queue.then(async () => {
      for (const chunk of newChunks) {
        if (sess.reqId !== this.speakRequestId) return;
        audioFocusManager.acquireFocus('speaking');
        await this.speakSingleUtterance(chunk, sess.profile, undefined, sess.reqId);
      }
    });
  }

  /**
   * Finishes the progressive streaming speech session and speaks any remaining tail text without duplication.
   */
  public async finishStreamingSpeechSession(
    finalSpokenResponse?: string | null,
    finalDisplayText?: string | null
  ): Promise<void> {
    const sess = this.streamingSession;
    if (!sess || sess.reqId !== this.speakRequestId) return;
    sess.active = false;
    sess.profile = this.currentProfile;
    const fullText = resolveFullSpokenText(finalSpokenResponse, finalDisplayText);

    try {
      const displayStr = typeof finalDisplayText === 'string' ? finalDisplayText : '';
      const hasFencedCode = /```[\s\S]*?```/.test(displayStr) || sess.hasCodeBlock;

      // If no streamed sentence started yet (short answer, non-SSE action, or code block summary), speak fullText
      if (!sess.spokenAny || hasFencedCode) {
        if (!sess.spokenAny && fullText) {
          this.streamingSession = null;
          await this.speak(fullText);
          return;
        }
        await sess.queue;
        return;
      }

      const tailRaw = displayStr.slice(sess.processedRawLength).trim();
      const tailChunks = tailRaw ? splitIntoSpeechChunks(tailRaw, 220) : [];
      if (tailChunks.length > 0) {
        const targetSystemVoiceURI =
          sess.profile.voiceURI && sess.profile.voiceURI !== 'auto'
            ? sess.profile.voiceURI
            : this.selectedSystemVoiceURI;
        if (!targetSystemVoiceURI && Date.now() >= this.neuralTtsUnavailableUntil) {
          for (const rc of tailChunks) {
            this.prefetchTTS(rc, sess.profile);
          }
        }
        this.notifySpeaking(true);
        sess.queue = sess.queue.then(async () => {
          for (const rc of tailChunks) {
            if (sess.reqId !== this.speakRequestId) return;
            audioFocusManager.acquireFocus('speaking');
            await this.speakSingleUtterance(rc, sess.profile, undefined, sess.reqId);
          }
        });
      }

      await sess.queue;
    } finally {
      if (this.streamingSession === sess) {
        this.streamingSession = null;
      }
      if (sess.reqId === this.speakRequestId) {
        this.notifySpeaking(false);
      }
    }
  }

  public abortStreamingSpeechSession(): void {
    if (this.streamingSession) {
      this.streamingSession.active = false;
      this.streamingSession = null;
      this.stop();
    }
  }

  /**
   * Resolves and speaks the COMPLETE final JARVIS answer (Display Text + Spoken Response fallback).
   */
  public async speakFullResponse(
    spokenResponse?: string | null,
    displayText?: string | null,
    override?: {
      pitch?: number;
      rate?: number;
      volume?: number;
      voiceId?: string;
      systemVoiceURI?: string;
    }
  ): Promise<void> {
    const fullText = resolveFullSpokenText(spokenResponse, displayText);
    if (!fullText) return;
    return this.speak(fullText, override);
  }

  /**
   * Main global speech execution pipeline.
   * Speaks EVERY response from the first word to the last word via sequential chunked playback.
   * Never drops mid-response, never enforces 1200-char caps, and holds speaking state continuously
   * until all chunks finish or the user explicitly stops speech.
   */
  public async speak(
    text: string,
    override?: {
      pitch?: number;
      rate?: number;
      volume?: number;
      voiceId?: string;
      systemVoiceURI?: string;
    }
  ): Promise<void> {
    if (typeof window === 'undefined') return;

    const chunks = splitIntoSpeechChunks(text, 220);
    if (chunks.length === 0) return;

    // Stop any previous playback cleanly without releasing audio focus or flickering UI state
    this.cancelPlaybackOnly();
    const currentReqId = this.speakRequestId;
    this.notifySpeaking(true);

    const profile = override?.voiceId
      ? this.getAllProfiles().find((p) => p.id === override.voiceId) || this.currentProfile
      : this.currentProfile;

    const targetSystemVoiceURI =
      override?.systemVoiceURI !== undefined
        ? override.systemVoiceURI && override.systemVoiceURI !== 'auto'
          ? override.systemVoiceURI
          : null
        : profile.voiceURI && profile.voiceURI !== 'auto'
        ? profile.voiceURI
        : this.selectedSystemVoiceURI;

    let consecutiveFailures = 0;

    try {
      for (let i = 0; i < chunks.length; i++) {
        if (currentReqId !== this.speakRequestId) return;

        // Keep AudioFocus speaking timestamp fresh so multi-minute responses never trip watchdog
        audioFocusManager.acquireFocus('speaking');

        const chunkText = chunks[i];

        // Prefetch the next 2 chunks immediately while current chunk plays for gapless Gemini TTS
        if (!targetSystemVoiceURI && Date.now() >= this.neuralTtsUnavailableUntil) {
          if (i + 1 < chunks.length) {
            this.prefetchTTS(chunks[i + 1], profile);
          }
          if (i + 2 < chunks.length) {
            this.prefetchTTS(chunks[i + 2], profile);
          }
        }

        const played = await this.speakSingleUtterance(chunkText, profile, override, currentReqId);

        if (currentReqId !== this.speakRequestId) {
          return;
        }

        if (played) {
          consecutiveFailures = 0;
        } else {
          consecutiveFailures += 1;
          console.warn(
            `[VoiceManager] Chunk ${i + 1}/${chunks.length} failed across TTS engines (streak=${consecutiveFailures}).`
          );
          if (consecutiveFailures >= 2 || (!targetSystemVoiceURI && !this.allowOfflineDeviceFallback)) {
            break;
          }
        }
      }
    } finally {
      if (currentReqId === this.speakRequestId) {
        this.notifySpeaking(false);
      }
    }
  }

  public previewVoice(profile: VoiceProfile): Promise<void> {
    this.unlockAudio();
    this.resetNeuralTtsState();
    const previewPhrases: Record<string, string> = {
      jarvis:
        'Namaste dost! Main Jarvis hoon. Aapki natural male voice mein bilkul ready hoon, bataiye aaj kya karein?',
      mohit: 'Bilkul ready hoon yaar! Aap batao aaj kya kaam karna hai ya kis baare mein baat karein?',
      clone:
        'Namaste dost. Maine aapki awaaz ko seekh liya hai. Ab main aapke sabhi sawaalon ke jawab aapki hi voice me doonga.',
      friday:
        'Hello dost! Main Friday hoon. Apni sweet young girl voice mein aapke saath baat karne ke liye bilkul ready hoon.',
      titan: 'Defense protocols operational. Systems standing by at maximum readiness.',
      custom: 'Custom voice matrix synchronized. Voice synthesis active.',
    };

    const phrase = previewPhrases[profile.type] || previewPhrases.jarvis;
    return this.speak(phrase, {
      pitch: profile.pitch,
      rate: profile.rate,
      volume: profile.volume,
      voiceId: profile.id,
      systemVoiceURI: profile.voiceURI,
    });
  }

  public previewSystemVoice(_voiceURI: string, voiceName?: string, lang?: string): Promise<void> {
    this.unlockAudio();
    this.resetNeuralTtsState();
    const isFriday = this.currentProfile.type === 'friday';
    const isHindi = lang && lang.toLowerCase().startsWith('hi');
    const sampleText = isFriday
      ? isHindi
        ? 'नमस्ते! मैं फ्राइडे हूँ। अब केवल मेरी नेचुरल आवाज़ ही चलेगी।'
        : `Hello! Main Friday hoon. ${
            voiceName ? voiceName.replace(/\([^)]*\)/g, '').trim() : 'Friday'
          } voice preview bilkul ready hai.`
      : isHindi
      ? 'नमस्ते दोस्त, मैं जार्विस हूँ। अब केवल जार्विस की नेचुरल आवाज़ ही चलेगी।'
      : `Namaste dost, main Jarvis hoon. ${
          voiceName ? voiceName.replace(/\([^)]*\)/g, '').trim() : 'JARVIS'
        } voice preview ready hai.`;
    return this.speak(sampleText, {
      pitch: this.currentProfile.pitch,
      rate: this.currentProfile.rate,
      volume: this.currentProfile.volume,
    });
  }

  public previewCurrentSettings(userName: string = 'Boss'): Promise<void> {
    this.unlockAudio();
    this.resetNeuralTtsState();
    const isFriday = this.currentProfile.type === 'friday';
    const styleLine = isFriday
      ? this.voiceStyle === 'calm'
        ? 'Main Friday hoon — shant aur pyare andaz mein baat kar rahi hoon.'
        : this.voiceStyle === 'energetic'
        ? 'Main Friday hoon — full energy aur khushi ke saath bilkul ready hoon!'
        : 'Main Friday hoon — natural aur warm andaz mein aapke saath hoon.'
      : this.voiceStyle === 'calm'
      ? 'Main Jarvis hoon — shant aur aaramdayak andaz mein baat kar raha hoon.'
      : this.voiceStyle === 'energetic'
      ? 'Main Jarvis hoon — full energy aur tez andaz mein bilkul ready hoon!'
      : 'Main Jarvis hoon — natural aur balanced andaz mein madad ke liye taiyar hoon.';
    return this.speak(`Namaste ${userName}! ${styleLine}`);
  }

  public getEngineStatus() {
    const cooldownRemaining = Math.max(0, this.neuralTtsUnavailableUntil - Date.now());
    return {
      isSpeaking: this.isSpeakingState,
      voiceStyle: this.voiceStyle,
      voiceId: this.currentProfile.id,
      systemVoiceURI: this.selectedSystemVoiceURI,
      allowOfflineDeviceFallback: this.allowOfflineDeviceFallback,
      neuralTtsCooldownRemainingMs: cooldownRemaining,
      engineNotice: this.lastEngineNotice,
    };
  }
}

export const voiceManager = new VoiceManager();
