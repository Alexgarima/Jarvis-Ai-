import React, { useEffect, useState, useRef } from 'react';
import { OrbState, StructuredAction } from '../types/jarvis';
import { AIOrb } from './AIOrb';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { ProcessedImage } from '../utils/imageUtils';
import {
  ChevronLeft,
  X,
  Mic,
  Send,
  StopCircle,
  Volume2,
  Square,
  Pause,
  Play,
  ShieldCheck,
  ShieldAlert,
  Check,
  RotateCcw,
  Layers,
} from 'lucide-react';
import { voiceManager } from '../modules/VoiceManager';
import { speechManager } from '../modules/SpeechManager';
import {
  liveVoiceSessionManager,
  LiveVoiceSessionSnapshot,
} from '../modules/LiveVoiceSessionManager';
import { permissionManager } from '../modules/PermissionManager';

interface SpeakingChatViewProps {
  orbState: OrbState;
  audioLevel: number;
  statusText: string;
  transcriptText: string;
  activeAction?: StructuredAction | null;
  activeScanningUrl?: string;
  onToggleListening: () => void;
  onClose: () => void;
  onSendTextPrompt: (text: string, photo?: ProcessedImage | null, fromVoice?: boolean) => void;
  onExecuteAction: (action: StructuredAction) => void;
  onInspectAction: (action: StructuredAction) => void;
  onRequestPermissions: () => void;
  onOpenGallery?: () => void;
  attachedPhoto?: ProcessedImage | null;
  onAttachPhoto?: (photo: ProcessedImage | null) => void;
  speakText?: string;
  wakeWordEnabled?: boolean;
  backgroundLiveListeningEnabled?: boolean;
  onToggleBackgroundLiveListening?: () => void;
  floatingOrbEnabled?: boolean;
  onToggleFloatingOrb?: () => void;
  isOffline?: boolean;
}

export const SpeakingChatView: React.FC<SpeakingChatViewProps> = ({
  orbState,
  audioLevel,
  statusText,
  transcriptText,
  onToggleListening,
  onClose,
  onSendTextPrompt,
  onRequestPermissions,
  attachedPhoto = null,
  onAttachPhoto,
  speakText,
  wakeWordEnabled = false,
  backgroundLiveListeningEnabled = true,
  onToggleBackgroundLiveListening,
  floatingOrbEnabled = true,
  onToggleFloatingOrb,
  isOffline = false,
}) => {
  const [seconds, setSeconds] = useState(0);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [localPhoto, setLocalPhoto] = useState<ProcessedImage | null>(attachedPhoto);
  const [liveSnap, setLiveSnap] = useState<LiveVoiceSessionSnapshot>(() =>
    liveVoiceSessionManager.getSnapshot()
  );
  const [hasAccessibility, setHasAccessibility] = useState<boolean>(() =>
    permissionManager.hasNativeAccessibilityPermission()
  );
  const [hasMic, setHasMic] = useState<boolean>(() =>
    permissionManager.hasNativeMicrophonePermission()
  );
  const [voiceNotice, setVoiceNotice] = useState<string>(() =>
    voiceManager.getLastEngineNotice()
  );
  const isAndroidNative =
    typeof window !== 'undefined' && Boolean((window as any).JarvisAndroid);

  const manualPauseRef = useRef<boolean>(liveSnap.paused);
  const prevPausedRef = useRef<boolean>(liveSnap.paused);
  const autoRetryCountRef = useRef<number>(0);
  const transientErrorRetryCountRef = useRef<number>(0);
  const prevOrbStateRef = useRef<OrbState>(orbState);
  const mountedAutoStartRef = useRef<boolean>(false);
  const onToggleListeningRef = useRef(onToggleListening);
  onToggleListeningRef.current = onToggleListening;
  const statusTextRef = useRef(statusText);
  statusTextRef.current = statusText;
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    return liveVoiceSessionManager.subscribe((snap) => {
      setLiveSnap(snap);
      manualPauseRef.current = snap.paused;
    });
  }, []);

  useEffect(() => {
    const refreshNativeStatus = () => {
      setHasAccessibility(permissionManager.hasNativeAccessibilityPermission());
      setHasMic(permissionManager.hasNativeMicrophonePermission());
    };
    refreshNativeStatus();
    window.addEventListener('jarvis-native-resume', refreshNativeStatus);
    return () => window.removeEventListener('jarvis-native-resume', refreshNativeStatus);
  }, []);

  useEffect(() => {
    return voiceManager.onVoiceNotice((notice) => {
      setVoiceNotice(notice || '');
    });
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (mountedAutoStartRef.current) return;
      mountedAutoStartRef.current = true;
      if (
        prevOrbStateRef.current === 'idle' &&
        !manualPauseRef.current &&
        !voiceManager.isSpeaking() &&
        !speechManager.isListening()
      ) {
        onToggleListeningRef.current();
      }
    }, 300);
    return () => clearTimeout(t);
  }, []);

  // Resume listening immediately when transitioning from paused -> resumed
  useEffect(() => {
    const wasPaused = prevPausedRef.current;
    prevPausedRef.current = liveSnap.paused;
    if (
      wasPaused &&
      !liveSnap.paused &&
      orbState !== 'listening' &&
      orbState !== 'speaking' &&
      orbState !== 'thinking' &&
      !voiceManager.isSpeaking() &&
      !speechManager.isListening() &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      autoRetryCountRef.current = 0;
      const t = window.setTimeout(() => {
        if (!speechManager.isListening() && !voiceManager.isSpeaking()) {
          onToggleListeningRef.current();
        }
      }, 280);
      return () => clearTimeout(t);
    }
  }, [liveSnap.paused, orbState]);

  useEffect(() => {
    const prev = prevOrbStateRef.current;
    prevOrbStateRef.current = orbState;

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    if (orbState === 'thinking' || orbState === 'speaking' || orbState === 'executing') {
      autoRetryCountRef.current = 0;
      transientErrorRetryCountRef.current = 0;
      return;
    }

    if (orbState === 'paused' || liveSnap.paused || manualPauseRef.current) {
      return;
    }

    if (prev !== 'idle' && orbState === 'idle' && !manualPauseRef.current) {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const lowerStatus = String(statusTextRef.current || '');
      const isHardPermissionOrOffline =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        /microphone permission|permission denied|not-allowed|माइक्रोफ़ोन अनुमति|microphone permission denied/i.test(
          lowerStatus
        );
      if (isHardPermissionOrOffline) {
        return;
      }

      const isTransientErrorNotice =
        /service-not-allowed|audio-capture|speech recognition|network|unreachable|transcribe karne mein|माइक्रोफ़ोन उपलब्ध नहीं|दोबारा प्रयास करें|speech recognition के लिए इंटरनेट/i.test(
          lowerStatus
        );

      let delayMs = prev === 'listening' ? 1400 : 650;
      if (isTransientErrorNotice) {
        if (transientErrorRetryCountRef.current >= 2) {
          return;
        }
        transientErrorRetryCountRef.current += 1;
        delayMs = 1500 * transientErrorRetryCountRef.current;
      } else {
        const wasEmptySilenceCycle = prev === 'listening';
        if (wasEmptySilenceCycle) {
          if (autoRetryCountRef.current >= 3) {
            return;
          }
          autoRetryCountRef.current += 1;
        } else {
          autoRetryCountRef.current = 0;
        }
      }

      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        if (
          prevOrbStateRef.current === 'idle' &&
          !manualPauseRef.current &&
          !voiceManager.isSpeaking() &&
          !speechManager.isListening() &&
          (typeof document === 'undefined' || document.visibilityState === 'visible')
        ) {
          onToggleListeningRef.current();
        }
      }, delayMs);
    }

    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [orbState, liveSnap.paused]);

  useEffect(() => {
    if (transcriptText.trim()) {
      autoRetryCountRef.current = 0;
      transientErrorRetryCountRef.current = 0;
    }
  }, [transcriptText]);

  useEffect(() => {
    setLocalPhoto(attachedPhoto);
  }, [attachedPhoto]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if (orbState === 'listening') {
      setSeconds(0);
      timer = setInterval(() => {
        setSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setSeconds(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [orbState]);

  const formatTimer = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleRemovePhoto = () => {
    setLocalPhoto(null);
    onAttachPhoto?.(null);
    soundEffects.play('click');
  };

  const handleSendPrompt = (textToSend?: string, fromVoice: boolean = false) => {
    const effectiveText = textToSend || transcriptText || '';
    if (!effectiveText.trim() && !localPhoto) return;

    if (!fromVoice) {
      soundEffects.play('click');
    }
    onSendTextPrompt(effectiveText, localPhoto, fromVoice);
    setLocalPhoto(null);
    onAttachPhoto?.(null);
  };

  const handlePauseResume = () => {
    if (liveSnap.paused) {
      manualPauseRef.current = false;
      autoRetryCountRef.current = 0;
      transientErrorRetryCountRef.current = 0;
      liveVoiceSessionManager.resumeLiveMode();
    } else {
      manualPauseRef.current = true;
      if (speechManager.isListening()) {
        speechManager.stopRecording(false);
      }
      voiceManager.stop();
      liveVoiceSessionManager.pauseLiveMode();
    }
  };

  const handleMicControlClick = () => {
    if (liveSnap.paused) {
      handlePauseResume();
      return;
    }
    if (isSpeaking || voiceManager.isSpeaking()) {
      voiceManager.stop();
      manualPauseRef.current = false;
      autoRetryCountRef.current = 0;
      liveVoiceSessionManager.resumeLiveMode();
      if (!speechManager.isListening()) {
        onToggleListening();
      }
      return;
    }
    if (isRecording && transcriptText.trim()) {
      manualPauseRef.current = false;
      autoRetryCountRef.current = 0;
      speechManager.stopRecording(false);
      handleSendPrompt(transcriptText, true);
    } else {
      const nextPaused = isRecording;
      manualPauseRef.current = nextPaused;
      if (nextPaused) {
        liveVoiceSessionManager.pauseLiveMode();
      } else {
        autoRetryCountRef.current = 0;
        liveVoiceSessionManager.resumeLiveMode();
      }
      onToggleListening();
    }
  };

  const effectiveOrbState: OrbState = liveSnap.paused ? 'paused' : orbState;
  const isRecording = effectiveOrbState === 'listening';
  const isAnalyzing = effectiveOrbState === 'thinking';
  const isExecuting = effectiveOrbState === 'executing';
  const isSpeaking = effectiveOrbState === 'speaking';
  const isPaused = effectiveOrbState === 'paused';

  const contextLabel = [
    liveSnap.context.lastApp,
    liveSnap.context.lastChannel || liveSnap.context.lastContact,
  ]
    .filter(Boolean)
    .join(' · ');

  const phaseBadgeClass = isOffline
    ? 'bg-slate-800/80 text-slate-300 border-slate-600/40'
    : isRecording
    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35'
    : isAnalyzing
    ? 'bg-blue-500/15 text-blue-300 border-blue-400/35'
    : isExecuting
    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
    : isSpeaking
    ? 'bg-cyan-500/18 text-cyan-200 border-cyan-400/40'
    : isPaused
    ? 'bg-slate-800/80 text-blue-200 border-blue-400/25'
    : isDark
    ? 'bg-sky-500/10 text-sky-200 border-sky-400/20'
    : 'bg-blue-50 text-blue-700 border-blue-200';

  return (
    <div
      className={`fixed inset-0 z-40 flex flex-col justify-between pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] px-4 sm:px-6 select-none animate-fade-in font-sans transition-colors overflow-hidden ${
        isDark
          ? 'bg-[radial-gradient(circle_at_50%_38%,#0d2247_0%,#050d20_48%,#030712_100%)] text-slate-100'
          : 'bg-[radial-gradient(circle_at_50%_35%,#e0edff_0%,#f2f6fd_55%,#f8fafc_100%)] text-slate-900'
      }`}
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between max-w-xl mx-auto w-full gap-2">
        <button
          type="button"
          onClick={() => {
            onClose();
          }}
          className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            isDark
              ? 'text-slate-300 hover:text-white hover:bg-sky-400/10'
              : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50'
          }`}
          aria-label="Back to Chat"
          title="Stop & Back to Chat"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold tracking-[0.12em] uppercase">JARVIS Live</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border font-mono tabular-nums ${phaseBadgeClass}`}
            >
              {isOffline
                ? 'Offline'
                : isRecording
                ? `Listening · ${formatTimer(seconds)}`
                : isAnalyzing
                ? 'Thinking'
                : isExecuting
                ? 'Executing'
                : isSpeaking
                ? 'Speaking'
                : isPaused
                ? 'Paused'
                : 'Ready'}
            </span>
          </div>
          <span className={`text-[11px] mt-0.5 truncate max-w-[260px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {isSpeaking
              ? 'Speaking · Tap orb or mic to interrupt'
              : contextLabel
              ? `Context: ${contextLabel}`
              : wakeWordEnabled || isAndroidNative
              ? 'Continuous Live Mode · Say "Stop listening" to end'
              : 'Continuous Live Loop'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
          }}
          className="px-3.5 h-9 rounded-xl text-xs font-medium bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-400/30 cursor-pointer shrink-0 transition-colors"
          title="Stop Live Mode"
        >
          Stop
        </button>
      </header>

      {/* Subtle Permission & Background Controls */}
      <div className="max-w-lg mx-auto w-full flex flex-wrap items-center justify-center gap-1.5 mt-2">
        <button
          type="button"
          onClick={onRequestPermissions}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
            hasMic
              ? isDark
                ? 'bg-sky-500/10 border-sky-400/25 text-sky-300'
                : 'bg-blue-50 border-blue-200 text-blue-700'
              : isDark
              ? 'bg-rose-500/10 border-rose-400/30 text-rose-300'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {hasMic ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
          <span>{hasMic ? 'Mic Ready' : 'Allow Mic'}</span>
        </button>

        <button
          type="button"
          onClick={onRequestPermissions}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
            hasAccessibility
              ? isDark
                ? 'bg-cyan-500/10 border-cyan-400/25 text-cyan-300'
                : 'bg-sky-50 border-sky-200 text-sky-700'
              : isDark
              ? 'bg-slate-900/60 border-white/10 text-slate-400 hover:bg-slate-800/80'
              : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200/70'
          }`}
          title={
            hasAccessibility
              ? 'Optional Android Screen Automation is active'
              : 'Accessibility is optional. Voice, AI chat, app launch, calls & music work without it.'
          }
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>
            {hasAccessibility
              ? 'Screen Control: ON'
              : isAndroidNative
              ? 'Screen Control: Optional (OFF)'
              : 'Standard Voice Mode'}
          </span>
        </button>

        {onToggleBackgroundLiveListening && (
          <button
            type="button"
            role="switch"
            aria-checked={backgroundLiveListeningEnabled}
            onClick={() => {
              soundEffects.play('confirm');
              onToggleBackgroundLiveListening();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
              backgroundLiveListeningEnabled
                ? isDark
                  ? 'bg-blue-500/12 border-blue-400/30 text-blue-300'
                  : 'bg-blue-50 border-blue-200 text-blue-700'
                : isDark
                ? 'bg-slate-900/60 border-white/10 text-slate-400'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
            title={
              backgroundLiveListeningEnabled
                ? 'Background Live Listening is ON (keeps listening if app is minimized)'
                : 'Background Live Listening is OFF (mic pauses when JARVIS is minimized)'
            }
          >
            <Mic className="w-3.5 h-3.5" />
            <span>
              {backgroundLiveListeningEnabled ? 'Bg Listening: ON' : 'Bg Listening: OFF'}
            </span>
          </button>
        )}

        {onToggleFloatingOrb && (
          <button
            type="button"
            role="switch"
            aria-checked={floatingOrbEnabled}
            onClick={() => {
              soundEffects.play('confirm');
              onToggleFloatingOrb();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
              floatingOrbEnabled
                ? isDark
                  ? 'bg-cyan-500/10 border-cyan-400/30 text-cyan-300'
                  : 'bg-sky-50 border-sky-200 text-sky-700'
                : isDark
                ? 'bg-slate-900/60 border-white/10 text-slate-400'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
            title={
              floatingOrbEnabled
                ? 'Background Live Orb is ON (floating orb shows over other apps when minimized)'
                : 'Background Live Orb is OFF (floating orb stays hidden outside app)'
            }
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{floatingOrbEnabled ? 'Bg Orb: ON' : 'Bg Orb: OFF'}</span>
          </button>
        )}
      </div>

      {voiceNotice && (
        <div className="max-w-lg mx-auto w-full mt-2 px-3.5 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2 backdrop-blur-sm">
          <span className="leading-snug flex-1 min-w-[180px]">{voiceNotice}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                voiceManager.unlockAudio();
                voiceManager.resetNeuralTtsState();
                setVoiceNotice('');
                if (speakText || statusText) {
                  void voiceManager.speak(speakText || statusText);
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium cursor-pointer"
            >
              Retry Voice
            </button>
          </div>
        </div>
      )}

      {/* Center 3D Liquid-Glass Acoustic Voice Stage */}
      <div className="flex-1 flex flex-col items-center justify-center text-center my-auto px-2 max-w-lg mx-auto w-full overflow-y-auto py-3 gap-4">
        <AIOrb
          state={effectiveOrbState}
          audioLevel={audioLevel}
          onClick={handleMicControlClick}
          variant="speaking"
          isOffline={isOffline}
        />

        {liveSnap.currentCommand && (
          <div
            className={`px-3 py-1 rounded-full text-[11px] border max-w-full truncate ${
              isDark
                ? 'bg-[#0b162d]/80 border-sky-400/20 text-sky-200'
                : 'bg-white border-blue-200 text-slate-700'
            }`}
          >
            Command: <span className="font-medium">{liveSnap.currentCommand}</span>
          </div>
        )}

        {/* Confirmation Gate Banner (WhatsApp Draft / Sensitive Actions) */}
        {liveSnap.pendingConfirmation && (
          <div
            className={`w-full max-w-md rounded-2xl border p-3.5 text-left space-y-2 backdrop-blur-md ${
              isDark
                ? 'bg-[#0b162d]/90 border-amber-400/35 text-slate-100'
                : 'bg-amber-50 border-amber-200 text-slate-900'
            }`}
          >
            <div className="text-xs font-semibold text-amber-400">
              Confirmation Required Before Sending
            </div>
            <p className="text-xs leading-relaxed opacity-90">
              {liveSnap.pendingConfirmation.spokenPrompt}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleSendPrompt('Haan bhej do', false)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-gradient-to-r from-blue-600 to-sky-500 text-white inline-flex items-center gap-1 cursor-pointer shadow-md"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Haan bhej do</span>
              </button>
              <button
                type="button"
                onClick={() => handleSendPrompt('Cancel', false)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                  isDark
                    ? 'border-white/15 text-slate-300 hover:bg-white/10'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Live Transcript & Response Display */}
        <div className="w-full space-y-2.5 text-center">
          {(transcriptText || liveSnap.liveTranscript) && (
            <p
              className={`text-[15px] font-medium leading-relaxed px-3 ${
                isDark ? 'text-white' : 'text-slate-950'
              }`}
            >
              “{transcriptText || liveSnap.liveTranscript}”
            </p>
          )}

          <div className="flex items-start justify-center gap-2.5 px-3">
            <p
              className={`text-sm leading-relaxed max-w-md max-h-36 overflow-y-auto select-text ${
                isDark ? 'text-slate-300/85' : 'text-slate-600'
              }`}
            >
              {statusText || 'Ready in Hindi, Hinglish & English. Speak naturally.'}
            </p>
            {(speakText || statusText) && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    voiceManager.unlockAudio();
                    if (isSpeaking) {
                      voiceManager.stop();
                    } else {
                      soundEffects.play('click');
                      voiceManager.speak(speakText || statusText);
                    }
                  }}
                  className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    isSpeaking
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : isDark
                      ? 'text-slate-300 hover:text-sky-300 hover:bg-sky-400/10'
                      : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                  }`}
                  title={isSpeaking ? 'Stop speaking' : 'Speak response aloud'}
                  aria-label={isSpeaking ? 'Stop speaking' : 'Speak response aloud'}
                >
                  {isSpeaking ? (
                    <Square className="w-4 h-4 fill-current" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                {speakText && !isSpeaking && (
                  <button
                    type="button"
                    onClick={() => {
                      voiceManager.unlockAudio();
                      soundEffects.play('click');
                      voiceManager.speak(speakText);
                    }}
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                      isDark
                        ? 'text-slate-300 hover:text-sky-300 hover:bg-sky-400/10'
                        : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                    }`}
                    title="Replay last spoken response"
                    aria-label="Replay last spoken response"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Attached Photo Preview if present */}
        {localPhoto && (
          <div
            className={`inline-flex items-center gap-3 p-2 pr-3 rounded-2xl border animate-fade-in backdrop-blur-md ${
              isDark
                ? 'bg-[#0b162d]/85 border-sky-400/20'
                : 'bg-white border-blue-200'
            }`}
          >
            <img
              src={localPhoto.previewUrl}
              alt="Attached preview"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-xl object-cover"
            />
            <div className="text-left">
              <span className="text-xs font-medium block truncate max-w-[140px]">
                {localPhoto.name}
              </span>
              <span
                className={`text-[11px] ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Attached photo
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSendPrompt()}
              className="min-h-[36px] px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
            <button
              type="button"
              onClick={handleRemovePhoto}
              className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-white hover:bg-white/10'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
              }`}
              title="Remove photo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Ergonomic Voice Controls */}
      <footer className="w-full flex items-center justify-center gap-6 pb-2 pt-3 max-w-md mx-auto">
        <button
          type="button"
          onClick={handlePauseResume}
          className={`w-13 h-13 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
            liveSnap.paused
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.22)]'
              : isDark
              ? 'liquid-circle-btn text-slate-200'
              : 'bg-white border-blue-200 text-slate-700 hover:bg-blue-50'
          }`}
          title={liveSnap.paused ? 'Resume Live Listening' : 'Pause Live Listening'}
          aria-label={liveSnap.paused ? 'Resume Live Listening' : 'Pause Live Listening'}
        >
          {liveSnap.paused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={handleMicControlClick}
          className={`w-[72px] h-[72px] rounded-full flex items-center justify-center text-white transition-all duration-150 cursor-pointer active:scale-95 border ${
            isRecording
              ? 'bg-gradient-to-br from-cyan-500 to-blue-600 border-cyan-300/60 shadow-[0_0_32px_rgba(34,211,238,0.5)] animate-liquid-record'
              : 'bg-gradient-to-br from-blue-600 to-sky-500 border-sky-300/40 shadow-[0_0_28px_rgba(37,99,235,0.45)] hover:brightness-110'
          }`}
          title={
            liveSnap.paused
              ? 'Resume & Listen'
              : isRecording
              ? transcriptText.trim()
                ? 'Stop & Send'
                : 'Pause Microphone'
              : 'Start Speaking'
          }
          aria-label="Toggle Voice Recording"
        >
          {isRecording ? (
            <StopCircle className="w-7 h-7" />
          ) : (
            <Mic className="w-7 h-7" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (transcriptText.trim() || localPhoto) {
              handleSendPrompt();
            } else {
              soundEffects.play('click');
              onClose();
            }
          }}
          className={`w-13 h-13 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
            transcriptText.trim() || localPhoto
              ? 'liquid-send-btn'
              : isDark
              ? 'liquid-circle-btn text-slate-200'
              : 'bg-white border-blue-200 text-slate-700 hover:bg-blue-50'
          }`}
          title={transcriptText.trim() || localPhoto ? 'Send Now' : 'Stop Live Mode'}
          aria-label={transcriptText.trim() || localPhoto ? 'Send Now' : 'Stop Live Mode'}
        >
          {transcriptText.trim() || localPhoto ? (
            <Send className="w-5 h-5" />
          ) : (
            <X className="w-5 h-5" />
          )}
        </button>
      </footer>
    </div>
  );
};
