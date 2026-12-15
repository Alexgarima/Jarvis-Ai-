import React, { useEffect, useState } from 'react';
import { OrbState } from '../types/jarvis';
import { Mic, Volume2, Loader2, Pause, Zap } from 'lucide-react';
import { themeManager } from '../modules/ThemeManager';

interface AIOrbProps {
  state: OrbState;
  audioLevel: number;
  onClick: () => void;
  variant?: 'home' | 'speaking';
}

const WAVE_BAR_MULTIPLIERS = [0.35, 0.6, 0.9, 1.0, 0.78, 0.95, 0.55, 0.4];

export const AIOrb: React.FC<AIOrbProps> = ({
  state,
  audioLevel,
  onClick,
  variant = 'speaking',
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [pulsePhase, setPulsePhase] = useState<number>(0);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  // Gentle speaking/thinking/executing wave cadence without heavy GPU blur filters
  useEffect(() => {
    if (state !== 'speaking' && state !== 'thinking' && state !== 'executing') return;
    const id = window.setInterval(() => {
      setPulsePhase((p) => (p + 1) % 100);
    }, 160);
    return () => clearInterval(id);
  }, [state]);

  const isListening = state === 'listening';
  const isSpeaking = state === 'speaking';
  const isThinking = state === 'thinking';
  const isExecuting = state === 'executing';
  const isPaused = state === 'paused';

  const outerScale = isListening
    ? 1 + Math.min(0.14, audioLevel * 0.22)
    : isSpeaking
    ? 1.04
    : isExecuting
    ? 1.02 + (pulsePhase % 2) * 0.015
    : 1;

  const sizeClass =
    variant === 'home' ? 'w-32 h-32' : 'w-40 h-40 sm:w-44 sm:h-44';

  const ringColor = isListening
    ? 'border-rose-500/45 bg-rose-500/10'
    : isSpeaking
    ? 'border-emerald-500/45 bg-emerald-500/10'
    : isThinking
    ? 'border-amber-500/40 bg-amber-500/10'
    : isExecuting
    ? 'border-blue-500/45 bg-blue-500/10'
    : isPaused
    ? 'border-rose-400/35 bg-rose-500/10'
    : isDark
    ? 'border-white/12 bg-[#171717]'
    : 'border-zinc-200 bg-zinc-100';

  const coreBg = isListening
    ? 'bg-rose-600 text-white'
    : isSpeaking
    ? 'bg-[#10a37f] text-white'
    : isExecuting
    ? 'bg-blue-600 text-white'
    : isPaused
    ? isDark
      ? 'bg-[#212121] text-rose-400'
      : 'bg-rose-50 text-rose-600 border border-rose-200'
    : isThinking
    ? isDark
      ? 'bg-[#212121] text-amber-400'
      : 'bg-zinc-200 text-amber-600'
    : isDark
    ? 'bg-[#212121] text-zinc-100'
    : 'bg-white text-zinc-800 border border-zinc-200 shadow-sm';

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label="Toggle Voice Assistant"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="relative flex flex-col items-center justify-center select-none cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-full p-4"
    >
      {/* Subtle Outer Acoustic Ring */}
      <div
        className={`relative ${sizeClass} rounded-full border flex items-center justify-center transition-transform duration-150 ease-out ${ringColor}`}
        style={{ transform: `scale(${outerScale})` }}
      >
        {/* Inner Clean Surface Circle */}
        <div
          className={`w-28 h-28 sm:w-32 sm:h-32 rounded-full flex flex-col items-center justify-center gap-2 transition-colors duration-200 ${coreBg}`}
        >
          {isListening || isSpeaking ? (
            <div className="flex items-center justify-center gap-1.5 h-10" aria-hidden="true">
              {WAVE_BAR_MULTIPLIERS.map((mult, idx) => {
                const waveScale = isListening
                  ? Math.max(0.22, Math.min(1, 0.25 + audioLevel * 1.4 * mult))
                  : Math.max(
                      0.26,
                      Math.min(
                        1,
                        0.35 +
                          0.55 *
                            Math.abs(Math.sin((pulsePhase + idx * 1.1) * 0.65)) *
                            mult
                      )
                    );
                return (
                  <span
                    key={idx}
                    className="w-1.5 h-9 rounded-full bg-white/95 origin-center transition-transform duration-150"
                    style={{ transform: `scaleY(${waveScale})` }}
                  />
                );
              })}
            </div>
          ) : isThinking ? (
            <Loader2 className="w-8 h-8 animate-spin" />
          ) : isExecuting ? (
            <Zap className="w-8 h-8 animate-pulse" />
          ) : isPaused ? (
            <Pause className="w-8 h-8" />
          ) : (
            <Mic className="w-8 h-8 transition-transform group-hover:scale-105" />
          )}

          <span className="text-[11px] font-medium tracking-wide opacity-90 flex items-center gap-1">
            {isListening ? (
              'Listening'
            ) : isSpeaking ? (
              <>
                <Volume2 className="w-3 h-3" />
                <span>Speaking</span>
              </>
            ) : isThinking ? (
              'Thinking'
            ) : isExecuting ? (
              'Executing'
            ) : isPaused ? (
              'Paused'
            ) : (
              'Tap to speak'
            )}
          </span>
        </div>
      </div>
    </div>
  );
};
