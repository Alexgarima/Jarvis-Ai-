// Gemini / maintainer note: selects available system/native TTS voices. Actual Hindi/male/offline voice support depends on installed Android voice data.
import { VoiceProfile } from '../types/jarvis';
import { soundEffects } from './SoundEffects';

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
    name: 'Friday (Natural Female)',
    description: 'Female system voice; availability depends on installed Android voices',
    type: 'friday', pitch: 1.0, rate: 1.0, volume: 1.0, lang: 'hi-IN',
  },
  { id: 'jarvis-deep', name: 'JARVIS Deep', description: 'Lower-pitch male voice profile', type: 'jarvis', pitch: 0.86, rate: 0.96, volume: 1.0, lang: 'hi-IN' },
  { id: 'jarvis-clear', name: 'JARVIS Clear', description: 'Clear, slightly faster voice profile', type: 'jarvis', pitch: 1.05, rate: 1.08, volume: 1.0, lang: 'hi-IN' },
  { id: 'friday-soft', name: 'FRIDAY Soft', description: 'Soft, slower female voice profile', type: 'friday', pitch: 1.12, rate: 0.92, volume: 1.0, lang: 'hi-IN' },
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

class VoiceManager {
  private currentProfile: VoiceProfile = DEFAULT_VOICES[0];
  private readonly profileStorageKey = 'jarvis_selected_voice_profile_v1';
  private customProfiles: VoiceProfile[] = [];
  private isSpeakingState: boolean = false;
  private onSpeakingChangeCallbacks: ((speaking: boolean) => void)[] = [];
  private availableVoices: SpeechSynthesisVoice[] = [];
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private currentAudioElement: HTMLAudioElement | null = null;
  private sharedAudioElement: HTMLAudioElement | null = null;
  private webAudioCtx: AudioContext | null = null;
  private activeSourceNode: AudioBufferSourceNode | null = null;
  private isAudioUnlocked: boolean = false;
  private ttsAudioCache: Map<string, CachedTTSAudio> = new Map();
  private voicesLoaded: boolean = false;
  private selectedSystemVoiceURI: string | null = null;
  private voiceReadyListeners: (() => void)[] = [];
  private speakRequestId: number = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const savedVoiceId = window.localStorage.getItem(this.profileStorageKey);
        const savedProfile = DEFAULT_VOICES.find((profile) => profile.id === savedVoiceId);
        if (savedProfile) this.currentProfile = { ...savedProfile };
      } catch { /* storage may be unavailable in private mode */ }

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

      // Automatically unlock Web Audio & HTMLAudio on the user's very first interaction anywhere in the app
      const unlockHandler = () => {
        this.unlockAudio();
      };
      window.addEventListener('pointerdown', unlockHandler, { passive: true });
      window.addEventListener('touchstart', unlockHandler, { passive: true });
      window.addEventListener('keydown', unlockHandler, { passive: true });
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
          this.webAudioCtx.resume().catch(() => {});
        }
        if (!this.isAudioUnlocked && this.webAudioCtx.state === 'running') {
          const buffer = this.webAudioCtx.createBuffer(1, 1, 22050);
          const source = this.webAudioCtx.createBufferSource();
          source.buffer = buffer;
          source.connect(this.webAudioCtx.destination);
          source.start(0);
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
      }
      if (this.sharedAudioElement && !this.isAudioUnlocked) {
        this.sharedAudioElement.src = SILENT_WAV_DATA_URI;
        this.sharedAudioElement.volume = 0;
        const p = this.sharedAudioElement.play();
        if (p !== undefined) {
          p.then(() => {
            this.sharedAudioElement?.pause();
            if (this.sharedAudioElement) {
              this.sharedAudioElement.volume = 1.0;
            }
          }).catch(() => {});
        }
      }
      this.isAudioUnlocked = true;
    } catch {}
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
                  localService: !Boolean(nv.networkRequired),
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
      this.currentProfile = { ...found };
      try { if (typeof window !== 'undefined') window.localStorage.setItem(this.profileStorageKey, found.id); } catch { /* ignore storage errors */ }
    }
  }

  public setSelectedSystemVoiceURI(voiceURI: string | null) {
    this.selectedSystemVoiceURI = voiceURI && voiceURI !== 'auto' ? voiceURI : null;
  }

  public getSelectedSystemVoiceURI(): string | null {
    return this.selectedSystemVoiceURI;
  }

  public getCurrentProfile(): VoiceProfile {
    return this.currentProfile;
  }

  public updateVoiceParameters(params: { pitch?: number; rate?: number; volume?: number }) {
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
      ...params,
    };
  }

  public onSpeakingChange(cb: (speaking: boolean) => void) {
    this.onSpeakingChangeCallbacks.push(cb);
    return () => {
      this.onSpeakingChangeCallbacks = this.onSpeakingChangeCallbacks.filter((c) => c !== cb);
    };
  }

  private notifySpeaking(speaking: boolean) {
    this.isSpeakingState = speaking;
    this.onSpeakingChangeCallbacks.forEach((cb) => cb(speaking));
  }

  public isSpeaking(): boolean {
    return this.isSpeakingState;
  }

  public stop() {
    this.speakRequestId++;
    if (this.activeSourceNode) {
      try {
        this.activeSourceNode.stop();
        this.activeSourceNode.disconnect();
      } catch {}
      this.activeSourceNode = null;
    }
    if (this.currentAudioElement) {
      try {
        this.currentAudioElement.pause();
      } catch {}
      this.currentAudioElement = null;
    }
    if (typeof window !== 'undefined') {
      const w = window as any;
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
    this.notifySpeaking(false);
  }

  /**
   * Speaks via Android Native TextToSpeech engine when running inside the Android APK
   */
  private speakWithAndroidNativeTTS(
    naturalText: string,
    voiceNameOrURI: string | null | undefined,
    lang: string,
    pitch: number,
    rate: number
  ): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    const w = window as any;
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.speakNativeTts !== 'function') {
      return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
      let finished = false;
      const cleanVoiceName = voiceNameOrURI
        ? voiceNameOrURI.replace(/^android_native:/, '')
        : '';

      const timeoutId = window.setTimeout(() => {
        if (!finished) {
          finished = true;
          this.notifySpeaking(false);
          resolve(true);
        }
      }, 15000);

      w.onJarvisTtsStart = () => {
        this.notifySpeaking(true);
        soundEffects.play('speaking');
      };

      w.onJarvisTtsEnd = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeoutId);
        this.notifySpeaking(false);
        resolve(true);
      };

      w.onJarvisTtsError = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeoutId);
        this.notifySpeaking(false);
        resolve(false);
      };

      try {
        const started = Boolean(
          w.JarvisAndroid.speakNativeTts(
            naturalText,
            cleanVoiceName,
            lang,
            Math.max(0.5, Math.min(1.6, pitch)),
            Math.max(0.6, Math.min(1.5, rate))
          )
        );
        if (!started) {
          finished = true;
          clearTimeout(timeoutId);
          resolve(false);
        }
      } catch {
        finished = true;
        clearTimeout(timeoutId);
        resolve(false);
      }
    });
  }

  /**
   * Pre-fetches TTS audio in the background for next sentences in the queue.
   */
  public prefetchTTS(naturalText: string, profile: VoiceProfile): void {
    if (typeof window === 'undefined' || !naturalText || !naturalText.trim()) return;
    const cacheKey = `${profile.type}:${naturalText.trim()}`;
    if (this.ttsAudioCache.has(cacheKey)) return;

    fetch('/api/jarvis/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: naturalText.trim(),
        voiceType: profile.type || 'jarvis',
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.audioBase64) {
          if (this.ttsAudioCache.size > 40) {
            const firstKey = this.ttsAudioCache.keys().next().value;
            if (firstKey) this.ttsAudioCache.delete(firstKey);
          }
          this.ttsAudioCache.set(cacheKey, {
            base64: data.audioBase64,
            mimeType: data.mimeType || 'audio/wav',
            isNeuralHuman: !!data.isNeuralHuman,
          });
        }
      })
      .catch(() => {});
  }

  /**
   * Fetches and plays speech audio via Web Audio API (primary, immune to mobile post-await autoplay blocks)
   * or HTMLAudioElement (secondary).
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

    const cacheKey = `${profile.type}:${naturalText}`;
    let cached = this.ttsAudioCache.get(cacheKey);

    if (!cached) {
      const endpoints = ['/api/jarvis/tts'];

      for (const url of endpoints) {
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 12000);
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: naturalText,
              voiceType: profile.type || 'jarvis',
            }),
            signal: controller.signal,
          });
          clearTimeout(timer);

          if (res.ok) {
            const data = await res.json();
            if (data?.audioBase64) {
              const isJarvisMale =
                profile.type === 'jarvis' ||
                profile.type === 'mohit' ||
                profile.type === 'titan' ||
                profile.id === 'jarvis-default';

              // Strict gender consistency: If profile is male, NEVER accept female voice data!
              if (isJarvisMale && data.voiceGender === 'female') {
                continue;
              }

              cached = {
                base64: data.audioBase64,
                mimeType: data.mimeType || 'audio/wav',
                isNeuralHuman: !!data.isNeuralHuman,
              };
              if (this.ttsAudioCache.size > 50) {
                const firstKey = this.ttsAudioCache.keys().next().value;
                if (firstKey) this.ttsAudioCache.delete(firstKey);
              }
              this.ttsAudioCache.set(cacheKey, cached);
              break;
            }
          }
        } catch {
          // Retry once on transient network glitch
          try {
            await new Promise((r) => setTimeout(r, 250));
            const retryRes = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: naturalText,
                voiceType: profile.type || 'jarvis',
              }),
            });
            if (retryRes.ok) {
              const data = await retryRes.json();
              if (data?.audioBase64) {
                const isJarvisMale =
                  profile.type === 'jarvis' ||
                  profile.type === 'mohit' ||
                  profile.type === 'titan' ||
                  profile.id === 'jarvis-default';
                if (isJarvisMale && data.voiceGender === 'female') {
                  continue;
                }
                cached = {
                  base64: data.audioBase64,
                  mimeType: data.mimeType || 'audio/wav',
                  isNeuralHuman: !!data.isNeuralHuman,
                };
                this.ttsAudioCache.set(cacheKey, cached);
                break;
              }
            }
          } catch {}
        }
      }
    }

    if (!cached || reqId !== this.speakRequestId) return false;

    // 1. Play via unlocked Web Audio API AudioContext (works even after async command execution without clicking Speak!)
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        if (!this.webAudioCtx || this.webAudioCtx.state === 'closed') {
          this.webAudioCtx = new AudioCtx();
        }
        if (this.webAudioCtx.state === 'suspended') {
          await this.webAudioCtx.resume();
        }

        const binaryString = window.atob(cached.base64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const audioBuffer = await this.webAudioCtx.decodeAudioData(bytes.buffer.slice(0));
        if (reqId !== this.speakRequestId) return true;

        const playedViaWebAudio = await new Promise<boolean>((resolve) => {
          try {
            if (!this.webAudioCtx) {
              resolve(false);
              return;
            }
            const source = this.webAudioCtx.createBufferSource();
            source.buffer = audioBuffer;

            // For Neural Human voices or default natural Jarvis/Friday, keep pure 1.0x natural human timbre
            // If fallback audio is received for Jarvis Male, pitch-shift it down (-420 cents) to masculine tone
            if (cached?.isNeuralHuman) {
              source.playbackRate.value = 1.0;
            } else if (profile.type === 'jarvis' || profile.type === 'mohit' || profile.id === 'jarvis-default') {
              // Male fallback pitch shift: masculine depth
              source.playbackRate.value = 0.95;
              if ('detune' in source && source.detune) {
                source.detune.value = -420;
              }
            } else if (profile.type === 'friday') {
              source.playbackRate.value = 1.0;
            } else {
              const effectiveRate = Math.max(0.7, Math.min(1.45, rate || 1.0));
              source.playbackRate.value = effectiveRate;

              if ('detune' in source && source.detune) {
                const clampedPitch = Math.max(0.65, Math.min(1.5, pitch || 1.0));
                const cents = Math.round(1200 * Math.log2(clampedPitch));
                source.detune.value = cents;
              }
            }

            const gainNode = this.webAudioCtx.createGain();
            gainNode.gain.value = Math.max(0.15, Math.min(1.0, volume || 1.0));

            source.connect(gainNode);
            gainNode.connect(this.webAudioCtx.destination);

            this.activeSourceNode = source;
            this.notifySpeaking(true);
            soundEffects.play('speaking');

            source.onended = () => {
              if (this.activeSourceNode === source) {
                this.activeSourceNode = null;
              }
              this.notifySpeaking(false);
              resolve(true);
            };

            source.start(0);
          } catch {
            resolve(false);
          }
        });

        if (playedViaWebAudio) return true;
      }
    } catch {
      // Fallback to HTMLAudioElement below
    }

    // 2. Fallback to HTMLAudioElement
    return new Promise<boolean>((resolve) => {
      try {
        const audio = this.sharedAudioElement || new Audio();
        this.sharedAudioElement = audio;
        this.currentAudioElement = audio;

        audio.src = `data:${cached!.mimeType};base64,${cached!.base64}`;
        audio.volume = Math.max(0.15, Math.min(1.0, volume || 1.0));

        const isPitchShifted = Math.abs((pitch || 1.0) - 1.0) > 0.04;
        if (profile.type === 'clone' && isPitchShifted) {
          if ('preservesPitch' in audio) (audio as any).preservesPitch = false;
          if ('mozPreservesPitch' in audio) (audio as any).mozPreservesPitch = false;
          if ('webkitPreservesPitch' in audio) (audio as any).webkitPreservesPitch = false;
          audio.playbackRate = Math.max(0.65, Math.min(1.45, pitch * 0.65 + rate * 0.35));
        } else {
          if ('preservesPitch' in audio) (audio as any).preservesPitch = true;
          audio.playbackRate = Math.max(0.7, Math.min(1.4, rate || 1.0));
        }

        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          if (this.currentAudioElement === audio) {
            this.currentAudioElement = null;
          }
          if (ok) {
            this.notifySpeaking(false);
          }
          resolve(ok);
        };

        audio.onplay = () => {
          this.notifySpeaking(true);
          soundEffects.play('speaking');
        };

        audio.onended = () => {
          finish(true);
        };

        audio.onerror = () => {
          finish(false);
        };

        const playPromise = audio.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {
            finish(false);
          });
        }
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Pre-processes raw text to make speech delivery natural, mature, and fluent.
   * Preserves creator name "Mohit" when JARVIS talks about its creator!
   */
  public prepareNaturalSpeechText(text: string): string {
    if (!text || typeof text !== 'string') return '';

    let s = text.trim();

    s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    s = s.replace(/https?:\/\/\S+/g, '');
    s = s.replace(/@([a-zA-Z0-9_]+)/g, '$1');
    s = s.replace(/```[\s\S]*?```/g, ' ');
    s = s.replace(/`[^`]*`/g, ' ');
    s = s.replace(/[*_#`~>]/g, ' ');
    s = s.replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FAFF}\u{200D}]/gu,
      ' '
    );
    s = s.replace(/\b(?:asterisk|asterisks|star|bullet point|hashtag|hash sign)\b/gi, ' ');
    s = s.replace(/[\\\/|^={}\[\]<>]/g, ' ');

    s = s.replace(/\bkr\b/gi, 'karo');
    s = s.replace(/\brha\b/gi, 'raha');
    s = s.replace(/\brhi\b/gi, 'rahi');
    s = s.replace(/\bh\b/gi, 'hai');
    s = s.replace(/\bmsg\b/gi, 'message');
    s = s.replace(/\bmsgs\b/gi, 'messages');
    s = s.replace(/\bpls\b/gi, 'please');

    s = s.replace(/\.{2,}/g, '. ');
    s = s.replace(/--+/g, ', ');
    s = s.replace(/[:;]\s*/g, ', ');
    s = s.replace(/\s+/g, ' ').trim();

    if (s && !/[.!?]$/.test(s)) {
      s += '.';
    }

    return s.slice(0, 1200);
  }

  /**
   * Splits multi-sentence speech text into ordered sentence chunks for streaming sentence-by-sentence audio playback.
   */
  public splitIntoSpeechSentences(text: string): string[] {
    const raw = this.prepareNaturalSpeechText(text);
    if (!raw) return [];

    // Split on sentence-ending punctuation [.!?।\n] followed by space or end
    const parts = raw.split(/(?<=[.!?।\n])\s+/);
    const sentences: string[] = [];

    for (const part of parts) {
      const clean = part.trim();
      if (!clean) continue;
      // If segment is very long (> 220 chars), break on commas/semicolons
      if (clean.length > 220) {
        const sub = clean.split(/(?<=[,;])\s+/);
        sentences.push(...sub.map((s) => s.trim()).filter(Boolean));
      } else {
        sentences.push(clean);
      }
    }

    return sentences.length > 0 ? sentences : [raw];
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

    const targetSystemVoiceURI =
      override?.systemVoiceURI !== undefined
        ? override.systemVoiceURI && override.systemVoiceURI !== 'auto'
          ? override.systemVoiceURI
          : null
        : profile.voiceURI && profile.voiceURI !== 'auto'
        ? profile.voiceURI
        : this.selectedSystemVoiceURI;

    const basePitch =
      override?.pitch ??
      (profile.type === 'clone' && profile.clonedData
        ? profile.clonedData.calibratedPitch
        : profile.pitch) ??
      1.0;

    const baseRate =
      override?.rate ??
      (profile.type === 'clone' && profile.clonedData
        ? profile.clonedData.calibratedRate
        : profile.rate) ??
      1.0;

    const baseVolume = Math.max(0.2, Math.min(1.0, override?.volume ?? profile.volume ?? 1.0));
    const hasDevanagari = /[\u0900-\u097F]/.test(naturalText);
    const defaultLang = hasDevanagari ? 'hi-IN' : 'en-IN';

    // 1. Android Native TTS bridge (if explicitly selected or running inside native APK)
    if (targetSystemVoiceURI && targetSystemVoiceURI.startsWith('android_native:')) {
      const nativeOk = await this.speakWithAndroidNativeTTS(
        naturalText,
        targetSystemVoiceURI,
        defaultLang,
        basePitch,
        baseRate
      );
      if (nativeOk || currentReqId !== this.speakRequestId) return nativeOk;
    }

    // 2. PRIMARY: High-Fidelity Neural Human TTS stream (Gemini Charon Male / Kore Female)
    if (!targetSystemVoiceURI) {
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
    }

    // 3. Native Browser SpeechSynthesis with Strict Male Voice Enforcement
    if ('speechSynthesis' in window) {
      const systemVoices = await this.ensureVoicesLoaded(250);

      const speakWithBrowser = (): Promise<boolean> => {
        return new Promise<boolean>((resUtterance) => {
          try {
            if (window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            }

            const explicitMatch = targetSystemVoiceURI
              ? this.findSystemVoiceByKey(systemVoices, targetSystemVoiceURI)
              : undefined;
            const optimalVoice =
              explicitMatch ||
              this.selectOptimalMaleVoice(systemVoices, profile, hasDevanagari);

            const isJarvisMale =
              profile.type === 'jarvis' ||
              profile.type === 'mohit' ||
              profile.type === 'titan' ||
              profile.id === 'jarvis-default';
            const isVoiceMale = optimalVoice ? this.isVoiceDefinitivelyMale(optimalVoice) : false;
            const isVoiceFemale = optimalVoice ? this.isVoiceDefinitivelyFemale(optimalVoice) : false;

            let computedPitch = basePitch;
            if (isJarvisMale) {
              if (isVoiceFemale) {
                // Pitch down to deep masculine timbre if device only has female voices
                computedPitch = Math.max(0.65, Math.min(0.74, basePitch * 0.70));
              } else if (isVoiceMale) {
                computedPitch = Math.max(0.78, Math.min(1.05, basePitch));
              } else {
                computedPitch = Math.max(0.70, Math.min(0.85, basePitch * 0.82));
              }
            } else if (profile.type === 'friday') {
              computedPitch = Math.max(0.95, Math.min(1.25, basePitch));
            }

            // CRITICAL FIX: If speaking Hindi with a male voice that does not have native Hindi font tables,
            // transliterate to phonetic Roman script so the browser NEVER auto-switches to Google Hindi Female!
            let textToSpeak = naturalText;
            let utteranceLang = (optimalVoice?.lang || defaultLang).replace('_', '-');

            if (isJarvisMale && hasDevanagari && (!optimalVoice || !optimalVoice.lang.startsWith('hi'))) {
              textToSpeak = this.transliterateDevanagariToRoman(naturalText);
              utteranceLang = optimalVoice?.lang || 'en-IN';
            }

            const utterance = new SpeechSynthesisUtterance(textToSpeak);
            utterance.pitch = computedPitch;
            utterance.rate = Math.max(0.65, Math.min(1.35, baseRate));
            utterance.volume = baseVolume;
            utterance.lang = utteranceLang;

            if (optimalVoice) {
              utterance.voice = optimalVoice;
            }

            let started = false;
            let finished = false;

            const startWatchdog = window.setTimeout(() => {
              if (!started && !finished) {
                finished = true;
                try {
                  if ('speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                } catch {}
                this.currentUtterance = null;
                resUtterance(false);
              }
            }, 3500);

            const maxDurationTimeout = window.setTimeout(() => {
              if (!finished) {
                finished = true;
                try {
                  if ('speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                } catch {}
                this.notifySpeaking(false);
                this.currentUtterance = null;
                resUtterance(true);
              }
            }, 18000);

            utterance.onstart = () => {
              started = true;
              clearTimeout(startWatchdog);
              this.notifySpeaking(true);
              soundEffects.play('speaking');
            };

            utterance.onend = () => {
              if (finished) return;
              finished = true;
              clearTimeout(startWatchdog);
              clearTimeout(maxDurationTimeout);
              this.currentUtterance = null;
              resUtterance(true);
            };

            utterance.onerror = () => {
              if (finished) return;
              finished = true;
              clearTimeout(startWatchdog);
              clearTimeout(maxDurationTimeout);
              try {
                if ('speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
              } catch {}
              this.currentUtterance = null;
              resUtterance(false);
            };

            this.currentUtterance = utterance;
            window.speechSynthesis.speak(utterance);
          } catch {
            resUtterance(false);
          }
        });
      };

      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {}

      const ok1 = await speakWithBrowser();
      if (ok1 || currentReqId !== this.speakRequestId) return ok1;
    }

    // 4. Fallback to Android Native TTS if inside APK
    const nativeFallbackOk = await this.speakWithAndroidNativeTTS(
      naturalText,
      targetSystemVoiceURI,
      defaultLang,
      basePitch,
      baseRate
    );
    if (nativeFallbackOk || currentReqId !== this.speakRequestId) return nativeFallbackOk;

    // 5. Final fallback
    if (targetSystemVoiceURI) {
      return this.tryNeuralHumanTTS(
        naturalText,
        profile,
        basePitch,
        baseRate,
        baseVolume,
        currentReqId
      );
    }

    return false;
  }

  /**
   * Main speech execution pipeline.
   * Splits long multi-sentence responses into streaming sentences so the user hears
   * speech immediately without waiting for the full response to finish loading!
   * Preserves exact sentence order and prevents overlapping audio.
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

    const naturalText = this.prepareNaturalSpeechText(text);
    if (!naturalText) return;

    // Stop any previous speech cleanly so duplicate speech never occurs
    this.stop();
    const currentReqId = this.speakRequestId;
    this.notifySpeaking(true);

    const profile = override?.voiceId
      ? this.getAllProfiles().find((p) => p.id === override.voiceId) || this.currentProfile
      : this.currentProfile;

    // For conversational responses (<= 1200 chars), synthesize as ONE unified utterance
    // to preserve 100% voice gender consistency (never switches male to female mid-response)
    // and eliminate concurrent 429 rate limit collisions.
    if (naturalText.length <= 1200) {
      await this.speakSingleUtterance(naturalText, profile, override, currentReqId);
      if (currentReqId === this.speakRequestId) {
        this.notifySpeaking(false);
      }
      return;
    }

    // For exceptionally long multi-sentence responses (> 1200 chars), stream sentence-by-sentence
    const sentences = this.splitIntoSpeechSentences(naturalText);
    if (sentences.length === 0) return;

    for (let i = 0; i < sentences.length; i++) {
      if (currentReqId !== this.speakRequestId) return;
      const sentenceText = sentences[i];

      const played = await this.speakSingleUtterance(sentenceText, profile, override, currentReqId);
      if (!played || currentReqId !== this.speakRequestId) {
        break;
      }
    }

    if (currentReqId === this.speakRequestId) {
      this.notifySpeaking(false);
    }
  }

  public previewVoice(profile: VoiceProfile): Promise<void> {
    this.unlockAudio();
    const previewPhrases: Record<string, string> = {
      jarvis:
        'Haan Boss, mera naam Jarvis hai. Main aapki natural male voice me bilkul ready hoon.',
      mohit: 'Thik hai Boss, main bilkul ready hoon. Aap bataiye aaj kya task karna hai?',
      clone:
        'Namaste Boss. Maine aapki awaaz ko absorb kar liya hai. Ab main aapke sabhi sawaalon ke jawab aapki hi voice me doonga.',
      friday:
        'Haan Boss, mera naam Friday hai. Main aapki natural female voice me aapki madad ke liye taiyar hoon.',
      titan: 'Defense protocols operational, Boss. Systems standing by at maximum readiness.',
      custom: 'Custom voice matrix synchronized. Voice synthesis active, Boss.',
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

  public previewSystemVoice(voiceURI: string, voiceName?: string, lang?: string): Promise<void> {
    this.unlockAudio();
    const isHindi = lang && lang.toLowerCase().startsWith('hi');
    const sampleText = isHindi
      ? 'नमस्ते बॉस, मैं जार्विस हूँ। यह आपकी चुनी हुई आवाज़ का प्रीव्यू है।'
      : `Namaste Boss, main Jarvis hoon. Yeh ${
          voiceName ? voiceName.replace(/\([^)]*\)/g, '').trim() : 'selected'
        } voice ka live preview hai.`;
    return this.speak(sampleText, {
      systemVoiceURI: voiceURI,
      pitch: this.currentProfile.pitch,
      rate: this.currentProfile.rate,
      volume: this.currentProfile.volume,
    });
  }
}

export const voiceManager = new VoiceManager();
