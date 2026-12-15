import { callManager } from './CallManager';
import { personalMemoryManager } from './PersonalMemoryManager';
import { permissionManager } from './PermissionManager';
import { voiceManager } from './VoiceManager';
import { resolveApiUrl } from '../utils/apiOrigin';

export type NativeCallLifecycleState = 'IDLE' | 'RINGING' | 'OFFHOOK';

export interface IncomingCallSnapshot {
  state: NativeCallLifecycleState;
  callerName: string;
  callerNumber: string;
  source: string;
  updatedAt: number;
  relationTag?: string;
  memoryContext?: string;
  isSimulated?: boolean;
  speakerphoneOn?: boolean;
}

export interface CallAssistantPrefs {
  enabled: boolean;
  announceCallerAloud: boolean;
  autoSpeakerOnAiAnswer: boolean;
  preferredStyle: 'polite_hindi' | 'professional_english' | 'busy_meeting';
  customGreeting: string;
}

const PREFS_STORAGE_KEY = 'jarvis_call_assistant_prefs_v1';

const DEFAULT_PREFS: CallAssistantPrefs = {
  enabled: true,
  announceCallerAloud: true,
  autoSpeakerOnAiAnswer: true,
  preferredStyle: 'polite_hindi',
  customGreeting:
    'Namaste, main JARVIS bol raha hoon. Mohit abhi thode busy hain — kya main aapka zaroori message note kar loon?',
};

type CallListener = (snapshot: IncomingCallSnapshot, shouldSurfaceModal: boolean) => void;

class IncomingCallAssistantManager {
  private prefs: CallAssistantPrefs = { ...DEFAULT_PREFS };
  private current: IncomingCallSnapshot = {
    state: 'IDLE',
    callerName: '',
    callerNumber: '',
    source: 'init',
    updatedAt: 0,
    speakerphoneOn: false,
  };
  private listeners: Set<CallListener> = new Set();
  private lastAnnouncedCallKey = '';

  constructor() {
    this.loadPrefs();
    this.setupListeners();
  }

  private loadPrefs() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.prefs = { ...DEFAULT_PREFS, ...parsed };
      }
    } catch {}
  }

  private savePrefs() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(this.prefs));
    } catch {}
    try {
      const w = window as any;
      w.JarvisAndroid?.setCallAssistantPreferences?.(Boolean(this.prefs.enabled));
    } catch {}
  }

  public getPrefs(): CallAssistantPrefs {
    return { ...this.prefs };
  }

  public updatePrefs(partial: Partial<CallAssistantPrefs>) {
    this.prefs = { ...this.prefs, ...partial };
    this.savePrefs();
  }

  private setupListeners() {
    if (typeof window === 'undefined') return;

    window.addEventListener('jarvis-incoming-call', ((ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      this.ingestCallEvent(detail, true);
    }) as EventListener);

    window.addEventListener('jarvis-native-resume', () => {
      this.syncFromNative();
    });

    const cached = (window as any).__JARVIS_LAST_CALL_STATE__;
    if (cached && cached.state && cached.state !== 'IDLE') {
      this.ingestCallEvent(cached, true);
    }
  }

  public syncFromNative(): IncomingCallSnapshot {
    if (typeof window === 'undefined') return this.getSnapshot();
    const w = window as any;
    if (w.JarvisAndroid && typeof w.JarvisAndroid.getCurrentCallStateJson === 'function') {
      try {
        const raw = w.JarvisAndroid.getCurrentCallStateJson();
        if (raw) {
          const parsed = JSON.parse(raw);
          this.ingestCallEvent(
            {
              state: parsed.state,
              callerName: parsed.callerName,
              callerNumber: parsed.callerNumber,
              timestamp: parsed.updatedAt,
              source: 'native_poll',
            },
            parsed.state === 'RINGING'
          );
        }
      } catch {}
    }
    return this.getSnapshot();
  }

  private enrichCallerContext(callerName: string, callerNumber: string): {
    displayName: string;
    relationTag?: string;
    memoryContext?: string;
  } {
    let resolvedName = (callerName || '').trim();
    const cleanNum = (callerNumber || '').replace(/[^0-9+*#]/g, '');

    let matchedContact: { name: string; relation?: string } | undefined;
    try {
      const contacts = callManager.getContacts();
      if (cleanNum.length >= 6) {
        const tail = cleanNum.slice(-10);
        matchedContact = contacts.find((c) =>
          c.phoneNumber.replace(/[^0-9]/g, '').endsWith(tail)
        );
      }
      if (!matchedContact && resolvedName) {
        matchedContact = callManager.findContact(resolvedName);
      }
    } catch {}

    if (!resolvedName && matchedContact?.name) {
      resolvedName = matchedContact.name;
    }

    let memoryContext: string | undefined;
    try {
      const queryTerm = resolvedName || cleanNum;
      if (queryTerm) {
        const matches = personalMemoryManager.searchMemories(queryTerm);
        if (matches.length > 0) {
          memoryContext = matches
            .slice(0, 2)
            .map((m) => m.content)
            .join(' • ');
        }
      }
    } catch {}

    return {
      displayName: resolvedName || cleanNum || 'Unknown Caller',
      relationTag: matchedContact?.relation,
      memoryContext,
    };
  }

  private ingestCallEvent(detail: any, allowSurface: boolean) {
    const rawState = String(detail?.state || 'IDLE').toUpperCase();
    const state: NativeCallLifecycleState =
      rawState === 'RINGING' || rawState === 'OFFHOOK' ? rawState : 'IDLE';

    const callerName = String(detail?.callerName || '').trim();
    const callerNumber = String(detail?.callerNumber || '').trim();
    const source = String(detail?.source || 'phone_state');
    const updatedAt = Number(detail?.timestamp || Date.now());
    const isSimulated = Boolean(detail?.isSimulated);

    if (state === 'IDLE') {
      this.lastAnnouncedCallKey = '';
      this.current = {
        state: 'IDLE',
        callerName: this.current.callerName,
        callerNumber: this.current.callerNumber,
        relationTag: this.current.relationTag,
        memoryContext: this.current.memoryContext,
        source,
        updatedAt,
        isSimulated: false,
        speakerphoneOn: false,
      };
      this.notify(false);
      return;
    }

    const enriched = this.enrichCallerContext(callerName, callerNumber);
    this.current = {
      state,
      callerName: enriched.displayName,
      callerNumber,
      source,
      updatedAt,
      relationTag: enriched.relationTag,
      memoryContext: enriched.memoryContext,
      isSimulated,
      speakerphoneOn: this.current.speakerphoneOn,
    };

    const shouldSurface =
      allowSurface &&
      (this.prefs.enabled || source === 'notification_tap' || isSimulated) &&
      (state === 'RINGING' || source === 'notification_tap');

    if (
      state === 'RINGING' &&
      !isSimulated &&
      this.prefs.enabled &&
      this.prefs.announceCallerAloud &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      const key = `${enriched.displayName}|${callerNumber}|${Math.floor(updatedAt / 15000)}`;
      if (this.lastAnnouncedCallKey !== key) {
        this.lastAnnouncedCallKey = key;
        const relationText = enriched.relationTag ? ` (${enriched.relationTag})` : '';
        voiceManager.speak(
          `Boss, ${enriched.displayName}${relationText} ka call aa raha hai. Kya main call uthaun?`
        );
      }
    }

    this.notify(shouldSurface);
  }

  public getSnapshot(): IncomingCallSnapshot {
    return { ...this.current };
  }

  public isRinging(): boolean {
    return this.current.state === 'RINGING';
  }

  public isActiveOrRinging(): boolean {
    return this.current.state === 'RINGING' || this.current.state === 'OFFHOOK';
  }

  public subscribe(listener: CallListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(shouldSurfaceModal: boolean) {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap, shouldSurfaceModal);
      } catch {}
    });
  }

  public simulatePreviewCall(name: string = 'Papa', number: string = '+919829000111') {
    this.ingestCallEvent(
      {
        state: 'RINGING',
        callerName: name,
        callerNumber: number,
        source: 'preview_demo',
        timestamp: Date.now(),
        isSimulated: true,
      },
      true
    );
  }

  public clearSimulatedCall() {
    if (this.current.isSimulated) {
      this.ingestCallEvent({ state: 'IDLE', source: 'preview_end', timestamp: Date.now() }, false);
    }
  }

  public async answerCallWithPermission(options?: {
    enableSpeakerphone?: boolean;
    speakIntroText?: string;
  }): Promise<{ success: boolean; message: string; isSimulated?: boolean }> {
    // Always stop JARVIS TTS cleanly before picking up cellular call
    voiceManager.stop();

    if (this.current.isSimulated) {
      this.current = {
        ...this.current,
        state: 'OFFHOOK',
        speakerphoneOn: Boolean(options?.enableSpeakerphone),
        updatedAt: Date.now(),
      };
      this.notify(false);
      if (options?.speakIntroText) {
        window.setTimeout(() => {
          voiceManager.speak(options.speakIntroText!);
        }, 450);
      }
      return {
        success: true,
        isSimulated: true,
        message: 'Preview call answered (simulated demo mode — real cellular calls APK mein TelecomManager se uthte hain).',
      };
    }

    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.answerIncomingCall !== 'function') {
      return {
        success: false,
        message:
          'Browser preview real Android calls receive nahi kar sakta. Yeh feature rebuilt Android APK mein kaam karega.',
      };
    }

    const perm = await permissionManager.ensureCallAssistantPermissions();
    if (!perm.canAnswer) {
      return {
        success: false,
        message:
          perm.message ||
          'Call uthane ke liye ANSWER_PHONE_CALLS permission allow karna zaroori hai.',
      };
    }

    try {
      const raw = w.JarvisAndroid.answerIncomingCall();
      const parsed = raw ? JSON.parse(raw) : { success: false };
      if (!parsed.success) {
        return {
          success: false,
          message: parsed.message || 'Android TelecomManager call accept nahi kar paaya.',
        };
      }

      const wantSpeaker =
        typeof options?.enableSpeakerphone === 'boolean'
          ? options.enableSpeakerphone
          : this.prefs.autoSpeakerOnAiAnswer;

      let speakerOk = false;
      if (wantSpeaker && typeof w.JarvisAndroid.setCallSpeakerphone === 'function') {
        speakerOk = Boolean(w.JarvisAndroid.setCallSpeakerphone(true));
      }

      this.current = {
        ...this.current,
        state: 'OFFHOOK',
        speakerphoneOn: speakerOk,
        updatedAt: Date.now(),
      };
      this.notify(false);

      if (options?.speakIntroText && options.speakIntroText.trim()) {
        window.setTimeout(() => {
          voiceManager.speak(options.speakIntroText!.trim());
        }, 900);
      }

      return {
        success: true,
        message: speakerOk
          ? 'Call aapki permission se receive kar li gayi hai aur Speakerphone Assist chalu hai.'
          : 'Call aapki permission se receive kar li gayi hai.',
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Call uthane mein technical dikkat aayi.',
      };
    }
  }

  public async declineOrEndCallWithPermission(busySmsText?: string): Promise<{
    success: boolean;
    smsMessage?: string;
    message: string;
  }> {
    voiceManager.stop();

    if (this.current.isSimulated) {
      const num = this.current.callerNumber;
      this.clearSimulatedCall();
      return {
        success: true,
        message:
          busySmsText && num
            ? `Preview call declined (Demo). Busy SMS prepared for ${num}: "${busySmsText}"`
            : 'Preview call declined.',
      };
    }

    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.rejectOrEndCall !== 'function') {
      return {
        success: false,
        message: 'Real call reject/end keval Android APK mein TelecomManager ke zariye hota hai.',
      };
    }

    const callerNum = this.current.callerNumber;
    try {
      const raw = w.JarvisAndroid.rejectOrEndCall();
      const parsed = raw ? JSON.parse(raw) : { success: false };
      let smsStatus: string | undefined;
      if (parsed.success && busySmsText && callerNum) {
        const smsRes = this.sendBusyReplySms(callerNum, busySmsText);
        smsStatus = smsRes.message;
      }
      if (parsed.success) {
        this.current = {
          ...this.current,
          state: 'IDLE',
          speakerphoneOn: false,
          updatedAt: Date.now(),
        };
        this.notify(false);
      }
      return {
        success: Boolean(parsed.success),
        smsMessage: smsStatus,
        message: parsed.message || 'Call update hua.',
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Call reject/end karne mein samasya aayi.',
      };
    }
  }

  public toggleSpeakerphone(enabled: boolean): boolean {
    if (this.current.isSimulated) {
      this.current = { ...this.current, speakerphoneOn: enabled };
      this.notify(false);
      return true;
    }
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (w.JarvisAndroid && typeof w.JarvisAndroid.setCallSpeakerphone === 'function') {
      try {
        const ok = Boolean(w.JarvisAndroid.setCallSpeakerphone(enabled));
        this.current = { ...this.current, speakerphoneOn: enabled };
        this.notify(false);
        return ok;
      } catch {}
    }
    return false;
  }

  public sendBusyReplySms(phoneNumber: string, text: string): {
    success: boolean;
    message: string;
  } {
    const clean = String(phoneNumber || '').replace(/[^0-9+*#]/g, '');
    const body = String(text || '').trim();
    if (!clean || !body) {
      return { success: false, message: 'Caller ka number available nahi hai ya message khali hai.' };
    }

    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (w.JarvisAndroid && typeof w.JarvisAndroid.sendBusySmsDirect === 'function') {
      try {
        const raw = w.JarvisAndroid.sendBusySmsDirect(clean, body);
        const parsed = raw ? JSON.parse(raw) : { success: false };
        return {
          success: Boolean(parsed.success),
          message: parsed.message || 'SMS request processed.',
        };
      } catch {}
    }

    if (typeof window !== 'undefined') {
      try {
        const link = `sms:${clean}?body=${encodeURIComponent(body)}`;
        window.location.href = link;
        return { success: true, message: 'SMS composer pre-filled message ke saath khola gaya.' };
      } catch {}
    }

    return { success: false, message: 'SMS app kholne mein samasya aayi.' };
  }

  public getQuickCallScripts(callerName: string, userName: string = 'Mohit'): {
    id: string;
    label: string;
    text: string;
  }[] {
    const caller = callerName && callerName !== 'Unknown Caller' ? callerName : 'Ji';
    return [
      {
        id: 'greet_screen',
        label: 'Polite Screening',
        text: `Namaste ${caller}, main JARVIS hoon — ${userName} ka AI Assistant. ${userName} abhi thode busy hain, kya main aapka urgent message unhe de doon?`,
      },
      {
        id: 'callback_5min',
        label: '5 Min Callback',
        text: `Namaste ${caller}, ${userName} abhi kisi kaam mein hain, woh aapko 5 se 10 minute mein khud call back karenge. Dhanyavaad.`,
      },
      {
        id: 'meeting_busy',
        label: 'In Meeting',
        text: `Hello ${caller}, ${userName} abhi meeting mein hain. Agar kuch urgent hai toh please WhatsApp par message chhod dijiye.`,
      },
      {
        id: 'hold_connect',
        label: 'Hold & Connect',
        text: `Namaste ${caller}, kripya 5 second line par bane rahiye, main ${userName} se baat karwa raha hoon.`,
      },
    ];
  }

  public async generateAiCallReply(
    userIntentOrCallerQuestion: string,
    callerName: string,
    userName: string = 'Mohit'
  ): Promise<string> {
    const cleanInput = userIntentOrCallerQuestion.trim();
    if (!cleanInput) {
      return this.prefs.customGreeting;
    }

    try {
      const prompt = `You are acting as ${userName}'s polite AI Call Assistant on an active phone call with "${callerName}".
Generate a SHORT (1 to 2 sentences max), natural spoken Hinglish/Hindi response that JARVIS can speak aloud on speakerphone or send as a quick reply.
Context/Instruction from ${userName} or Caller said: "${cleanInput}".
Return ONLY the spoken reply text, no markdown, no bullets.`;

      const resp = await fetch(resolveApiUrl('/api/jarvis/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          userName,
          preferredLanguage: 'hi-IN',
          autoResearch: false,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const text = String(data?.spokenResponse || data?.displayText || '').trim();
        if (text) return text;
      }
    } catch {}

    return `Namaste ${callerName || 'Ji'}, ${userName} ne message diya hai: ${cleanInput}. Woh aapko jald hi call back karenge.`;
  }
}

export const incomingCallAssistantManager = new IncomingCallAssistantManager();
