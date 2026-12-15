import { soundEffects } from './SoundEffects';
import { permissionManager } from './PermissionManager';
import { voiceManager } from './VoiceManager';

type SpeechRecognitionType = any;

export interface SpeechRecordingCallbacks {
  onTranscriptChange: (transcript: string, isFinal: boolean) => void;
  onAudioLevel?: (level: number) => void;
  onStateChange?: (isRecording: boolean) => void;
  onComplete?: (finalTranscript: string) => void;
  onError?: (error: string) => void;
  autoCompleteOnSilence?: boolean;
  silenceDurationMs?: number;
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

class SpeechManager {
  private recognition: SpeechRecognitionType | null = null;
  private isRecording: boolean = false;
  private isStarting: boolean = false;
  private preferredLang: string = 'en-IN';
  private callbacks: SpeechRecordingCallbacks | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private animationFrameId: number | null = null;
  private silenceTimeoutId: number | null = null;
  private restartTimerId: number | null = null;
  private endGraceTimerId: number | null = null;
  private accumulatedTranscript: string = '';
  private previousSessionsTranscript: string = '';
  private completedCurrentSession: boolean = false;
  private activeStateListeners: Set<(active: boolean) => void> = new Set();

  constructor() {
    this.ensureRecognitionInstance();
  }

  public onActiveRecordingStateChange(listener: (active: boolean) => void): () => void {
    this.activeStateListeners.add(listener);
    return () => {
      this.activeStateListeners.delete(listener);
    };
  }

  private notifyActiveState(active: boolean) {
    this.activeStateListeners.forEach((fn) => {
      try {
        fn(active);
      } catch {}
    });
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

      rec.onstart = () => {
        this.isStarting = false;
        if (!this.isRecording) {
          this.isRecording = true;
          this.notifyActiveState(true);
          this.callbacks?.onStateChange?.(true);
        }
      };

      rec.onresult = (event: any) => {
        if (!this.isRecording) return;
        // Stop any active assistant speech when user audio is detected
        voiceManager.stop();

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

        if (combined) {
          this.accumulatedTranscript = combined;
          this.callbacks?.onTranscriptChange(combined, hasNewFinal);

          // Do not fabricate microphone levels when an analyser is unavailable.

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
        }
      };

      rec.onerror = (event: any) => {
        this.isStarting = false;
        const errCode = String(event?.error || '');

        // Ignore benign 'no-speech' or 'aborted' during active session
        if (errCode === 'no-speech' || errCode === 'aborted') {
          return;
        }

        console.warn('SpeechRecognition error:', errCode);

        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          this.isRecording = false;
          this.notifyActiveState(false);
          this.cleanupAudioMonitor();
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
          this.callbacks?.onStateChange?.(false);
          this.callbacks?.onError?.(
            'Speech recognition के लिए इंटरनेट कनेक्शन आवश्यक है। कृपया नेटवर्क जांचें।'
          );
        }
      };

      rec.onend = () => {
        this.isStarting = false;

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
                this.isStarting = true;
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

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    );
  }

  public isListening(): boolean {
    return this.isRecording;
  }

  public getCurrentTranscript(): string {
    return this.accumulatedTranscript.trim();
  }

  public async startRecording(callbacks: SpeechRecordingCallbacks): Promise<void> {
    // Natural interruption handling: stop speech synthesis immediately
    voiceManager.stop();
    this.callbacks = callbacks;
    this.accumulatedTranscript = '';
    this.previousSessionsTranscript = '';
    this.completedCurrentSession = false;
    this.clearSilenceTimeout();
    if (this.endGraceTimerId !== null) {
      window.clearTimeout(this.endGraceTimerId);
      this.endGraceTimerId = null;
    }
    if (this.restartTimerId) {
      clearTimeout(this.restartTimerId);
      this.restartTimerId = null;
    }

    // 1. Check SpeechRecognition availability
    if (!this.ensureRecognitionInstance()) {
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

    try {
      this.recognition.lang = this.preferredLang;
      this.isRecording = true;
      this.isStarting = true;
      soundEffects.play('listening');
      callbacks.onStateChange?.(true);
      this.recognition.start();
    } catch (e: any) {
      this.isStarting = false;
      const msg = String(e?.message || '');
      if (msg.includes('already started')) {
        this.isRecording = true;
        callbacks.onStateChange?.(true);
      } else {
        this.isRecording = false;
        this.notifyActiveState(false);
        callbacks.onStateChange?.(false);
        callbacks.onError?.('माइक्रोफ़ोन शुरू करने में समस्या आई। कृपया दोबारा प्रयास करें।');
      }
    }
  }

  public stopRecording(triggerComplete: boolean = true) {
    this.clearSilenceTimeout();
    if (this.endGraceTimerId !== null) {
      window.clearTimeout(this.endGraceTimerId);
      this.endGraceTimerId = null;
    }
    if (this.restartTimerId) {
      clearTimeout(this.restartTimerId);
      this.restartTimerId = null;
    }

    const wasRecording = this.isRecording;
    this.isRecording = false;
    this.isStarting = false;
    this.completedCurrentSession = true;

    if (this.recognition && wasRecording) {
      try {
        this.recognition.stop();
      } catch {}
    }

    this.cleanupAudioMonitor();
    this.notifyActiveState(false);
    this.callbacks?.onStateChange?.(false);

    if (triggerComplete && this.accumulatedTranscript.trim()) {
      const finalStr = this.accumulatedTranscript.trim();
      this.accumulatedTranscript = '';
      this.previousSessionsTranscript = '';
      this.callbacks?.onComplete?.(finalStr);
    }
  }

  private clearSilenceTimeout() {
    if (this.silenceTimeoutId !== null) {
      clearTimeout(this.silenceTimeoutId);
      this.silenceTimeoutId = null;
    }
  }

  private cleanupAudioMonitor() {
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
