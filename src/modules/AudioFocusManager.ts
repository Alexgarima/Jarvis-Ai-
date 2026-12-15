import { offlineMusicManager } from './OfflineMusicManager';

export type AudioFocusSource = 'listening' | 'speaking' | 'processing';

export interface AudioFocusState {
  hasFocus: boolean;
  activeSources: AudioFocusSource[];
  nativeFocusGranted: boolean;
  pausedLocalMusic: boolean;
  pausedDomMediaCount: number;
  lastChangeAt: number;
  lastReason: string;
}

type AudioFocusListener = (state: AudioFocusState) => void;

const DEFAULT_RELEASE_GRACE_MS = 750;
const IMMEDIATE_RELEASE_GRACE_MS = 180;
const STALE_LISTENING_MS = 90_000;
const STALE_SPEAKING_MS = 180_000;
const STALE_PROCESSING_MS = 25_000;

class AudioFocusManager {
  private activeSources: Set<AudioFocusSource> = new Set();
  private sourceAcquiredAt: Map<AudioFocusSource, number> = new Map();
  private hasFocus: boolean = false;
  private nativeFocusGranted: boolean = false;
  private pausedLocalMusic: boolean = false;
  private isApplyingInternalPause: boolean = false;
  private pausedDomMedia: Set<HTMLMediaElement> = new Set();
  private releaseGraceTimerId: number | null = null;
  private safetyWatchdogTimerId: number | null = null;
  private lastChangeAt: number = 0;
  private lastReason: string = 'idle';
  private listeners: Set<AudioFocusListener> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      // Release focus gracefully if external OS focus is lost (e.g. incoming phone call)
      window.addEventListener('jarvis-audio-focus-lost', () => {
        this.handleExternalFocusLoss();
      });

      window.addEventListener('pagehide', () => {
        this.forceReleaseAll(false);
      });

      window.addEventListener('beforeunload', () => {
        this.forceReleaseAll(false);
      });

      offlineMusicManager.onPlaybackControl((action) => {
        if (!this.isApplyingInternalPause && (action === 'pause' || action === 'stop' || action === 'play')) {
          this.clearPendingLocalResume();
        }
      });
    }
  }

  private getAndroidBridge(): any {
    if (typeof window === 'undefined') return null;
    return (window as any).JarvisAndroid || null;
  }

  public isApplyingPause(): boolean {
    return this.isApplyingInternalPause;
  }

  public subscribe(listener: AudioFocusListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.getState());
    } catch {}
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): AudioFocusState {
    return {
      hasFocus: this.hasFocus,
      activeSources: Array.from(this.activeSources),
      nativeFocusGranted: this.nativeFocusGranted,
      pausedLocalMusic: this.pausedLocalMusic,
      pausedDomMediaCount: this.pausedDomMedia.size,
      lastChangeAt: this.lastChangeAt,
      lastReason: this.lastReason,
    };
  }

  private notify() {
    const snapshot = this.getState();
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {}
    });
  }

  private clearReleaseTimer() {
    if (this.releaseGraceTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.releaseGraceTimerId);
      this.releaseGraceTimerId = null;
    }
  }

  private ensureWatchdog() {
    if (typeof window === 'undefined') return;
    if (this.safetyWatchdogTimerId !== null) return;
    this.safetyWatchdogTimerId = window.setInterval(() => {
      if (this.activeSources.size === 0) {
        this.stopWatchdog();
        return;
      }
      const now = Date.now();
      let changed = false;
      for (const source of Array.from(this.activeSources)) {
        const startedAt = this.sourceAcquiredAt.get(source) || now;
        const limit =
          source === 'processing'
            ? STALE_PROCESSING_MS
            : source === 'speaking'
              ? STALE_SPEAKING_MS
              : STALE_LISTENING_MS;
        if (now - startedAt > limit) {
          this.activeSources.delete(source);
          this.sourceAcquiredAt.delete(source);
          changed = true;
        }
      }
      if (changed) {
        if (this.activeSources.size === 0) {
          this.releaseAllInternal(true);
        } else {
          this.notify();
        }
      }
    }, 5000);
  }

  private stopWatchdog() {
    if (this.safetyWatchdogTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.safetyWatchdogTimerId);
      this.safetyWatchdogTimerId = null;
    }
  }

  /**
   * Acquires transient audio focus for the given source ('listening' | 'speaking' | 'processing').
   * Pauses any active third-party Android media, OfflineMusicManager playback, or in-page media elements.
   */
  public acquireFocus(source: AudioFocusSource): boolean {
    if (typeof window === 'undefined') return false;

    this.clearReleaseTimer();
    const alreadyHadSource = this.activeSources.has(source);
    this.activeSources.add(source);
    this.sourceAcquiredAt.set(source, Date.now());
    this.ensureWatchdog();

    if (this.hasFocus) {
      if (!alreadyHadSource) {
        this.lastReason = `held:${source}`;
        this.lastChangeAt = Date.now();
        this.notify();
      }
      return this.nativeFocusGranted || true;
    }

    // 1. Pause local OfflineMusicManager playback if currently playing
    try {
      const musicState = offlineMusicManager.getState();
      if (musicState.isPlaying) {
        this.pausedLocalMusic = true;
        this.isApplyingInternalPause = true;
        try {
          offlineMusicManager.pause();
        } finally {
          this.isApplyingInternalPause = false;
        }
      }
    } catch {
      this.isApplyingInternalPause = false;
    }

    // 2. Pause any other active HTML5 <audio>/<video> elements in the DOM (excluding JARVIS TTS)
    try {
      if (typeof document !== 'undefined') {
        const mediaNodes = document.querySelectorAll('audio, video');
        mediaNodes.forEach((el) => {
          const media = el as HTMLMediaElement;
          if (media.dataset?.jarvisTts === 'true') return;
          if (!media.paused && !media.ended) {
            try {
              media.pause();
              this.pausedDomMedia.add(media);
            } catch {}
          }
        });
      }
    } catch {}

    // 3. Request Android system transient audio focus (AUDIOFOCUS_GAIN_TRANSIENT) to pause Spotify/YouTube/etc.
    let nativeGranted = false;
    try {
      const bridge = this.getAndroidBridge();
      if (bridge && typeof bridge.requestTransientAudioFocus === 'function') {
        nativeGranted = Boolean(bridge.requestTransientAudioFocus(source));
      }
    } catch {}

    this.hasFocus = true;
    this.nativeFocusGranted = nativeGranted;
    this.lastChangeAt = Date.now();
    this.lastReason = `acquired:${source}`;
    this.notify();
    return true;
  }

  /**
   * Releases an audio focus source. When no active sources remain, waits a brief grace period
   * (so seamless transitions like listening -> processing -> speaking -> next listening never blip)
   * before abandoning Android audio focus and resuming any paused media.
   */
  public releaseFocus(source: AudioFocusSource, immediate: boolean = false): void {
    if (typeof window === 'undefined') return;

    this.activeSources.delete(source);
    this.sourceAcquiredAt.delete(source);

    if (this.activeSources.size > 0) {
      this.lastReason = `released:${source}`;
      this.lastChangeAt = Date.now();
      this.notify();
      return;
    }

    if (!this.hasFocus) {
      this.stopWatchdog();
      return;
    }

    this.clearReleaseTimer();
    const delayMs = immediate ? IMMEDIATE_RELEASE_GRACE_MS : DEFAULT_RELEASE_GRACE_MS;

    this.releaseGraceTimerId = window.setTimeout(() => {
      this.releaseGraceTimerId = null;
      if (this.activeSources.size === 0 && this.hasFocus) {
        this.releaseAllInternal(true);
      }
    }, delayMs);
  }

  /**
   * Prevents AudioFocusManager from auto-resuming OfflineMusicManager if the user explicitly
   * issued a pause/stop/play music command during the voice interaction.
   */
  public clearPendingLocalResume(): void {
    if (!this.isApplyingInternalPause) {
      this.pausedLocalMusic = false;
      this.pausedDomMedia.clear();
    }
  }

  /**
   * Immediately releases all held audio focus tokens.
   */
  public forceReleaseAll(resumeMedia: boolean = true): void {
    this.clearReleaseTimer();
    this.activeSources.clear();
    this.sourceAcquiredAt.clear();
    this.stopWatchdog();
    if (this.hasFocus || this.nativeFocusGranted) {
      this.releaseAllInternal(resumeMedia);
    } else if (!resumeMedia) {
      this.pausedLocalMusic = false;
      this.pausedDomMedia.clear();
    }
  }

  private handleExternalFocusLoss(): void {
    // Another high-priority app (e.g., incoming cellular call) took permanent audio focus.
    // Do NOT auto-resume background music over a phone call.
    this.forceReleaseAll(false);
    this.lastReason = 'external_focus_loss';
    this.lastChangeAt = Date.now();
    this.notify();
  }

  private releaseAllInternal(resumeMedia: boolean): void {
    this.stopWatchdog();
    const shouldResumeLocal = resumeMedia && this.pausedLocalMusic;
    const domToResume = resumeMedia ? Array.from(this.pausedDomMedia) : [];

    this.hasFocus = false;
    this.nativeFocusGranted = false;
    this.pausedLocalMusic = false;
    this.pausedDomMedia.clear();

    // 1. Abandon Android OS transient audio focus so third-party apps (Spotify/YT/etc.) resume
    try {
      const bridge = this.getAndroidBridge();
      if (bridge && typeof bridge.abandonTransientAudioFocus === 'function') {
        bridge.abandonTransientAudioFocus();
      }
    } catch {}

    // 2. Resume local OfflineMusicManager playback if JARVIS had paused it
    if (shouldResumeLocal) {
      try {
        void offlineMusicManager.play();
      } catch {}
    }

    // 3. Resume any DOM media elements paused by JARVIS
    for (const media of domToResume) {
      try {
        if (media && media.isConnected && media.paused) {
          const p = media.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        }
      } catch {}
    }

    this.lastChangeAt = Date.now();
    this.lastReason = resumeMedia ? 'abandoned_and_resumed' : 'abandoned_silent';
    this.notify();
  }
}

export const audioFocusManager = new AudioFocusManager();
