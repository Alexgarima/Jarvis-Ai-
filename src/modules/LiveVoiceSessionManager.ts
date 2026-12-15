import { OrbState, StructuredAction } from '../types/jarvis';
import { voiceManager } from './VoiceManager';
import { getSavedCustomApiOrigin } from '../utils/apiOrigin';

export type LiveModeControlAction =
  | 'start'
  | 'stop'
  | 'pause'
  | 'resume'
  | 'return_to_jarvis'
  | 'cancel'
  | 'floating_orb_on'
  | 'floating_orb_off';

export interface LiveSessionContext {
  lastApp: string;
  lastChannel: string;
  lastVideoQuery: string;
  lastSinger: string;
  playedVideoIds: string[];
  recentSongQueries: string[];
  lastContact: string;
  lastReadScreenSummary: string;
  updatedAt: number;
}

export interface PendingLiveConfirmation {
  id: string;
  kind: 'whatsapp_send' | 'action_confirm';
  contact?: string;
  messageText?: string;
  description: string;
  spokenPrompt: string;
  action: StructuredAction;
  createdAt: number;
}

export interface LiveVoiceSessionSnapshot {
  active: boolean;
  paused: boolean;
  phase: OrbState;
  currentCommand: string;
  liveTranscript: string;
  statusText: string;
  context: LiveSessionContext;
  pendingConfirmation: PendingLiveConfirmation | null;
}

const DEFAULT_CONTEXT: LiveSessionContext = {
  lastApp: '',
  lastChannel: '',
  lastVideoQuery: '',
  lastSinger: '',
  playedVideoIds: [],
  recentSongQueries: [],
  lastContact: '',
  lastReadScreenSummary: '',
  updatedAt: 0,
};

class LiveVoiceSessionManager {
  private active = false;
  private paused = false;
  private phase: OrbState = 'idle';
  private currentCommand = '';
  private liveTranscript = '';
  private statusText = 'Ready in Hindi, Hinglish & English. Speak naturally.';
  private context: LiveSessionContext = { ...DEFAULT_CONTEXT };
  private pendingConfirmation: PendingLiveConfirmation | null = null;

  private lastUtteranceNormalized = '';
  private lastUtteranceAt = 0;
  private listeners: ((snapshot: LiveVoiceSessionSnapshot) => void)[] = [];

  constructor() {
    if (typeof window !== 'undefined') {
      voiceManager.onSpeakingChange((speaking) => {
        if (speaking) {
          this.setPhase('speaking', this.statusText, true);
        } else if (this.phase === 'speaking') {
          this.setPhase(this.paused ? 'paused' : 'idle', this.statusText, false);
        }
      });

      const savedOrigin = getSavedCustomApiOrigin();
      const w = window as any;
      if (savedOrigin && typeof w.JarvisAndroid?.setLiveApiOrigin === 'function') {
        try {
          w.JarvisAndroid.setLiveApiOrigin(savedOrigin);
        } catch {}
      }
    }
  }

  public getSnapshot(): LiveVoiceSessionSnapshot {
    return {
      active: this.active,
      paused: this.paused,
      phase: this.phase,
      currentCommand: this.currentCommand,
      liveTranscript: this.liveTranscript,
      statusText: this.statusText,
      context: { ...this.context },
      pendingConfirmation: this.pendingConfirmation ? { ...this.pendingConfirmation } : null,
    };
  }

  public subscribe(listener: (snapshot: LiveVoiceSessionSnapshot) => void): () => void {
    this.listeners.push(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== listener);
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {}
    });
  }

  public startLiveMode(wakeWord: string = 'Jarvis'): boolean {
    this.active = true;
    this.paused = false;
    this.phase = 'listening';
    this.statusText = 'Live Mode active · Listening continuously...';

    if (typeof window !== 'undefined') {
      const w = window as any;
      if (typeof w.JarvisAndroid?.startContinuousLiveMode === 'function') {
        try {
          w.JarvisAndroid.startContinuousLiveMode(wakeWord);
        } catch {}
      }
      this.syncNativeState();
      this.syncNativeContext();
    }
    this.emit();
    return true;
  }

  public stopLiveMode(statusOverride?: string) {
    this.active = false;
    this.paused = false;
    this.phase = 'idle';
    this.currentCommand = '';
    this.pendingConfirmation = null;
    if (statusOverride) {
      this.statusText = statusOverride;
    }

    if (typeof window !== 'undefined') {
      const w = window as any;
      if (typeof w.JarvisAndroid?.stopContinuousLiveMode === 'function') {
        try {
          w.JarvisAndroid.stopContinuousLiveMode();
        } catch {}
      }
    }
    this.emit();
  }

  public pauseLiveMode(statusOverride?: string) {
    this.paused = true;
    this.phase = 'paused';
    this.statusText = statusOverride || 'Live Mode paused · Tap Resume or say "Jarvis resume"';

    if (typeof window !== 'undefined') {
      const w = window as any;
      if (typeof w.JarvisAndroid?.pauseContinuousLiveMode === 'function') {
        try {
          w.JarvisAndroid.pauseContinuousLiveMode();
        } catch {}
      }
      this.syncNativeState();
    }
    this.emit();
  }

  public resumeLiveMode() {
    if (!this.active) {
      this.startLiveMode();
      return;
    }
    this.paused = false;
    this.phase = voiceManager.isSpeaking() ? 'speaking' : 'listening';
    this.statusText = 'Live Mode resumed · Listening...';

    if (typeof window !== 'undefined') {
      const w = window as any;
      if (typeof w.JarvisAndroid?.resumeContinuousLiveMode === 'function') {
        try {
          w.JarvisAndroid.resumeContinuousLiveMode();
        } catch {}
      }
      this.syncNativeState();
    }
    this.emit();
  }

  public setPhase(phase: OrbState, statusText?: string, forceSpeaking?: boolean) {
    this.phase = this.paused && phase === 'idle' ? 'paused' : phase;
    if (statusText !== undefined) {
      this.statusText = statusText;
    }
    this.syncNativeState(forceSpeaking);
    this.emit();
  }

  public setLiveTranscript(text: string) {
    this.liveTranscript = text;
    this.emit();
  }

  public setCurrentCommand(cmd: string) {
    this.currentCommand = cmd;
    this.emit();
  }

  public setStatusText(text: string) {
    this.statusText = text;
    this.emit();
  }

  public getContext(): LiveSessionContext {
    return { ...this.context };
  }

  public updateContext(patch: Partial<LiveSessionContext>) {
    this.context = {
      ...this.context,
      ...patch,
      updatedAt: Date.now(),
    };
    this.syncNativeContext();
    this.emit();
  }

  public recordPlayedMusic(query: string, singer?: string, videoId?: string) {
    const cleanQuery = String(query || '').trim();
    const cleanSinger = String(singer || '').trim();
    const cleanId = String(videoId || '').trim();

    const nextIds = cleanId
      ? [cleanId, ...this.context.playedVideoIds.filter((id) => id !== cleanId)].slice(0, 12)
      : this.context.playedVideoIds;

    const nextQueries = cleanQuery
      ? [cleanQuery, ...this.context.recentSongQueries.filter((q) => q.toLowerCase() !== cleanQuery.toLowerCase())].slice(0, 8)
      : this.context.recentSongQueries;

    this.context = {
      ...this.context,
      lastApp: 'YouTube',
      lastVideoQuery: cleanQuery || this.context.lastVideoQuery,
      lastSinger: cleanSinger || this.context.lastSinger,
      playedVideoIds: nextIds,
      recentSongQueries: nextQueries,
      updatedAt: Date.now(),
    };
    this.syncNativeContext();
    this.emit();
  }

  public setPendingConfirmation(pending: PendingLiveConfirmation | null) {
    this.pendingConfirmation = pending;
    this.syncNativeContext();
    this.emit();
  }

  public getPendingConfirmation(): PendingLiveConfirmation | null {
    if (!this.pendingConfirmation) return null;
    // Expire unconfirmed voice prompts older than 2 minutes cleanly
    if (Date.now() - this.pendingConfirmation.createdAt > 120_000) {
      this.pendingConfirmation = null;
      this.syncNativeContext();
      this.emit();
      return null;
    }
    return this.pendingConfirmation;
  }

  public clearPendingConfirmation() {
    if (this.pendingConfirmation) {
      this.pendingConfirmation = null;
      this.syncNativeContext();
      this.emit();
    }
  }

  public bringJarvisToFront() {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (typeof w.JarvisAndroid?.bringJarvisToFront === 'function') {
        try {
          w.JarvisAndroid.bringJarvisToFront();
        } catch {}
      }
    }
  }

  /**
   * Prevents duplicate ASR / event-replay firing of the same utterance inside 2200ms.
   */
  public shouldProcessUtterance(rawText: string, windowMs: number = 2200): boolean {
    const norm = String(rawText || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!norm) return false;
    const now = Date.now();
    if (norm === this.lastUtteranceNormalized && now - this.lastUtteranceAt < windowMs) {
      return false;
    }
    this.lastUtteranceNormalized = norm;
    this.lastUtteranceAt = now;
    return true;
  }

  public resetDuplicateGuard() {
    this.lastUtteranceNormalized = '';
    this.lastUtteranceAt = 0;
  }

  /**
   * Parses natural Hindi/Hinglish/English Live Mode voice controls.
   */
  public detectLiveModeControl(rawText: string): LiveModeControlAction | null {
    const clean = String(rawText || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return null;

    if (
      /\b(?:live\s*mode\s*(?:chalu|on|start|shuru)\s*(?:karo|kar|kardo)?|(?:start|activate|enable)\s+live\s*(?:mode|voice)|live\s*voice\s*(?:chalu|on)\s*karo)\b/i.test(
        clean
      )
    ) {
      return 'start';
    }

    if (
      /\b(?:live\s*mode\s*(?:band|off|stop)\s*(?:karo|kar|kardo)?|stop\s+listening|jarvis\s+sunna\s+band\s*karo|sunna\s+band\s*karo|listening\s+band\s*karo|live\s*voice\s*(?:band|off)\s*karo)\b/i.test(
        clean
      ) ||
      clean === 'band karo jarvis'
    ) {
      return 'stop';
    }

    if (
      /\b(?:jarvis\s+pause|live\s*mode\s+pause|pause\s+listening|jarvis\s+abhi\s+chup\s+raho|abhi\s+chup\s+raho|chup\s+raho\s+jarvis|jarvis\s+chup\s+ho\s+jao|mic\s+pause\s+karo)\b/i.test(
        clean
      ) ||
      clean === 'pause'
    ) {
      return 'pause';
    }

    if (
      /\b(?:jarvis\s+resume|live\s*mode\s+resume|resume\s+listening|dobara\s+suno|dubara\s+suno|sunna\s+chalu\s+karo|wapas\s+suno)\b/i.test(
        clean
      ) ||
      clean === 'resume'
    ) {
      return 'resume';
    }

    if (
      /\b(?:wapas\s+jarvis\s+par\s+aao|jarvis\s+par\s+wapas\s+aao|back\s+to\s+jarvis|wapas\s+jarvis\s+kholo|jarvis\s+screen\s+par\s+aao)\b/i.test(
        clean
      )
    ) {
      return 'return_to_jarvis';
    }

    if (
      /^(?:jarvis\s+)?(?:cancel|cancel\s+karo|abhi\s+cancel\s+karo|ruko\s+cancel\s+karo)$/i.test(
        clean
      )
    ) {
      return 'cancel';
    }

    if (
      /(?:background\s+)?(?:live|floating)\s*orb\s*(?:ko\s*)?(?:band|off|disable|hide|hatao|stop)\s*(?:karo|kar|kardo|kar\s*do)?|(?:band|off|disable|hide)\s+(?:background\s+)?(?:live|floating)\s*orb/i.test(
        clean
      )
    ) {
      return 'floating_orb_off';
    }

    if (
      /(?:background\s+)?(?:live|floating)\s*orb\s*(?:ko\s*)?(?:chalu|on|enable|show|dikhao|start)\s*(?:karo|kar|kardo|kar\s*do)?|(?:chalu|on|enable|show)\s+(?:background\s+)?(?:live|floating)\s*orb/i.test(
        clean
      )
    ) {
      return 'floating_orb_on';
    }

    return null;
  }

  /**
   * Checks if a spoken utterance explicitly confirms or rejects a pending sensitive action.
   */
  public matchPendingConfirmationReply(rawText: string): 'confirm' | 'cancel' | null {
    const clean = String(rawText || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return null;

    if (
      /\b(?:nahi|nahin|mat\s*bhejo|mat\s*karo|cancel|ruko|chhodo|hatao|rehne\s*do|dont\s*send|don\s*t\s*send|no)\b/i.test(
        clean
      )
    ) {
      return 'cancel';
    }

    if (
      /\b(?:haan|ha|han|yes|ji\s*haan|bhej\s*do|bhejo|send\s*karo|send\s*it|confirm|kar\s*do|ok\s*send|theek\s*hai\s*bhej|thik\s*hai\s*bhej)\b/i.test(
        clean
      )
    ) {
      return 'confirm';
    }

    return null;
  }

  private syncNativeState(forceSpeaking?: boolean) {
    if (typeof window === 'undefined') return;
    const w = window as any;
    if (typeof w.JarvisAndroid?.updateLiveModeState === 'function') {
      try {
        const isSpeaking =
          forceSpeaking !== undefined
            ? forceSpeaking
            : this.phase === 'speaking' || voiceManager.isSpeaking();
        w.JarvisAndroid.updateLiveModeState(this.phase, this.statusText, isSpeaking);
      } catch {}
    }
  }

  private syncNativeContext() {
    if (typeof window === 'undefined') return;
    const w = window as any;
    if (typeof w.JarvisAndroid?.syncLiveContextJson === 'function') {
      try {
        const payload = {
          lastApp: this.context.lastApp,
          lastChannel: this.context.lastChannel,
          lastVideoQuery: this.context.lastVideoQuery,
          lastSinger: this.context.lastSinger,
          playedVideoIds: this.context.playedVideoIds,
          lastContact: this.context.lastContact,
          pendingConfirmationType: this.pendingConfirmation?.kind || '',
          pendingConfirmationContact: this.pendingConfirmation?.contact || '',
          pendingConfirmationMessage: this.pendingConfirmation?.messageText || '',
        };
        w.JarvisAndroid.syncLiveContextJson(JSON.stringify(payload));
      } catch {}
    }
  }
}

export const liveVoiceSessionManager = new LiveVoiceSessionManager();
