import React, { useState, useEffect } from 'react';
import { Mic, Volume2, Loader2 } from 'lucide-react';
import { OrbState } from '../types/jarvis';
import { themeManager } from '../modules/ThemeManager';

import avatarFaceImg from '../assets/images/jarvis_ai_avatar_1791128337957.jpg';

interface AIFaceHeroProps {
  state: OrbState;
  audioLevel?: number;
  onClick?: () => void;
}

/**
 * Minimal Voice Trigger Emblem (kept backward-compatible for any external import)
 */
export const AIFaceHero: React.FC<AIFaceHeroProps> = ({
  state,
  audioLevel = 0,
  onClick,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  const isListening = state === 'listening';
  const isSpeaking = state === 'speaking';
  const isThinking = state === 'thinking';
  const scale = isListening || isSpeaking ? 1 + Math.min(0.05, audioLevel * 0.08) : 1;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative w-20 h-20 rounded-full flex items-center justify-center transition-all cursor-pointer border focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
        isListening
          ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
          : isSpeaking
          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
          : isDark
          ? 'bg-[#171717] border-white/10 hover:border-white/20 text-zinc-100'
          : 'bg-zinc-100 border-zinc-200 hover:border-zinc-300 text-zinc-800'
      }`}
      style={{ transform: `scale(${scale})` }}
      title="Start Voice Conversation"
      aria-label="Activate JARVIS Live Voice Mode"
    >
      {isThinking ? (
        <Loader2 className="w-7 h-7 animate-spin text-emerald-500" />
      ) : isSpeaking ? (
        <Volume2 className="w-7 h-7 text-emerald-500" />
      ) : (
        <Mic className={`w-7 h-7 ${isListening ? 'text-rose-500' : 'text-emerald-500'}`} />
      )}
    </button>
  );
};

interface JarvisAvatarProps {
  size?: 'sm' | 'md' | 'lg';
  isSpeaking?: boolean;
  onClick?: () => void;
}

/**
 * Clean Circular JARVIS Mark for Header, Chat Stream & Menus
 */
export const JarvisAvatar: React.FC<JarvisAvatarProps> = ({
  size = 'md',
  isSpeaking = false,
  onClick,
}) => {
  const [imgError, setImgError] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-7 h-7'
      : size === 'lg'
      ? 'w-12 h-12'
      : 'w-9 h-9';

  return (
    <div
      onClick={onClick}
      className={`relative ${dims} rounded-full shrink-0 select-none ${
        onClick ? 'cursor-pointer transition-transform active:scale-95' : ''
      }`}
    >
      <div
        className={`w-full h-full rounded-full overflow-hidden border flex items-center justify-center bg-[#171717] transition-all ${
          isSpeaking
            ? 'border-emerald-500 ring-2 ring-emerald-500/30'
            : 'border-white/12 dark:border-white/12'
        }`}
      >
        {!imgError ? (
          <img
            src={avatarFaceImg}
            alt="JARVIS"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-[11px] font-semibold tracking-tight text-emerald-400">
            J
          </span>
        )}
      </div>
    </div>
  );
};
