import { soundEffects } from './SoundEffects';
import { speechManager } from './SpeechManager';
import { voiceManager } from './VoiceManager';
import { permissionManager } from './PermissionManager';

type WakeCallback = (inlineCommand?: string, matchedWakeWord?: string) => void;
type WakeStatusListener = (status: {
  enabled: boolean;
  listening: boolean;
  foregroundServiceActive: boolean;
  error?: string | null;
}) => void;

const WAKE_ENABLED_STORAGE_KEY = 'jarvis_wake_word_enabled_v2';

class BackgroundWakeManager {
  private recognition: any = null;
  private isEnabled: boolean = false;
  private isRunning: boolean = false;
  private isStarting: boolean = false;
  private isPausedForActiveSpeech: boolean = false;
  private wakeWord: string = 'Jarvis';
  private onWakeCallback: WakeCallback | null = null;
  private standbyCommandListener: ((cmd: string) => void) | null = null;
  private statusListeners: Set<WakeStatusListener> = new Set();
  private restartTimer: number | null = null;
  private wakeLock: any = null;
  private lastWakeTriggerTime: number = 0;
  private foregroundServiceActive: boolean = false;
  private lastError: string | null = null;
  private pendingNativeWake: { command: string; wakeWord: string } | null = null;

  private floatingOrbEnabled: boolean = true;

  constructor() {
    this.loadSavedState();
    this.initRecognition();
    this.setupLifecycleListeners();
    if (typeof window !== 'undefined') {
      window.addEventListener('jarvis-native-wake', ((event: Event) => {
        this.handleNativeWake((event as CustomEvent).detail || {});
      }) as EventListener);
      window.addEventListener('jarvis-native-resume', ((event: Event) => {
        const detail = (event as CustomEvent)?.detail;
        if (detail && detail.microphone === false && this.isEnabled) {
          this.isEnabled = false;
          this.isRunning = false;
          this.saveState(false);
          permissionManager.stopWakeForegroundService();
          this.foregroundServiceActive = false;
          this.lastError =
            'Microphone permission denied. Wake-word ("Jarvis") ke liye Microphone permission आवश्यक है।';
          this.notifyStatus();
        }
      }) as EventListener);
      const pending = (window as any).__JARVIS_PENDING_WAKE_COMMAND__;
      if (pending) {
        this.handleNativeWake(pending);
        (window as any).__JARVIS_PENDING_WAKE_COMMAND__ = null;
      }
    }
  }

  private handleNativeWake(detail: any) {
    if (typeof window !== 'undefined') {
      (window as any).__JARVIS_WAKE_COMMAND_ACK__ = true;
    }
    const command = String(detail?.command || '').trim();
    const wakeWord = String(detail?.wakeWord || this.wakeWord || 'Jarvis');
    this.lastWakeTriggerTime = Date.now();
    this.pauseForActiveInteraction();
    if (command && this.standbyCommandListener) {
      try { this.standbyCommandListener(command); } catch {}
    }
    if (this.onWakeCallback) {
      this.onWakeCallback(command, wakeWord);
    } else {
      this.pendingNativeWake = { command, wakeWord };
    }
  }

  private isNativeAndroid(): boolean {
    if (typeof window === 'undefined') return false;
    const bridge = (window as any).JarvisAndroid;
    return Boolean(bridge && typeof bridge.startWakeForegroundService === 'function');
  }

  private loadSavedState() {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(WAKE_ENABLED_STORAGE_KEY);
      if (saved !== null) {
        this.isEnabled = saved === 'true';
      }
    } catch {}
  }

  private saveState(enabled: boolean) {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(WAKE_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {}
  }

  public getSavedEnabledState(): boolean {
    return this.isEnabled;
  }

  public subscribeStatus(listener: WakeStatusListener): () => void {
    this.statusListeners.add(listener);
    listener({
      enabled: this.isEnabled,
      listening: this.isRunning,
      foregroundServiceActive: this.foregroundServiceActive,
      error: this.lastError,
    });
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatus() {
    const payload = {
      enabled: this.isEnabled,
      listening: this.isRunning,
      foregroundServiceActive: this.foregroundServiceActive,
      error: this.lastError,
    };
    this.statusListeners.forEach((fn) => {
      try {
        fn(payload);
      } catch {}
    });
  }

  private setupLifecycleListeners() {
    if (typeof window === 'undefined') return;

    // 1. Pause wake-word detector whenever SpeechManager is actively recording user command
    speechManager.onActiveRecordingStateChange((active) => {
      if (active) {
        this.pauseForActiveInteraction();
      } else {
        this.resumeAfterActiveInteraction();
      }
    });

    // 2. Pause wake-word detector while JARVIS is speaking TTS so JARVIS doesn't wake itself up
    voiceManager.onSpeakingChange((speaking) => {
      if (speaking) {
        this.pauseForActiveInteraction();
      } else {
        this.resumeAfterActiveInteraction();
      }
    });

    // 3. Respect Android / Browser visibility & background microphone rules
    document.addEventListener('visibilitychange', () => {
      if (!this.isEnabled) return;
      const isNativeAndroid = Boolean((window as any).JarvisAndroid);

      if (document.visibilityState === 'hidden') {
        if (!isNativeAndroid) {
          // Standard mobile browsers restrict background tab microphone access; pause cleanly to save battery
          this.stopInternalRecognition();
        }
      } else if (document.visibilityState === 'visible') {
        this.requestScreenWakeLock();
        if (isNativeAndroid) {
          // On APK, JarvisWakeForegroundService only listens while backgrounded; keep paused in foreground.
          if (this.foregroundServiceActive) {
            permissionManager.pauseWakeForegroundService();
            this.isRunning = false;
            this.notifyStatus();
          }
          return;
        }
        if (!this.isPausedForActiveSpeech && !speechManager.isListening() && !voiceManager.isSpeaking()) {
          this.scheduleRestart(450);
        }
      }
    });
  }

  private pauseForActiveInteraction() {
    this.isPausedForActiveSpeech = true;
    this.clearRestartTimer();
    if (this.isNativeAndroid() && this.foregroundServiceActive) {
      permissionManager.pauseWakeForegroundService();
      this.isRunning = false;
      this.notifyStatus();
      return;
    }
    this.stopInternalRecognition();
  }

  private resumeAfterActiveInteraction() {
    if (!this.isEnabled) {
      this.isPausedForActiveSpeech = false;
      return;
    }
    this.clearRestartTimer();
    this.restartTimer = window.setTimeout(() => {
      if (speechManager.isListening() || voiceManager.isSpeaking()) {
        return;
      }
      this.isPausedForActiveSpeech = false;
      if (this.isEnabled && this.isNativeAndroid() && this.foregroundServiceActive) {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          permissionManager.pauseWakeForegroundService();
          this.isRunning = false;
          this.notifyStatus();
          return;
        }
        permissionManager.resumeWakeForegroundService();
        this.isRunning = true;
        this.notifyStatus();
      } else if (this.isEnabled && !this.isRunning) {
        this.startInternalRecognition();
      }
    }, 750);
  }

  private initRecognition(): boolean {
    if (this.recognition) return true;
    if (typeof window === 'undefined') return false;

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) return false;

    try {
      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.lang = 'en-IN';

      rec.onaudiostart = () => {
        this.suppressWakeBeep(750);
      };

      rec.onspeechend = () => {
        this.suppressWakeBeep(1000);
      };

      rec.onaudioend = () => {
        this.suppressWakeBeep(1000);
      };

      rec.onstart = () => {
        this.suppressWakeBeep(750);
        this.isStarting = false;
        this.isRunning = true;
        this.lastError = null;
        this.notifyStatus();
      };

      rec.onresult = (event: any) => {
        if (!this.isEnabled || this.isPausedForActiveSpeech) return;
        if (speechManager.isListening() || voiceManager.isSpeaking()) return;

        // Cooldown of 2.5 seconds between wake triggers to prevent duplicate triggers
        const now = Date.now();
        if (now - this.lastWakeTriggerTime < 2500) return;

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const rawTranscript = String(event.results[i][0]?.transcript || '').trim();
          if (!rawTranscript) continue;

          const detection = this.detectWakePhraseAndCommand(rawTranscript);
          if (detection.matched) {
            // If user is still mid-sentence after saying "Jarvis ...", wait for final result or short pause
            const isFinalResult = Boolean(event.results[i].isFinal);
            if (detection.inlineCommand && !isFinalResult && detection.inlineCommand.split(/\s+/).length < 3) {
              continue;
            }

            this.lastWakeTriggerTime = now;

            // Pause wake listener immediately before handing microphone to active command processor
            this.pauseForActiveInteraction();

            if (this.standbyCommandListener && detection.inlineCommand) {
              try {
                this.standbyCommandListener(detection.inlineCommand);
              } catch {}
            }
            if (this.onWakeCallback) {
              this.onWakeCallback(detection.inlineCommand, detection.wakeWordUsed);
            }
            break;
          }
        }
      };

      rec.onerror = (event: any) => {
        this.suppressWakeBeep(900);
        this.isStarting = false;
        const err = String(event?.error || '');

        if (err === 'no-speech' || err === 'aborted') {
          return;
        }

        if (err === 'not-allowed' || err === 'service-not-allowed') {
          this.isRunning = false;
          this.isEnabled = false;
          this.saveState(false);
          permissionManager.stopWakeForegroundService();
          this.foregroundServiceActive = false;
          this.lastError =
            'Microphone permission denied. Wake-word ("Jarvis") के लिए Microphone permission आवश्यक है।';
          this.notifyStatus();
          return;
        }

        if (err === 'network') {
          this.lastError = 'Wake-word detection paused: इंटरनेट कनेक्शन उपलब्ध नहीं है।';
          this.notifyStatus();
        }
      };

      rec.onend = () => {
        this.suppressWakeBeep(900);
        this.isStarting = false;
        this.isRunning = false;
        this.notifyStatus();

        if (
          this.isEnabled &&
          !this.isPausedForActiveSpeech &&
          !speechManager.isListening() &&
          !voiceManager.isSpeaking() &&
          (document.visibilityState === 'visible' || Boolean((window as any).JarvisAndroid))
        ) {
          // Calm 900ms backoff before restarting continuous wake listener to prevent mic ON/OFF loop & save battery
          this.scheduleRestart(900);
        }
      };

      this.recognition = rec;
      return true;
    } catch (e) {
      console.warn('Wake word SpeechRecognition init failed:', e);
      return false;
    }
  }

  private detectWakePhraseAndCommand(rawTranscript: string): {
    matched: boolean;
    inlineCommand: string;
    wakeWordUsed: string;
  } {
    const clean = rawTranscript.trim();
    const lower = clean.toLowerCase();
    const targetWake = (this.wakeWord || 'jarvis').toLowerCase().trim();

    const escapedTarget = targetWake.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wakeRegex = new RegExp(
      `(?:^|\\s)(?:(?:hey|hello|ok|okay|oye|sun|suno|accha|bhai|haan)\\s+)?(?:${escapedTarget}|jarvis|jarves|javis|जार्विस|जर्विस)(?=$|[\\s,.:;!?\\-])`,
      'i'
    );
    const match = wakeRegex.exec(clean);
    if (match) {
      const afterWake = clean
        .slice(match.index + match[0].length)
        .replace(/^[,.:;!\-?\s]+/, '')
        .trim();
      return {
        matched: true,
        inlineCommand: afterWake,
        wakeWordUsed: this.wakeWord || 'Jarvis',
      };
    }

    if (/\b(?:hey|hello|ok|hi|sun|suno)\s+service\b/i.test(lower)) {
      const idx = lower.indexOf('service');
      const afterWake = clean
        .slice(idx + 'service'.length)
        .replace(/^[,.:;!\-?\s]+/, '')
        .trim();
      return {
        matched: true,
        inlineCommand: afterWake,
        wakeWordUsed: this.wakeWord || 'Jarvis',
      };
    }

    return { matched: false, inlineCommand: '', wakeWordUsed: '' };
  }

  public setWakeWord(word: string) {
    this.wakeWord = word.trim() || 'Jarvis';
  }

  public setFloatingOrbEnabled(enabled: boolean) {
    this.floatingOrbEnabled = enabled;
    permissionManager.setWakeFloatingOrbEnabled(enabled);
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.isNativeAndroid()) return true; // Native Android SpeechRecognizer is used in APK.
    return Boolean(
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    );
  }

  public async setEnabled(
    enabled: boolean,
    onWake: WakeCallback
  ): Promise<{ success: boolean; error?: string }> {
    this.onWakeCallback = onWake;

    if (!enabled) {
      this.isEnabled = false;
      this.saveState(false);
      this.lastError = null;
      this.stop();
      permissionManager.stopWakeForegroundService();
      this.foregroundServiceActive = false;
      this.notifyStatus();
      return { success: true };
    }

    const nativeAndroid = this.isNativeAndroid();
    if (!nativeAndroid && !this.isSupported()) {
      const msg = 'इस डिवाइस/ब्राउज़र में Wake-Word Speech Recognition उपलब्ध नहीं है।';
      this.lastError = msg;
      this.isEnabled = false;
      this.saveState(false);
      this.notifyStatus();
      return { success: false, error: msg };
    }

    // Request runtime Microphone permission before activating Wake-Up
    const perm = await permissionManager.ensureMicrophonePermission();
    if (!perm.granted) {
      const msg =
        perm.message ||
        'Wake-Up ("Jarvis") चालू करने के लिए Microphone permission आवश्यक है।';
      this.lastError = msg;
      this.isEnabled = false;
      this.saveState(false);
      this.notifyStatus();
      return { success: false, error: msg };
    }

    this.isEnabled = true;
    this.saveState(true);
    this.lastError = null;

    // Native APK uses Android SpeechRecognizer in a microphone foreground service.
    // Browser/PWA uses Web Speech only while the page is visible.
    if (nativeAndroid) {
      permissionManager.setWakeFloatingOrbEnabled(this.floatingOrbEnabled);
      this.foregroundServiceActive = permissionManager.startWakeForegroundService(this.wakeWord);
      if (!this.foregroundServiceActive) {
        this.isEnabled = false;
        this.saveState(false);
        const msg = 'Android का background microphone service शुरू नहीं हुआ। Microphone और notification permissions जाँचें।';
        this.lastError = msg;
        this.notifyStatus();
        return { success: false, error: msg };
      }
      const isForegroundVisible =
        typeof document !== 'undefined' && document.visibilityState === 'visible';
      if (isForegroundVisible) {
        // Warm up foreground service while Activity is resumed (Android 12+), then pause so WebView owns foreground mic
        permissionManager.pauseWakeForegroundService();
        this.isRunning = false;
        this.isPausedForActiveSpeech = false;
      } else {
        this.isRunning = true;
        this.isPausedForActiveSpeech = false;
      }
      this.notifyStatus();
      if (this.pendingNativeWake) {
        const pending = this.pendingNativeWake;
        this.pendingNativeWake = null;
        this.handleNativeWake(pending);
      }
      return { success: true };
    }

    await this.requestScreenWakeLock();
    if (!speechManager.isListening() && !voiceManager.isSpeaking()) {
      this.isPausedForActiveSpeech = false;
      this.startInternalRecognition();
    }
    this.notifyStatus();
    return { success: true };
  }

  private suppressWakeBeep(durationMs: number = 1000) {
    soundEffects.suppressTemporarily(durationMs);
    if (typeof window === 'undefined') return;
    try {
      const bridge = (window as any).JarvisAndroid;
      if (bridge && typeof bridge.suppressMicOpenBeep === 'function') {
        bridge.suppressMicOpenBeep(durationMs);
      }
    } catch {}
  }

  private startInternalRecognition() {
    if (!this.isEnabled || this.isPausedForActiveSpeech) return;
    if (this.isNativeAndroid() && this.foregroundServiceActive) {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        permissionManager.pauseWakeForegroundService();
        this.isRunning = false;
        this.notifyStatus();
        return;
      }
      permissionManager.resumeWakeForegroundService();
      this.isRunning = true;
      this.notifyStatus();
      return;
    }
    if (speechManager.isListening() || voiceManager.isSpeaking()) return;
    if (this.isRunning || this.isStarting) return;

    if (!this.initRecognition()) return;

    try {
      this.suppressWakeBeep(1150);
      this.isStarting = true;
      this.recognition.start();
    } catch (e: any) {
      this.isStarting = false;
      if (String(e?.message || '').includes('already started')) {
        this.isRunning = true;
        this.notifyStatus();
      }
    }
  }

  private stopInternalRecognition() {
    this.clearRestartTimer();
    if (this.isNativeAndroid() && this.foregroundServiceActive) {
      permissionManager.pauseWakeForegroundService();
      this.isRunning = false;
      this.notifyStatus();
      return;
    }
    this.isStarting = false;
    if (this.recognition && this.isRunning) {
      this.suppressWakeBeep(950);
      try {
        this.recognition.stop();
      } catch {}
    }
    this.isRunning = false;
    this.notifyStatus();
  }

  private scheduleRestart(delayMs: number) {
    this.clearRestartTimer();
    this.restartTimer = window.setTimeout(() => {
      if (
        this.isEnabled &&
        !this.isPausedForActiveSpeech &&
        !speechManager.isListening() &&
        !voiceManager.isSpeaking()
      ) {
        this.startInternalRecognition();
      }
    }, delayMs);
  }

  private clearRestartTimer() {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private async requestScreenWakeLock() {
    if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
      try {
        if (!this.wakeLock) {
          this.wakeLock = await (navigator as any).wakeLock.request('screen');
          this.wakeLock.addEventListener('release', () => {
            this.wakeLock = null;
          });
        }
      } catch {}
    }
  }

  private releaseScreenWakeLock() {
    if (this.wakeLock) {
      try {
        this.wakeLock.release();
      } catch {}
      this.wakeLock = null;
    }
  }

  public stop() {
    this.stopInternalRecognition();
    this.releaseScreenWakeLock();
  }

  public isWakeListening(): boolean {
    return this.isEnabled && this.isRunning;
  }

  // Compatibility helpers for App.tsx & LockScreenStandbyHUD.tsx
  public getState() {
    return {
      isListening: this.isRunning,
      isWakeLockActive: Boolean(this.wakeLock),
      lastWakeTimestamp: this.lastWakeTriggerTime,
      lastHeardText: '',
      status: this.isRunning ? 'listening' : this.isEnabled ? 'standby' : 'off',
    };
  }

  public subscribe(listener: (state: any) => void): () => void {
    return this.subscribeStatus(() => {
      listener(this.getState());
    });
  }

  public configure(config: {
    wakeWord?: string;
    userName?: string;
    voiceMatchEnabled?: boolean;
    voiceMatchProfile?: any;
  }) {
    if (config.wakeWord) {
      this.setWakeWord(config.wakeWord);
    }
  }

  public setOnWakeCallback(cb: WakeCallback) {
    this.onWakeCallback = cb;
    if (this.pendingNativeWake) {
      const pending = this.pendingNativeWake;
      this.pendingNativeWake = null;
      this.handleNativeWake(pending);
    }
  }

  public setStandbyCommandListener(cb: ((cmd: string) => void) | null) {
    this.standbyCommandListener = cb;
  }

  public async requestWakeLock() {
    await this.requestScreenWakeLock();
  }

  public async startBackgroundListening(onCommand?: (cmd: string) => void) {
    if (onCommand) {
      this.standbyCommandListener = onCommand;
    }
    await this.setEnabled(true, this.onWakeCallback || (() => {}));
  }

  public stopBackgroundListening(persistDisabled: boolean = false) {
    this.standbyCommandListener = null;
    if (persistDisabled) {
      this.setEnabled(false, this.onWakeCallback || (() => {}));
      return;
    }
    this.isEnabled = false;
    this.lastError = null;
    this.stop();
    permissionManager.stopWakeForegroundService();
    this.foregroundServiceActive = false;
    this.notifyStatus();
  }
}

export const backgroundWakeManager = new BackgroundWakeManager();
