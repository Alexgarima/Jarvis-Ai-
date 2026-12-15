import React, { useEffect, useState, useRef } from 'react';
import { OrbState, StructuredAction } from '../types/jarvis';
import { AIOrb } from './AIOrb';
import { JarvisAvatar } from './AIFaceHero';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { ProcessedImage, processImageFile } from '../utils/imageUtils';
import { LiquidAmbientBackground } from '../utils/liquidGlass';
import {
  ChevronLeft,
  X,
  Mic,
  Send,
  PlayCircle,
  MessageSquare,
  UserPlus,
  ExternalLink,
  ShieldAlert,
  Camera,
  Loader2,
  StopCircle,
  Sliders,
  Volume2,
  Square,
  Images,
  Globe,
} from 'lucide-react';
import { voiceManager } from '../modules/VoiceManager';

interface SpeakingChatViewProps {
  orbState: OrbState;
  audioLevel: number;
  statusText: string;
  transcriptText: string;
  activeAction?: StructuredAction | null;
  activeScanningUrl?: string;
  onToggleListening: () => void;
  onClose: () => void;
  onSendTextPrompt: (text: string, photo?: ProcessedImage | null) => void;
  onExecuteAction: (action: StructuredAction) => void;
  onInspectAction: (action: StructuredAction) => void;
  onRequestPermissions: () => void;
  onOpenGallery?: () => void;
  attachedPhoto?: ProcessedImage | null;
  onAttachPhoto?: (photo: ProcessedImage | null) => void;
}

export const SpeakingChatView: React.FC<SpeakingChatViewProps> = ({
  orbState,
  audioLevel,
  statusText,
  transcriptText,
  activeAction,
  activeScanningUrl,
  onToggleListening,
  onClose,
  onSendTextPrompt,
  onExecuteAction,
  onInspectAction,
  onRequestPermissions,
  onOpenGallery,
  attachedPhoto = null,
  onAttachPhoto,
}) => {
  const [seconds, setSeconds] = useState(0);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [localPhoto, setLocalPhoto] = useState<ProcessedImage | null>(attachedPhoto);
  const [typedInput, setTypedInput] = useState<string>('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const manualPauseRef = useRef<boolean>(false);
  const prevOrbStateRef = useRef<OrbState>(orbState);
  const mountedAutoStartRef = useRef<boolean>(false);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  // Auto-start listening once when Live Mode opens (only if not already speaking/listening)
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (mountedAutoStartRef.current) return;
      mountedAutoStartRef.current = true;
      if (
        prevOrbStateRef.current === 'idle' &&
        !manualPauseRef.current &&
        !voiceManager.isSpeaking()
      ) {
        onToggleListening();
      }
    }, 300);
    return () => clearTimeout(t);
  }, []);

  // Auto-resume listening after JARVIS finishes speaking in Live Mode (unless user manually paused)
  useEffect(() => {
    const prev = prevOrbStateRef.current;
    prevOrbStateRef.current = orbState;

    if (prev === 'speaking' && orbState === 'idle' && !manualPauseRef.current) {
      const t = window.setTimeout(() => {
        if (prevOrbStateRef.current === 'idle' && !manualPauseRef.current) {
          onToggleListening();
        }
      }, 650);
      return () => clearTimeout(t);
    }
  }, [orbState, onToggleListening]);

  useEffect(() => {
    setLocalPhoto(attachedPhoto);
  }, [attachedPhoto]);

  useEffect(() => {
    let timer: any = null;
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

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsProcessingPhoto(true);
      soundEffects.play('click');
      const processed = await processImageFile(file);
      setLocalPhoto(processed);
      onAttachPhoto?.(processed);
      soundEffects.play('confirm');
    } catch (err: any) {
      console.error('Failed to process image:', err);
    } finally {
      setIsProcessingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = () => {
    setLocalPhoto(null);
    onAttachPhoto?.(null);
    soundEffects.play('click');
  };

  const handleSendPrompt = (textToSend?: string) => {
    const effectiveText = textToSend || typedInput || transcriptText || '';
    if (!effectiveText.trim() && !localPhoto) return;

    soundEffects.play('click');
    onSendTextPrompt(effectiveText, localPhoto);
    setTypedInput('');
    setLocalPhoto(null);
    onAttachPhoto?.(null);
  };

  const isRecording = orbState === 'listening';
  const isAnalyzing = orbState === 'thinking';
  const isSpeaking = orbState === 'speaking';

  return (
    <div
      className={`fixed inset-0 z-40 flex flex-col justify-between p-4 sm:p-6 select-none animate-fade-in font-sans transition-colors duration-300 overflow-hidden ${
        isDark
          ? 'bg-black text-white'
          : 'bg-gradient-to-b from-[#dbeafe] via-[#edf4ff] to-[#f8fafc] text-slate-900'
      }`}
    >
      {/* Ambient Liquid Glass Backlight Orbs */}
      <LiquidAmbientBackground isDark={isDark} />

      {/* Top Navigation Bar */}
      <header className="relative z-10 flex items-center justify-between pt-1 max-w-lg mx-auto w-full">
        <button
          onClick={() => {
            soundEffects.play('click');
            onClose();
          }}
          className={`w-11 h-11 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
            isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
          }`}
          aria-label="Back to Chat"
          title="Back"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="px-4 py-1.5 rounded-full liquid-pill flex items-center gap-2">
          <span
            className={`text-sm font-medium tracking-wide ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            Live Voice
          </span>
        </div>

        <button
          onClick={onRequestPermissions}
          className={`w-11 h-11 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
            isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
          }`}
          title="Permissions & Audio Settings"
          aria-label="Permissions & Audio Settings"
        >
          <Sliders className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-sky-600'}`} />
        </button>
      </header>

      {/* Center Live Voice Experience */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center my-auto px-3 max-w-lg mx-auto w-full overflow-y-auto py-2">
        {/* Clear State Label */}
        <div
          className={`mb-2 px-3.5 py-1 rounded-full liquid-pill text-xs font-medium tracking-wide flex items-center gap-2 ${
            isDark ? 'text-cyan-300' : 'text-sky-700'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isRecording
                ? 'bg-rose-400 animate-ping'
                : isAnalyzing
                ? 'bg-purple-400 animate-pulse'
                : isSpeaking
                ? 'bg-cyan-400 animate-pulse'
                : 'bg-blue-400'
            }`}
          />
          <span>
            {isRecording
              ? `Listening · ${formatTimer(seconds)}`
              : isAnalyzing
              ? activeScanningUrl
                ? `Checking: ${activeScanningUrl}`
                : 'Searching live sources...'
              : isSpeaking
              ? 'J.A.R.V.I.S. Speaking'
              : 'Tap Mic or Orb to Speak'}
          </span>
        </div>

        {/* Live Active Scanning Link Ticker */}
        {isAnalyzing && activeScanningUrl && (
          <div className="mb-2 px-3.5 py-1.5 rounded-xl bg-black/60 border border-cyan-500/30 text-[11px] font-mono text-cyan-200 flex items-center gap-2 max-w-xs sm:max-w-sm animate-fade-in truncate">
            <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0 animate-spin-slow" />
            <span className="truncate">Checking: {activeScanningUrl}</span>
          </div>
        )}

        {/* Large Animated Blue Liquid Glass AI Orb */}
        <div className="my-2">
          <AIOrb
            state={orbState}
            audioLevel={audioLevel}
            onClick={onToggleListening}
            variant="speaking"
          />
        </div>

        {/* Live Listening Waveform */}
        <div className="px-5 py-2.5 rounded-full liquid-glass flex items-center gap-3 my-2">
          <div className="flex items-center gap-1 h-7">
            {[5, 10, 16, 24, 18, 28, 20, 14, 8, 18, 26, 20, 12, 6].map((h, i) => {
              const dynamicHeight = isRecording
                ? Math.max(5, Math.min(28, h * (1 + audioLevel * 1.8)))
                : isSpeaking
                ? Math.max(5, h * 0.92)
                : 4;

              return (
                <div
                  key={i}
                  className={`w-1 rounded-full transition-all duration-150 ${
                    isRecording
                      ? 'bg-gradient-to-t from-blue-500 via-cyan-400 to-amber-400'
                      : isSpeaking
                      ? 'bg-gradient-to-t from-blue-600 to-cyan-400'
                      : isDark
                      ? 'bg-white/25'
                      : 'bg-sky-500/35'
                  }`}
                  style={{ height: `${dynamicHeight}px` }}
                />
              );
            })}
          </div>
        </div>

        {/* Recognized Speech & AI Response Glass Card */}
        <div className="w-full max-w-md mt-2">
          <div className="liquid-chat-card rounded-3xl p-4 text-left">
            {transcriptText && (
              <div
                className={`mb-2.5 pb-2.5 border-b ${
                  isDark ? 'border-white/10' : 'border-sky-300/45'
                }`}
              >
                <span
                  className={`text-[11px] font-semibold block mb-0.5 ${
                    isDark ? 'text-cyan-400' : 'text-sky-600'
                  }`}
                >
                  You said
                </span>
                <p
                  className={`text-sm font-medium leading-relaxed ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  "{transcriptText}"
                </p>
              </div>
            )}
            <div className="flex items-start gap-3">
              <JarvisAvatar size="sm" isSpeaking={isSpeaking} />
              <p
                className={`text-sm leading-relaxed flex-1 ${
                  isDark ? 'text-slate-200' : 'text-slate-800'
                }`}
              >
                {statusText || 'Ready in Hindi, Hinglish & English. How can I help you, Boss?'}
              </p>
              {statusText && (
                <button
                  type="button"
                  onClick={() => {
                    voiceManager.unlockAudio();
                    if (isSpeaking) {
                      voiceManager.stop();
                    } else {
                      soundEffects.play('click');
                      voiceManager.speak(statusText);
                    }
                  }}
                  className={`p-2 rounded-xl border transition-all cursor-pointer shrink-0 ${
                    isSpeaking
                      ? 'bg-rose-500/20 border-rose-400/50 text-rose-300 hover:bg-rose-500/30'
                      : isDark
                      ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/25'
                      : 'bg-sky-500/15 border-sky-400/40 text-sky-700 hover:bg-sky-500/25'
                  }`}
                  title={isSpeaking ? 'Stop speaking' : 'Speak response aloud'}
                >
                  {isSpeaking ? (
                    <Square className="w-4 h-4 fill-current text-cyan-400 animate-pulse" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Attached Photo Preview inside Live Voice Screen */}
        {localPhoto && (
          <div className="mt-3 inline-flex items-center gap-3 p-2 pr-3 rounded-2xl liquid-glass border-cyan-500/40 shadow-lg animate-fade-in">
            <img
              src={localPhoto.previewUrl}
              alt="Attached preview"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-xl object-cover border border-cyan-400/50 shadow-md"
            />
            <div className="text-left">
              <span
                className={`text-[11px] font-semibold block ${
                  isDark ? 'text-cyan-400' : 'text-sky-600'
                }`}
              >
                Photo Ready
              </span>
              <p
                className={`text-xs max-w-[120px] truncate ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                {localPhoto.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSendPrompt()}
              className="px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              title="Send photo to Jarvis now"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
            <button
              type="button"
              onClick={handleRemovePhoto}
              className="p-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/40 text-rose-400 border border-rose-500/30 transition-colors cursor-pointer"
              title="Remove photo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Floating Liquid Control Bar */}
      <footer className="relative z-10 w-full flex flex-col items-center gap-3 pb-3 pt-1 max-w-md mx-auto">
        <div className="flex items-center justify-center gap-7 w-full">
          {/* Close Live Voice Screen */}
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-12 h-12 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
            title="Return to Chat"
            aria-label="Close Live Voice"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Direct Native Label for Photo / Camera Upload */}
          <label
            className={`w-12 h-12 rounded-full liquid-circle-btn flex items-center justify-center relative cursor-pointer ${
              localPhoto
                ? 'border-cyan-400 text-cyan-400'
                : isDark
                ? 'text-slate-200 hover:text-cyan-300'
                : 'text-slate-700 hover:text-sky-600'
            }`}
            title="Send Photo to Jarvis for Vision Analysis"
            aria-label="Attach Photo"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={isProcessingPhoto}
              onChange={handlePhotoSelect}
              className="sr-only"
            />
            {isProcessingPhoto ? (
              <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
            ) : (
              <Camera className="w-5 h-5" />
            )}
            {localPhoto && (
              <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-cyan-400 rounded-full border-2 border-slate-900" />
            )}
          </label>

          {/* Direct Phone Gallery & All Photos Button */}
          {onOpenGallery && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onOpenGallery();
              }}
              className={`w-12 h-12 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
                isDark ? 'text-slate-200 hover:text-cyan-300' : 'text-slate-700 hover:text-sky-600'
              }`}
              title="Open Phone Gallery & All Photos"
              aria-label="Open Gallery"
            >
              <Images className="w-5 h-5 text-cyan-400" />
            </button>
          )}

          {/* Prominent Glowing Microphone Button */}
          <div className="relative flex items-center justify-center">
            <div
              className={`absolute -inset-3 rounded-full transition-all duration-500 pointer-events-none ${
                isRecording
                  ? 'bg-rose-500/45 blur-xl scale-125 animate-liquid-record'
                  : 'bg-blue-500/35 blur-lg'
              }`}
            />

            <button
              onClick={() => {
                // Only mark manual pause if user stops mic with no spoken transcript;
                // if user spoke a command and tapped "Analyze", keep auto-resume active after JARVIS answers!
                manualPauseRef.current = isRecording && !transcriptText.trim();
                onToggleListening();
              }}
              className={`relative w-18 h-18 rounded-full flex flex-col items-center justify-center text-white transition-all duration-200 cursor-pointer ${
                isRecording
                  ? 'bg-gradient-to-tr from-rose-500 via-pink-600 to-rose-700 shadow-[0_0_36px_rgba(244,63,94,0.85)] scale-105'
                  : 'liquid-send-btn scale-100 hover:scale-105'
              }`}
              title={isRecording ? 'Tap to Stop & Analyze' : 'Tap to Speak'}
              aria-label="Toggle Voice Recording"
            >
              {isRecording ? (
                <>
                  <StopCircle className="w-7 h-7 text-white" />
                  <span className="text-[9px] font-semibold mt-0.5 tracking-tight">
                    Analyze
                  </span>
                </>
              ) : (
                <Mic className="w-7 h-7 text-white" />
              )}
            </button>
          </div>

          {/* Submit / Send Button */}
          <button
            onClick={() => handleSendPrompt()}
            className={`w-12 h-12 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-cyan-400 hover:text-white' : 'text-sky-600 hover:text-sky-800'
            }`}
            title="Send to Jarvis"
            aria-label="Submit Command"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </footer>
    </div>
  );
};
