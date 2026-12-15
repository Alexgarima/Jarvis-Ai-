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

  const phaseBadgeClass = isRecording
    ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
    : isAnalyzing
    ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
    : isExecuting
    ? 'bg-blue-500/15 text-blue-500 border-blue-500/30'
    : isSpeaking
    ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30'
    : isPaused
    ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
    : isDark
    ? 'bg-white/[0.06] text-zinc-300 border-white/10'
    : 'bg-zinc-100 text-zinc-700 border-zinc-200';

  return (
    <div
      className={`fixed inset-0 z-40 flex flex-col justify-between p-4 sm:p-6 select-none animate-fade-in font-sans transition-colors overflow-hidden ${
        isDark ? 'bg-[#0d0d0d] text-zinc-100' : 'bg-white text-zinc-900'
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
              ? 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
              : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100'
          }`}
          aria-label="Back to Chat"
          title="Stop & Back to Chat"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold tracking-tight">JARVIS Live</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border font-mono tabular-nums ${phaseBadgeClass}`}
            >
              {isRecording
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
          <span className={`text-[10px] mt-0.5 truncate max-w-[260px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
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
          className="px-3 h-9 rounded-xl text-xs font-medium bg-rose-500/12 text-rose-500 hover:bg-rose-500/20 border border-rose-500/25 cursor-pointer shrink-0"
          title="Stop Live Mode"
        >
          Stop
        </button>
      </header>

      {/* Permission & Accessibility Status Strip */}
      <div className="max-w-lg mx-auto w-full flex flex-wrap items-center justify-center gap-2 mt-2">
        <button
          type="button"
          onClick={onRequestPermissions}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
            hasMic
              ? isDark
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : isDark
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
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
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : isDark
              ? 'bg-white/[0.05] border-white/10 text-zinc-400 hover:bg-white/[0.08]'
              : 'bg-zinc-100 border-zinc-200 text-zinc-600 hover:bg-zinc-200/70'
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
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : isDark
                ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                : 'bg-rose-50 border-rose-200 text-rose-700'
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
                  ? 'bg-[#10a37f]/10 border-[#10a37f]/30 text-[#10a37f]'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : isDark
                ? 'bg-zinc-800/80 border-white/10 text-zinc-400'
                : 'bg-zinc-100 border-zinc-200 text-zinc-600'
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
        <div className="max-w-lg mx-auto w-full mt-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex flex-wrap items-center justify-between gap-2">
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
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium cursor-pointer"
            >
              Retry Voice
            </button>
          </div>
        </div>
      )}

      {/* Center Acoustic Voice Stage */}
      <div className="flex-1 flex flex-col items-center justify-center text-center my-auto px-2 max-w-lg mx-auto w-full overflow-y-auto py-3 gap-4">
        <AIOrb
          state={effectiveOrbState}
          audioLevel={audioLevel}
          onClick={handleMicControlClick}
          variant="speaking"
        />

        {liveSnap.currentCommand && (
          <div
            className={`px-3 py-1 rounded-full text-[11px] border max-w-full truncate ${
              isDark
                ? 'bg-[#171717] border-white/10 text-zinc-300'
                : 'bg-zinc-100 border-zinc-200 text-zinc-700'
            }`}
          >
            Command: <span className="font-medium">{liveSnap.currentCommand}</span>
          </div>
        )}

        {/* Confirmation Gate Banner (WhatsApp Draft / Sensitive Actions) */}
        {liveSnap.pendingConfirmation && (
          <div
            className={`w-full max-w-md rounded-2xl border p-3 text-left space-y-2 ${
              isDark
                ? 'bg-[#171717] border-amber-500/35 text-zinc-100'
                : 'bg-amber-50 border-amber-200 text-zinc-900'
            }`}
          >
            <div className="text-xs font-semibold text-amber-500">
              Confirmation Required Before Sending
            </div>
            <p className="text-xs leading-relaxed opacity-90">
              {liveSnap.pendingConfirmation.spokenPrompt}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleSendPrompt('Haan bhej do', false)}
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-[#10a37f] hover:bg-[#0e906f] text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Haan bhej do</span>
              </button>
              <button
                type="button"
                onClick={() => handleSendPrompt('Cancel', false)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                  isDark
                    ? 'border-white/10 text-zinc-300 hover:bg-white/10'
                    : 'border-zinc-300 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Quiet Live Transcript & Response Display */}
        <div className="w-full space-y-2.5 text-center">
          {(transcriptText || liveSnap.liveTranscript) && (
            <p
              className={`text-[15px] font-medium leading-relaxed px-3 ${
                isDark ? 'text-white' : 'text-zinc-950'
              }`}
            >
              “{transcriptText || liveSnap.liveTranscript}”
            </p>
          )}

          <div className="flex items-start justify-center gap-2.5 px-3">
            <p
              className={`text-sm leading-relaxed max-w-md max-h-36 overflow-y-auto select-text ${
                isDark ? 'text-zinc-400' : 'text-zinc-600'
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
                      ? 'bg-rose-500/15 text-rose-500'
                      : isDark
                      ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                      : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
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
                        ? 'text-zinc-400 hover:text-emerald-400 hover:bg-white/[0.06]'
                        : 'text-zinc-500 hover:text-emerald-700 hover:bg-zinc-100'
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
            className={`inline-flex items-center gap-3 p-2 pr-3 rounded-2xl border animate-fade-in ${
              isDark
                ? 'bg-[#171717] border-white/10'
                : 'bg-zinc-100 border-zinc-200'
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
                  isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                Attached photo
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSendPrompt()}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
            <button
              type="button"
              onClick={handleRemovePhoto}
              className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center cursor-pointer ${
                isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-white/10'
                  : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200'
              }`}
              title="Remove photo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Ergonomic Voice Controls */}
      <footer className="w-full flex items-center justify-center gap-5 pb-4 pt-2 max-w-md mx-auto">
        <button
          type="button"
          onClick={handlePauseResume}
          className={`w-12 h-12 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
            liveSnap.paused
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
              : isDark
              ? 'bg-[#171717] border-white/10 text-zinc-300 hover:text-white hover:bg-[#212121]'
              : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
          }`}
          title={liveSnap.paused ? 'Resume Live Listening' : 'Pause Live Listening'}
          aria-label={liveSnap.paused ? 'Resume Live Listening' : 'Pause Live Listening'}
        >
          {liveSnap.paused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={handleMicControlClick}
          className={`w-16 h-16 rounded-full flex items-center justify-center text-white transition-all duration-150 cursor-pointer active:scale-95 ${
            isRecording
              ? 'bg-rose-600 hover:bg-rose-500'
              : 'bg-[#10a37f] hover:bg-[#0e906f]'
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
          className={`w-12 h-12 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
            transcriptText.trim() || localPhoto
              ? 'bg-[#10a37f] border-[#10a37f] text-white'
              : isDark
              ? 'bg-[#171717] border-white/10 text-zinc-300 hover:text-white hover:bg-[#212121]'
              : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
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
