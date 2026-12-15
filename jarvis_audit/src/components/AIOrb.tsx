import React from 'react';
import { OrbState } from '../types/jarvis';
import { Mic, Volume2, Loader2, Sparkles } from 'lucide-react';

interface AIOrbProps {
  state: OrbState;
  audioLevel: number;
  onClick: () => void;
  variant?: 'home' | 'speaking';
}

export const AIOrb: React.FC<AIOrbProps> = ({
  state,
  audioLevel,
  onClick,
  variant = 'home',
}) => {
  const isSpeakingView = variant === 'speaking';

  const reactiveScale =
    state === 'listening'
      ? 1 + Math.min(0.32, audioLevel * 0.42)
      : state === 'speaking'
      ? 1.07
      : 1;

  const orbSizeClass = isSpeakingView
    ? 'w-52 h-52 sm:w-60 sm:h-60'
    : 'w-48 h-48 sm:w-56 sm:h-56';

  return (
    <div
      className="relative flex flex-col items-center justify-center select-none my-2 cursor-pointer group"
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label="Activate JARVIS Voice Input"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          onClick();
        }
      }}
    >
      {/* Ambient Deep Electric Blue & Cyan Glow */}
      <div
        className={`absolute rounded-full transition-all duration-500 pointer-events-none ${
          state === 'listening'
            ? 'w-72 h-72 bg-gradient-to-tr from-blue-600/45 via-cyan-400/35 to-amber-500/25 blur-3xl scale-110'
            : state === 'speaking'
            ? 'w-72 h-72 bg-gradient-to-tr from-cyan-500/45 via-blue-600/40 to-indigo-600/35 blur-3xl scale-110'
            : state === 'thinking'
            ? 'w-68 h-68 bg-gradient-to-tr from-indigo-600/40 via-blue-500/35 to-cyan-400/30 blur-3xl scale-105'
            : 'w-64 h-64 bg-gradient-to-tr from-blue-600/25 via-cyan-500/20 to-indigo-900/25 blur-3xl scale-100'
        }`}
      />

      {/* Main 3D Liquid Glass Sphere */}
      <div className={`relative ${orbSizeClass} flex items-center justify-center animate-liquid-float`}>
        <div
          className="absolute inset-0 rounded-full transition-transform duration-200 ease-out"
          style={{
            transform: `scale(${reactiveScale})`,
            boxShadow:
              state === 'listening'
                ? '0 0 65px rgba(37, 99, 235, 0.75), inset 0 0 45px rgba(6, 182, 212, 0.65)'
                : state === 'thinking'
                ? '0 0 55px rgba(59, 130, 246, 0.65), inset 0 0 40px rgba(99, 102, 241, 0.55)'
                : '0 0 45px rgba(37, 99, 235, 0.5), inset 0 0 35px rgba(6, 182, 212, 0.45)',
          }}
        >
          {/* Multi-layered Electric Blue & Cyan Liquid Plasma */}
          <div
            className={`w-full h-full rounded-full overflow-hidden relative shadow-2xl ${
              state === 'listening'
                ? 'animate-[spin_5s_linear_infinite]'
                : state === 'thinking'
                ? 'animate-[spin_3s_linear_infinite]'
                : 'animate-[spin_14s_linear_infinite]'
            }`}
            style={{
              background:
                'conic-gradient(from 180deg at 50% 50%, #00d2ff 0deg, #2546ff 75deg, #091540 140deg, #1d4ed8 210deg, #f59e0b 275deg, #00d2ff 360deg)',
              filter: 'blur(2px) contrast(1.25) saturate(1.35)',
            }}
          >
            {/* Specular Glass Highlight Core */}
            <div
              className="absolute inset-2 rounded-full"
              style={{
                background:
                  'radial-gradient(circle at 35% 28%, rgba(255, 255, 255, 0.92) 0%, rgba(56, 189, 248, 0.75) 28%, rgba(37, 70, 255, 0.75) 62%, rgba(5, 10, 28, 0.95) 100%)',
                mixBlendMode: 'screen',
              }}
            />

            {/* Deep Midnight Inner Refraction */}
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  'radial-gradient(circle at 65% 72%, rgba(3, 6, 20, 0.92) 0%, rgba(29, 78, 216, 0.4) 48%, transparent 76%)',
              }}
            />
          </div>

          {/* Liquid Glass Specular Rim Reflections */}
          <div className="absolute top-4 left-7 w-16 h-7 rounded-full bg-white/45 blur-[2px] transform -rotate-40 pointer-events-none" />
          <div className="absolute bottom-5 right-8 w-14 h-5 rounded-full bg-cyan-300/35 blur-[2px] transform rotate-30 pointer-events-none" />

          {/* Ripple Ring when Listening or Thinking */}
          {(state === 'listening' || state === 'thinking') && (
            <div
              className="absolute -inset-3 rounded-full border border-cyan-400/50 animate-ping pointer-events-none"
              style={{ animationDuration: state === 'thinking' ? '1.8s' : '2.4s' }}
            />
          )}

          {/* Crisp Glass Rim */}
          <div className="absolute inset-0.5 rounded-full border border-white/25 pointer-events-none" />
        </div>

        {/* Center State Icon */}
        <div className="absolute z-10 flex flex-col items-center justify-center text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] pointer-events-none transition-transform group-hover:scale-105">
          {state === 'thinking' ? (
            <div className="flex flex-col items-center gap-1">
              <Loader2 className="w-10 h-10 text-white animate-spin" />
              <span className="text-[11px] font-medium tracking-wide text-cyan-200">
                Processing
              </span>
            </div>
          ) : state === 'speaking' ? (
            <div className="flex flex-col items-center gap-1">
              <Volume2 className="w-10 h-10 text-white animate-pulse" />
              <span className="text-[11px] font-medium tracking-wide text-cyan-200">
                Speaking
              </span>
            </div>
          ) : state === 'listening' ? (
            <div className="flex flex-col items-center gap-1">
              <Mic className="w-10 h-10 text-white animate-bounce" />
              <span className="text-[11px] font-medium tracking-wide text-cyan-200">
                Listening
              </span>
            </div>
          ) : (
            <Sparkles className="w-9 h-9 text-white/95 group-hover:scale-110 transition-transform" />
          )}
        </div>
      </div>
    </div>
  );
};
