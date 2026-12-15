import { permissionManager } from './PermissionManager';
import { voiceManager } from './VoiceManager';
import { audioFocusManager } from './AudioFocusManager';
import { soundEffects } from './SoundEffects';
import {
  getApiEndpointCandidates,
  isRelativeEndpointAuthoritativeResponse,
  nativeHttpRequestViaBridge,
} from '../utils/apiOrigin';

type SpeechRecognitionType = any;

export interface SpeechRecordingCallbacks {
  onTranscriptChange: (transcript: string, isFinal: boolean) => void;
  onAudioLevel?: (level: number) => void;
  onStateChange?: (isRecording: boolean) => void;
  onComplete?: (finalTranscript: string) => void;
  onBargeInStop?: () => void;
  onError?: (error: string) => void;
  autoCompleteOnSilence?: boolean;
  silenceDurationMs?: number;
}

const PHANTOM_ARTIFACT_PATTERN =
  /^(?:tum(?:\s+tum)*|tu|hmm+|hm+|um+|uh+|ah+|eh+|hmmm+|तुम(?:\s+तुम)*|हूं)[.!?।,\s]*$/i;

const SHORT_ONSET_NOISE_PATTERN =
  /^(?:toh?|ha+|ह|त)[.!?।,\s]*$/i;

const BARGE_IN_STOP_PATTERN =
  /^(?:hey\s+|ok\s+|hi\s+)?(?:jarvis\s+)?(?:stop|stop\s+speaking|stop\s+talking|shut\s+up|quiet|silence|be\s+quiet|chup|chup\s+ho\s+jao|chup\s+karo|chup\s+raho|ruk\s+jao|ruko|band\s+karo|bolna\s+band\s+karo|avaj\s+band\s+karo|awaaz\s+band\s+karo|चुप|चुप\s+हो\s+जाओ|चुप\s+करो|बंद\s+करो|रुक\s+जाओ|स्टॉप)[.!?\s।]*$/i;

/**
 * Returns true if the user uttered/typed an immediate voice interruption ("stop", "chup", etc.).
 */
export function isVoiceBargeInStopCommand(rawText: string): boolean {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return false;
  return BARGE_IN_STOP_PATTERN.test(cleaned);
}

/**
 * Filters microphone onset click/echo hallucinations (such as "Tum", "Tum tum", "Hmm")
 * captured by Android/Chrome SpeechRecognition right after toggling the mic.
 */
export function isPhantomOnsetArtifact(rawText: string, elapsedSinceStartMs: number): boolean {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return true;
  if (PHANTOM_ARTIFACT_PATTERN.test(cleaned)) {
    return true;
  }
  if (elapsedSinceStartMs < 850 && SHORT_ONSET_NOISE_PATTERN.test(cleaned)) {
    return true;
  }
  return false;
}

/**
 * Collapses adjacent progressive phrase/word repetitions caused by Android Chrome's
 * webkitSpeechRecognition bug.
 */
export function collapseProgressiveRepeats(rawText: string): string {
  const words = String(rawText || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length <= 1) return words.join(' ');

  const cleanWords: string[] = [];
  let i = 0;

  while (i < words.length) {
    let matchedLen = 0;
    const maxCheckLen = Math.min(cleanWords.length, words.length - i, 12);

    for (let len = maxCheckLen; len >= 1; len--) {
      let isMatch = true;
      for (let k = 0; k < len; k++) {
        const prevWord = cleanWords[cleanWords.length - len + k]
          .toLowerCase()
          .replace(/[.,!?।]/g, '');
        const nextWord = words[i + k].toLowerCase().replace(/[.,!?।]/g, '');
        if (!prevWord || prevWord !== nextWord) {
          isMatch = false;
          break;
        }
      }
      if (isMatch) {
        matchedLen = len;
        break;
      }
    }

    if (matchedLen > 0) {
      i += matchedLen;
    } else {
      cleanWords.push(words[i]);
      i += 1;
    }
  }

  return cleanWords.join(' ').trim();
}

/**
 * Merges an array of SpeechRecognition result segments without duplicating cumulative prefixes.
 */
export function mergeSpeechSegments(segments: string[]): string {
  let acc = '';

  for (const rawSeg of segments) {
    const seg = collapseProgressiveRepeats(rawSeg);
    if (!seg) continue;

    if (!acc) {
      acc = seg;
      continue;
    }

    const normAcc = acc.toLowerCase().replace(/\s+/g, ' ').trim();
    const normSeg = seg.toLowerCase().replace(/\s+/g, ' ').trim();

    if (!normSeg) continue;
    if (normSeg === normAcc) continue;

    if (normSeg.startsWith(normAcc)) {
      acc = seg;
      continue;
    }

    if (normAcc.endsWith(normSeg)) {
      continue;
    }

    const accWords = acc.trim().split(/\s+/);
    const segWords = seg.trim().split(/\s+/);
    const maxOverlap = Math.min(accWords.length, segWords.length);
    let overlapCount = 0;

    for (let k = maxOverlap; k >= 1; k--) {
      const accTail = accWords
        .slice(accWords.length - k)
        .map((w) => w.toLowerCase().replace(/[.,!?।]/g, ''))
        .join(' ');
      const segHead = segWords
        .slice(0, k)
        .map((w) => w.toLowerCase().replace(/[.,!?।]/g, ''))
        .join(' ');
      if (accTail && accTail === segHead) {
        overlapCount = k;
        break;
      }
    }

    if (overlapCount > 0) {
      const remaining = segWords.slice(overlapCount).join(' ');
      acc = remaining ? `${acc} ${remaining}` : acc;
    } else {
      acc = `${acc} ${seg}`;
    }
  }

  return collapseProgressiveRepeats(acc);
}

type SttEngineMode = 'none' | 'native_android' | 'browser_sr' | 'media_recorder';

class SpeechManager {
  private recognition: SpeechRecognitionType | null = null;
  private isRecording: boolean = false;
  private isStarting: boolean = false;
  private preferredLang: string = 'en-IN';
  private callbacks: SpeechRecordingCallbacks | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private mediaChunks: Blob[] = [];
  private mediaDiscardOnStop: boolean = false;
  private mediaVadTimerId: number | null = null;
  private mediaMaxDurationTimerId: number | null = null;
  private activeMode: SttEngineMode = 'none';
  private animationFrameId: number | null = null;
  private silenceTimeoutId: number | null = null;
  private restartTimerId: number | null = null;
  private endGraceTimerId: number | null = null;
  private accumulatedTranscript: string = '';
  private previousSessionsTranscript: string = '';
  private completedCurrentSession: boolean = false;
  private activeStateListeners: Set<(active: boolean) => void> = new Set();
  private recordingStartedAt: number = 0;
  private lastVoiceStopAt: number = 0;
  private startAttemptId: number = 0;
  private levelMeterTimerId: number | null = null;
  private lastTranscriptBumpAt: number = 0;
  private nativeBusyRetried: boolean = false;
  private nativeAudioRetried: boolean = false;

  constructor() {
    this.ensureRecognitionInstance();
    if (typeof window !== 'undefined') {
      let wasSpeaking = voiceManager.isSpeaking();
      voiceManager.onSpeakingChange((speaking) => {
        if (wasSpeaking && !speaking) {
          this.lastVoiceStopAt = Date.now();
        }
        wasSpeaking = speaking;
      });
      window.addEventListener('jarvis-audio-focus-lost', () => {
        if (this.isRecording || this.isStarting) {
          this.stopRecording(false);
        }
      });
      window.addEventListener('jarvis-native-stt', (ev: Event) => {
        this.handleNativeSttEvent((ev as CustomEvent)?.detail || {});
      });
    }
  }

  public onActiveRecordingStateChange(listener: (active: boolean) => void): () => void {
    this.activeStateListeners.add(listener);
    return () => {
      this.activeStateListeners.delete(listener);
    };
  }

  private notifyActiveState(active: boolean) {
    soundEffects.setMicActive(active);
    this.activeStateListeners.forEach((fn) => {
      try {
        fn(active);
      } catch {}
    });
  }

  private suppressNativeMicOpenBeep(
    durationMs: number = 1100,
    options?: { allowDuringCompletedSession?: boolean; skipMusicStream?: boolean }
  ) {
    soundEffects.suppressTemporarily(durationMs);
    if (typeof window === 'undefined') return;
    try {
      const bridge = (window as any).JarvisAndroid;
      if (!bridge) return;
      if (voiceManager.isSpeaking()) {
        if (typeof bridge.unmuteMusicForTts === 'function') {
          bridge.unmuteMusicForTts();
        }
        return;
      }
      if (!options?.allowDuringCompletedSession && this.completedCurrentSession && !this.isRecording && !this.isStarting) {
        return;
      }
      if (options?.skipMusicStream && typeof bridge.suppressMicEndBeep === 'function') {
        bridge.suppressMicEndBeep(durationMs);
        return;
      }
      if (!options?.skipMusicStream && typeof bridge.suppressMicOpenBeep === 'function') {
        bridge.suppressMicOpenBeep(durationMs);
      }
    } catch {}
  }

  private ensureRecognitionInstance(): boolean {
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
      rec.lang = this.preferredLang;

      rec.onaudiostart = () => {
        if (this.isRecording || this.isStarting) {
          this.suppressNativeMicOpenBeep(750);
        }
      };

      rec.onspeechend = () => {
        if (!this.completedCurrentSession && !voiceManager.isSpeaking()) {
          this.suppressNativeMicOpenBeep(600, { skipMusicStream: true });
        }
      };

      rec.onsoundend = () => {
        if (!this.completedCurrentSession && !voiceManager.isSpeaking()) {
          this.suppressNativeMicOpenBeep(600, { skipMusicStream: true });
        }
      };

      rec.onaudioend = () => {
        if (!this.completedCurrentSession && !voiceManager.isSpeaking()) {
          this.suppressNativeMicOpenBeep(600, { skipMusicStream: true });
        } else if (voiceManager.isSpeaking()) {
          try {
            (window as any).JarvisAndroid?.unmuteMusicForTts?.();
          } catch {}
        }
      };

      rec.onstart = () => {
        this.suppressNativeMicOpenBeep(750);
        this.isStarting = false;
        this.recordingStartedAt = Date.now();
        this.startAudioLevelPulse();
        if (!this.isRecording) {
          this.isRecording = true;
          this.notifyActiveState(true);
          this.callbacks?.onStateChange?.(true);
        }
      };

      rec.onresult = (event: any) => {
        if (!this.isRecording || this.activeMode !== 'browser_sr') return;

        const sessionSegments: string[] = [];
        let hasNewFinal = false;

        for (let i = 0; i < event.results.length; i++) {
          const transcriptPiece = String(event.results[i][0]?.transcript || '').trim();
          if (!transcriptPiece) continue;
          sessionSegments.push(transcriptPiece);
          if (event.results[i].isFinal) {
            hasNewFinal = true;
          }
        }

        const allSegments = this.previousSessionsTranscript
          ? [this.previousSessionsTranscript, ...sessionSegments]
          : sessionSegments;

        const combined = mergeSpeechSegments(allSegments);
        if (!combined) return;

        // Ignore onset click/mic-pop hallucinations such as "Tum", "Tum tum", "Hmm"
        const elapsedMs = Date.now() - this.recordingStartedAt;
        if (isPhantomOnsetArtifact(combined, elapsedMs)) {
          return;
        }

        // Interrupt assistant speech only on explicit barge-in stop commands or confirmed final user speech
        if (isVoiceBargeInStopCommand(combined)) {
          voiceManager.stop();
          const cb = this.callbacks;
          this.stopRecording(false);
          cb?.onBargeInStop?.();
          return;
        }

        if (hasNewFinal && voiceManager.isSpeaking()) {
          voiceManager.stop();
        }

        this.accumulatedTranscript = combined;
        this.lastTranscriptBumpAt = Date.now();
        this.callbacks?.onTranscriptChange(combined, hasNewFinal);

        // Auto-complete after user finishes speaking and pauses
        const shouldAutoComplete = this.callbacks?.autoCompleteOnSilence !== false;
        if (shouldAutoComplete) {
          const silenceMs = this.callbacks?.silenceDurationMs ?? 1150;
          this.clearSilenceTimeout();
          this.silenceTimeoutId = window.setTimeout(() => {
            if (this.isRecording && this.accumulatedTranscript.trim()) {
              this.stopRecording(true);
            }
          }, silenceMs);
        }
      };

      rec.onerror = (event: any) => {
        if (this.activeMode !== 'browser_sr') return;
        this.isStarting = false;
        const errCode = String(event?.error || '');
        if (!this.completedCurrentSession && !voiceManager.isSpeaking()) {
          this.suppressNativeMicOpenBeep(600, { skipMusicStream: true });
        }

        // Ignore benign 'no-speech' or 'aborted' during active session
        if (errCode === 'no-speech' || errCode === 'aborted') {
          return;
        }

        console.warn('SpeechRecognition error:', errCode);

        if (errCode === 'service-not-allowed') {
          if (this.canUseMediaRecorder()) {
            this.isRecording = false;
            this.activeMode = 'none';
            void this.startMediaRecorderFallback(this.startAttemptId);
            return;
          }
          this.isRecording = false;
          this.notifyActiveState(false);
          this.cleanupAudioMonitor();
          audioFocusManager.releaseFocus('listening', true);
          this.callbacks?.onStateChange?.(false);
          this.callbacks?.onError?.(
            'Microphone speech service unavailable. कृपया टाइप करके कमांड दें।'
          );
          return;
        }

        if (errCode === 'not-allowed') {
          this.isRecording = false;
          this.notifyActiveState(false);
          this.cleanupAudioMonitor();
          audioFocusManager.releaseFocus('listening', true);
          this.callbacks?.onStateChange?.(false);
          this.callbacks?.onError?.(
            'Microphone permission denied. कृपया ऐप/ब्राउज़र सेटिंग्स में Microphone अनुमति दें।'
          );
          return;
        }

        if (errCode === 'audio-capture') {
          this.isRecording = false;
          this.notifyActiveState(false);
          this.cleanupAudioMonitor();
          audioFocusManager.releaseFocus('listening', true);
          this.callbacks?.onStateChange?.(false);
          this.callbacks?.onError?.(
            'माइक्रोफ़ोन उपलब्ध नहीं है या किसी अन्य ऐप द्वारा उपयोग में है।'
          );
          return;
        }

        if (errCode === 'network') {
          this.isRecording = false;
          this.notifyActiveState(false);
          this.cleanupAudioMonitor();
          audioFocusManager.releaseFocus('listening', true);
          this.callbacks?.onStateChange?.(false);
          this.callbacks?.onError?.(
            'Speech recognition के लिए इंटरनेट कनेक्शन आवश्यक है। कृपया नेटवर्क जांचें।'
          );
        }
      };

      rec.onend = () => {
        if (this.activeMode !== 'browser_sr') return;
        this.isStarting = false;
        if (!this.completedCurrentSession && !voiceManager.isSpeaking()) {
          this.suppressNativeMicOpenBeep(600, { skipMusicStream: true });
        } else if (voiceManager.isSpeaking()) {
          try {
            (window as any).JarvisAndroid?.unmuteMusicForTts?.();
          } catch {}
        }

        // If user already spoke and we haven't completed yet, complete after a short grace period
        // or keep listening seamlessly without flickering UI state
        if (this.isRecording && !this.completedCurrentSession) {
          if (this.accumulatedTranscript.trim() && this.callbacks?.autoCompleteOnSilence !== false) {
            // Give Android WebView a short grace period to deliver its final result event.
            if (this.endGraceTimerId !== null) window.clearTimeout(this.endGraceTimerId);
            this.endGraceTimerId = window.setTimeout(() => {
              this.endGraceTimerId = null;
              if (this.isRecording && this.accumulatedTranscript.trim()) {
                this.stopRecording(true);
              }
            }, 320);
            return;
          }

          if (this.accumulatedTranscript.trim()) {
            this.previousSessionsTranscript = this.accumulatedTranscript.trim();
          }

          // Seamlessly restart recognition without toggling UI state OFF/ON
          if (this.restartTimerId) clearTimeout(this.restartTimerId);
          this.restartTimerId = window.setTimeout(() => {
            if (this.isRecording && !this.isStarting && this.recognition) {
              try {
                this.suppressNativeMicOpenBeep(1200);
                this.isStarting = true;
                this.recordingStartedAt = Date.now();
                this.recognition.start();
              } catch {
                this.isStarting = false;
              }
            }
          }, 280);
          return;
        }

        this.isRecording = false;
        this.notifyActiveState(false);
        this.cleanupAudioMonitor();
        audioFocusManager.releaseFocus('listening', false);
        this.callbacks?.onStateChange?.(false);
      };

      this.recognition = rec;
      return true;
    } catch (e) {
      console.error('Failed to create SpeechRecognition:', e);
      return false;
    }
  }

  public setLanguage(lang: 'auto' | 'hi-IN' | 'en-IN' | 'en-US') {
    this.preferredLang = lang === 'auto' ? 'en-IN' : lang;
    if (this.recognition) {
      this.recognition.lang = this.preferredLang;
    }
  }

  private hasNativeSttBridge(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean((window as any).JarvisAndroid?.hasNativeSpeechRecognition?.());
    } catch {
      return false;
    }
  }

  private canUseMediaRecorder(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      Boolean(navigator?.mediaDevices?.getUserMedia)
    );
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(
      this.hasNativeSttBridge() ||
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition ||
        this.canUseMediaRecorder()
    );
  }

  public isListening(): boolean {
    return this.isRecording || this.isStarting;
  }

  public getCurrentTranscript(): string {
    return this.accumulatedTranscript.trim();
  }

  private handleNativeSttEvent(detail: any) {
    if (this.activeMode !== 'native_android' || (!this.isRecording && !this.isStarting)) {
      return;
    }
    const type = String(detail?.type || '');
    if (type === 'ready' || type === 'start') {
      this.isStarting = false;
      this.isRecording = true;
      this.recordingStartedAt = Date.now();
      this.callbacks?.onStateChange?.(true);
      return;
    }
    if (type === 'rms') {
      const lvl = Number(detail?.rms || 0);
      if (Number.isFinite(lvl)) {
        this.callbacks?.onAudioLevel?.(Math.max(0, Math.min(1, lvl)));
      }
      return;
    }
    if (type === 'partial' || type === 'final') {
      const rawText = collapseProgressiveRepeats(String(detail?.text || '').trim());
      const elapsedMs = Date.now() - this.recordingStartedAt;
      if (rawText && !isPhantomOnsetArtifact(rawText, elapsedMs)) {
        if (isVoiceBargeInStopCommand(rawText)) {
          voiceManager.stop();
          const cb = this.callbacks;
          this.stopRecording(false);
          cb?.onBargeInStop?.();
          return;
        }
        if (type === 'final' && voiceManager.isSpeaking()) {
          voiceManager.stop();
        }
        this.accumulatedTranscript = rawText;
        this.lastTranscriptBumpAt = Date.now();
        this.callbacks?.onTranscriptChange?.(rawText, type === 'final');
      }
      if (type === 'final') {
        const finalStr = this.accumulatedTranscript.trim();
        this.finishSessionCleanup(true, finalStr);
      }
      return;
    }
    if (type === 'error') {
      const errCode = String(detail?.error || '');
      if (errCode === 'no-speech') {
        const finalStr = this.accumulatedTranscript.trim();
        this.finishSessionCleanup(Boolean(finalStr), finalStr);
        return;
      }
      if ((errCode === 'busy' && !this.nativeBusyRetried) || (errCode === 'audio-capture' && !this.nativeAudioRetried)) {
        if (errCode === 'busy') {
          this.nativeBusyRetried = true;
        } else {
          this.nativeAudioRetried = true;
        }
        const retryDelayMs = errCode === 'audio-capture' ? 380 : 260;
        const retryAttemptId = this.startAttemptId;
        this.isRecording = false;
        this.isStarting = false;
        this.activeMode = 'none';
        window.setTimeout(() => {
          if (retryAttemptId !== this.startAttemptId || this.isRecording || this.isStarting) return;
          try {
            this.activeMode = 'native_android';
            this.isRecording = true;
            this.isStarting = true;
            this.recordingStartedAt = Date.now();
            this.suppressNativeMicOpenBeep(1100);
            const ok = Boolean(
              (window as any).JarvisAndroid?.startNativeSpeechRecognition?.(this.preferredLang)
            );
            if (!ok) {
              this.isRecording = false;
              this.isStarting = false;
              this.activeMode = 'none';
              if (this.canUseMediaRecorder()) {
                void this.startMediaRecorderFallback(retryAttemptId);
              }
            }
          } catch {
            this.isRecording = false;
            this.isStarting = false;
            this.activeMode = 'none';
          }
        }, retryDelayMs);
        return;
      }
      if ((errCode === 'service-not-allowed' || errCode === 'busy') && this.canUseMediaRecorder()) {
        this.isRecording = false;
        this.isStarting = false;
        this.activeMode = 'none';
        void this.startMediaRecorderFallback(this.startAttemptId);
        return;
      }
      if ((errCode === 'service-not-allowed' || errCode === 'busy') && this.ensureRecognitionInstance()) {
        this.isRecording = false;
        this.isStarting = false;
        this.activeMode = 'browser_sr';
        try {
          this.recognition.lang = this.preferredLang;
          this.isRecording = true;
          this.isStarting = true;
          this.recognition.start();
          return;
        } catch {}
      }

      this.isRecording = false;
      this.isStarting = false;
      this.activeMode = 'none';
      this.notifyActiveState(false);
      this.cleanupAudioMonitor();
      audioFocusManager.releaseFocus('listening', true);
      this.callbacks?.onStateChange?.(false);
      const errText =
        errCode === 'not-allowed'
          ? 'Microphone permission denied. कृपया ऐप सेटिंग्स में Microphone अनुमति दें।'
          : errCode === 'network'
          ? 'Speech recognition के लिए इंटरनेट कनेक्शन आवश्यक है। कृपया नेटवर्क जांचें।'
          : errCode === 'audio-capture'
          ? 'माइक्रोफ़ोन उपलब्ध नहीं है या किसी अन्य ऐप द्वारा उपयोग में है।'
          : 'माइक्रोफ़ोन से आवाज़ पहचानने में समस्या आई। कृपया दोबारा प्रयास करें।';
      this.callbacks?.onError?.(errText);
    }
  }

  private finishSessionCleanup(triggerComplete: boolean, finalText: string) {
    this.isRecording = false;
    this.isStarting = false;
    this.completedCurrentSession = true;
    this.activeMode = 'none';
    this.cleanupAudioMonitor();
    this.notifyActiveState(false);
    audioFocusManager.releaseFocus('listening', !triggerComplete);
    this.callbacks?.onStateChange?.(false);

    const cleaned = finalText.trim();
    this.accumulatedTranscript = '';
    this.previousSessionsTranscript = '';

    if (triggerComplete) {
      if (cleaned && !isPhantomOnsetArtifact(cleaned, 0)) {
        this.callbacks?.onComplete?.(cleaned);
      } else {
        this.callbacks?.onComplete?.('');
      }
    }
  }

  private async blobToBase64(blob: Blob): Promise<string> {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  private async transcribeRecordedBlob(blob: Blob): Promise<string> {
    if (!blob || blob.size < 400) return '';
    const base64 = await this.blobToBase64(blob);
    const mimeType = blob.type || 'audio/webm';
    const payload = JSON.stringify({
      audioBase64: base64,
      mimeType,
      languageHint: this.preferredLang,
    });
    const endpoints = getApiEndpointCandidates('/api/jarvis/transcribe');
    for (const url of endpoints) {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 13000);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: controller.signal,
        });
        clearTimeout(timer);
        const ct = (res.headers?.get?.('content-type') || '').toLowerCase();
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.text === 'string' && data.text.trim()) {
            return data.text.trim();
          }
          return '';
        }
        if (isRelativeEndpointAuthoritativeResponse(url, res.status, ct, Boolean(res.redirected))) {
          break;
        }
      } catch {
        if (/^https?:\/\//i.test(url)) {
          const nativeRes = await nativeHttpRequestViaBridge(url, {
            method: 'POST',
            body: payload,
            timeoutMs: 13000,
          }).catch(() => null);
          if (nativeRes?.ok && nativeRes.contentType.toLowerCase().includes('json')) {
            try {
              const data = JSON.parse(nativeRes.body || 'null');
              if (typeof data?.text === 'string' && data.text.trim()) {
                return data.text.trim();
              }
              return '';
            } catch {}
          }
        }
      }
    }
    throw new Error('Speech transcription server unavailable');
  }

  private async startMediaRecorderFallback(attemptId: number): Promise<void> {
    if (!this.canUseMediaRecorder()) {
      this.callbacks?.onError?.(
        'Speech recognition इस डिवाइस/ब्राउज़र में उपलब्ध नहीं है। कृपया टाइप करके कमांड दें।'
      );
      this.callbacks?.onStateChange?.(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (attemptId !== this.startAttemptId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.mediaStream = stream;
      this.mediaChunks = [];
      this.mediaDiscardOnStop = false;
      this.activeMode = 'media_recorder';
      this.isRecording = true;
      this.isStarting = false;
      this.recordingStartedAt = Date.now();
      this.notifyActiveState(true);
      this.callbacks?.onStateChange?.(true);

      const preferredMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenMime = preferredMimes.find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      this.mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.mediaChunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = this.mediaDiscardOnStop;
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.mediaChunks, { type: mime });
        this.mediaChunks = [];
        this.mediaRecorder = null;
        this.cleanupAudioMonitor();
        this.notifyActiveState(false);

        if (shouldDiscard) {
          this.isRecording = false;
          this.activeMode = 'none';
          audioFocusManager.releaseFocus('listening', true);
          this.callbacks?.onStateChange?.(false);
          return;
        }

        try {
          this.callbacks?.onTranscriptChange?.('Transcribing...', false);
          const transcript = await this.transcribeRecordedBlob(blob);
          this.finishSessionCleanup(true, transcript);
        } catch {
          this.isRecording = false;
          this.activeMode = 'none';
          audioFocusManager.releaseFocus('listening', true);
          this.callbacks?.onStateChange?.(false);
          this.callbacks?.onError?.(
            'Voice transcribe karne mein dikkat aayi. Internet aur AI Server check karein.'
          );
        }
      };

      // RMS energy + auto-silence VAD monitor
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          this.audioContext = ctx;
          this.analyser = analyser;

          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          let sawSpeech = false;
          let lastLoudAt = Date.now();
          const silenceThresholdMs = this.callbacks?.silenceDurationMs ?? 1350;

          this.mediaVadTimerId = window.setInterval(() => {
            if (!this.isRecording || this.activeMode !== 'media_recorder' || !this.analyser) {
              return;
            }
            this.analyser.getByteTimeDomainData(dataArr);
            let sumSq = 0;
            for (let i = 0; i < dataArr.length; i++) {
              const v = (dataArr[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / dataArr.length);
            const normLevel = Math.min(1, rms * 3.5);
            this.callbacks?.onAudioLevel?.(normLevel);

            if (rms > 0.035) {
              sawSpeech = true;
              lastLoudAt = Date.now();
            } else if (
              this.callbacks?.autoCompleteOnSilence !== false &&
              ((sawSpeech && Date.now() - lastLoudAt >= silenceThresholdMs) ||
                (!sawSpeech && Date.now() - this.recordingStartedAt >= 4800))
            ) {
              this.stopRecording(true);
            }
          }, 90);
        }
      } catch {}

      this.mediaMaxDurationTimerId = window.setTimeout(() => {
        if (this.isRecording && this.activeMode === 'media_recorder') {
          this.stopRecording(true);
        }
      }, 18000);

      recorder.start(250);
    } catch {
      this.isRecording = false;
      this.isStarting = false;
      this.activeMode = 'none';
      this.cleanupAudioMonitor();
      this.notifyActiveState(false);
      audioFocusManager.releaseFocus('listening', true);
      this.callbacks?.onStateChange?.(false);
      this.callbacks?.onError?.('माइक्रोफ़ोन permission denied ya unavailable hai.');
    }
  }

  public async startRecording(callbacks: SpeechRecordingCallbacks): Promise<void> {
    const attemptId = ++this.startAttemptId;
    soundEffects.setMicActive(true);
    const wasVoicePlaying = voiceManager.isSpeaking();
    // Stop speaker output before opening the microphone to prevent speaker echo pickup
    voiceManager.stop();
    if (wasVoicePlaying) {
      this.lastVoiceStopAt = Date.now();
    }

    this.callbacks = callbacks;
    this.accumulatedTranscript = '';
    this.previousSessionsTranscript = '';
    this.completedCurrentSession = false;
    this.nativeBusyRetried = false;
    this.nativeAudioRetried = false;
    this.clearSilenceTimeout();
    if (this.endGraceTimerId !== null) {
      window.clearTimeout(this.endGraceTimerId);
      this.endGraceTimerId = null;
    }
    if (this.restartTimerId) {
      clearTimeout(this.restartTimerId);
      this.restartTimerId = null;
    }

    // 1. Check availability across 3 tiers (Native Android STT, Browser SpeechRecognition, or MediaRecorder)
    const useNative = this.hasNativeSttBridge();
    const useBrowserSr = !useNative && this.ensureRecognitionInstance();
    const useMediaRecorder = !useNative && !useBrowserSr && this.canUseMediaRecorder();

    if (!useNative && !useBrowserSr && !useMediaRecorder) {
      soundEffects.setMicActive(false);
      callbacks.onError?.(
        'Speech recognition इस डिवाइस/ब्राउज़र में उपलब्ध नहीं है। कृपया टाइप करके कमांड दें।'
      );
      callbacks.onStateChange?.(false);
      return;
    }

    // 2. Request runtime Microphone permission on-demand
    try {
      await permissionManager.ensureMicrophonePermission();
    } catch {}
    if (attemptId !== this.startAttemptId) {
      soundEffects.setMicActive(false);
      return;
    }

    // 3. Acquire transient audio focus to pause third-party media before opening the microphone
    const wasAlreadyFocused = audioFocusManager.getState().hasFocus;
    audioFocusManager.acquireFocus('listening');

    const hasNativeBridge =
      typeof window !== 'undefined' &&
      typeof (window as any).JarvisAndroid?.requestTransientAudioFocus === 'function';
    const msSinceVoiceStopped = Date.now() - this.lastVoiceStopAt;
    const acousticWaitMs =
      this.lastVoiceStopAt > 0 && msSinceVoiceStopped < 190 ? 190 - msSinceVoiceStopped : 0;
    const focusSettleWaitMs = !wasAlreadyFocused && hasNativeBridge ? 90 : 0;
    const totalSettleMs = Math.max(acousticWaitMs, focusSettleWaitMs);

    if (totalSettleMs > 0) {
      await new Promise((r) => setTimeout(r, totalSettleMs));
      if (attemptId !== this.startAttemptId) {
        audioFocusManager.releaseFocus('listening', true);
        if (!this.isRecording && !this.isStarting) {
          soundEffects.setMicActive(false);
        }
        return;
      }
    }

    // Notify wake word manager to pause immediately so there is zero mic conflict
    this.notifyActiveState(true);

    // If already recording, just update callbacks without restarting the hardware mic
    if (this.isRecording) {
      callbacks.onStateChange?.(true);
      return;
    }

    if (this.isStarting) {
      return;
    }

    // Tier 1: Native Android SpeechRecognizer inside APK
    if (useNative) {
      try {
        this.activeMode = 'native_android';
        this.isRecording = true;
        this.isStarting = true;
        this.recordingStartedAt = Date.now();
        this.suppressNativeMicOpenBeep(1250);
        callbacks.onStateChange?.(true);
        const started = Boolean(
          (window as any).JarvisAndroid.startNativeSpeechRecognition(this.preferredLang)
        );
        if (started) {
          return;
        }
      } catch {}
      // Clean fall-through to Tier 2/3 if native start threw
      this.isRecording = false;
      this.isStarting = false;
      this.activeMode = 'none';
    }

    // Tier 2: Browser SpeechRecognition / webkitSpeechRecognition
    if (this.ensureRecognitionInstance()) {
      try {
        this.activeMode = 'browser_sr';
        this.recognition.lang = this.preferredLang;
        this.isRecording = true;
        this.isStarting = true;
        this.recordingStartedAt = Date.now();
        // Keep mic activation 100% silent (zero Web Audio chime and suppress Android SpeechRecognizer beep)
        this.suppressNativeMicOpenBeep(1250);
        callbacks.onStateChange?.(true);
        this.recognition.start();
        return;
      } catch (e: any) {
        this.isStarting = false;
        const msg = String(e?.message || '');
        if (msg.includes('already started')) {
          this.isRecording = true;
          this.recordingStartedAt = Date.now();
          callbacks.onStateChange?.(true);
          return;
        }
      }
    }

    // Tier 3: MediaRecorder -> /api/jarvis/transcribe fallback
    await this.startMediaRecorderFallback(attemptId);
  }

  public stopRecording(triggerComplete: boolean = true) {
    this.startAttemptId += 1;
    this.clearSilenceTimeout();
    if (this.endGraceTimerId !== null) {
      window.clearTimeout(this.endGraceTimerId);
      this.endGraceTimerId = null;
    }
    if (this.restartTimerId) {
      clearTimeout(this.restartTimerId);
      this.restartTimerId = null;
    }

    const wasRecording = this.isRecording || this.isStarting;
    const prevMode = this.activeMode;

    if (prevMode === 'media_recorder' && this.mediaRecorder) {
      this.mediaDiscardOnStop = !triggerComplete;
      this.isRecording = false;
      this.isStarting = false;
      this.completedCurrentSession = true;
      try {
        if (this.mediaRecorder.state !== 'inactive') {
          this.mediaRecorder.stop();
        } else {
          this.activeMode = 'none';
          this.cleanupAudioMonitor();
          this.notifyActiveState(false);
          audioFocusManager.releaseFocus('listening', !triggerComplete);
          this.callbacks?.onStateChange?.(false);
        }
      } catch {
        this.activeMode = 'none';
        this.cleanupAudioMonitor();
        this.notifyActiveState(false);
        audioFocusManager.releaseFocus('listening', true);
        this.callbacks?.onStateChange?.(false);
      }
      return;
    }

    this.isRecording = false;
    this.isStarting = false;
    this.completedCurrentSession = true;
    this.activeMode = 'none';

    if (prevMode === 'native_android' && wasRecording) {
      this.suppressNativeMicOpenBeep(700, { allowDuringCompletedSession: true, skipMusicStream: true });
      try {
        (window as any).JarvisAndroid?.stopNativeSpeechRecognition?.(Boolean(triggerComplete));
      } catch {}
    } else if (this.recognition && wasRecording) {
      // Suppress Android SpeechRecognizer end-of-speech / mic-close beep briefly without muting STREAM_MUSIC for TTS
      this.suppressNativeMicOpenBeep(700, { allowDuringCompletedSession: true, skipMusicStream: true });
      try {
        if (triggerComplete) {
          this.recognition.stop();
        } else {
          this.recognition.abort();
        }
      } catch {
        try {
          this.recognition.stop();
        } catch {}
      }
    }

    this.cleanupAudioMonitor();
    this.notifyActiveState(false);
    audioFocusManager.releaseFocus('listening', !triggerComplete);
    this.callbacks?.onStateChange?.(false);

    const finalStr = this.accumulatedTranscript.trim();
    this.accumulatedTranscript = '';
    this.previousSessionsTranscript = '';

    if (triggerComplete && finalStr && !isPhantomOnsetArtifact(finalStr, 0)) {
      this.callbacks?.onComplete?.(finalStr);
    }
  }

  private clearSilenceTimeout() {
    if (this.silenceTimeoutId !== null) {
      clearTimeout(this.silenceTimeoutId);
      this.silenceTimeoutId = null;
    }
  }

  private startAudioLevelPulse() {
    this.stopAudioLevelPulse();
    if (typeof window === 'undefined') return;
    let phase = 0;
    this.levelMeterTimerId = window.setInterval(() => {
      if (!this.isRecording) {
        this.stopAudioLevelPulse();
        return;
      }
      phase += 0.45;
      const recentlySpoke = Date.now() - this.lastTranscriptBumpAt < 900;
      const base = recentlySpoke ? 0.55 : 0.16;
      const jitter = Math.abs(Math.sin(phase)) * (recentlySpoke ? 0.42 : 0.18);
      this.callbacks?.onAudioLevel?.(Math.min(1, base + jitter));
    }, 110);
  }

  private stopAudioLevelPulse() {
    if (this.levelMeterTimerId !== null) {
      clearInterval(this.levelMeterTimerId);
      this.levelMeterTimerId = null;
    }
    this.callbacks?.onAudioLevel?.(0);
  }

  private cleanupAudioMonitor() {
    this.stopAudioLevelPulse();
    if (this.mediaVadTimerId !== null) {
      clearInterval(this.mediaVadTimerId);
      this.mediaVadTimerId = null;
    }
    if (this.mediaMaxDurationTimerId !== null) {
      clearTimeout(this.mediaMaxDurationTimerId);
      this.mediaMaxDurationTimerId = null;
    }
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    this.analyser = null;
  }
}

export const speechManager = new SpeechManager();
