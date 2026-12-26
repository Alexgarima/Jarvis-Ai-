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
      className={`group relative w-20 h-20 rounded-full flex items-center justify-center transition-all cursor-pointer border focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
        isListening
          ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.28)]'
          : isSpeaking
          ? 'bg-blue-500/20 border-sky-400/50 text-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.28)]'
          : isDark
          ? 'bg-[#0b152a] border-sky-400/20 hover:border-sky-400/45 text-sky-100'
          : 'bg-blue-50 border-blue-200 hover:border-blue-300 text-blue-700'
      }`}
      style={{ transform: `scale(${scale})` }}
      title="Start Voice Conversation"
      aria-label="Activate JARVIS Live Voice Mode"
    >
      {isThinking ? (
        <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
      ) : isSpeaking ? (
        <Volume2 className="w-7 h-7 text-cyan-400" />
      ) : (
        <Mic className={`w-7 h-7 ${isListening ? 'text-cyan-300' : 'text-sky-400'}`} />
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
      ? 'w-14 h-14'
      : 'w-9 h-9';

  return (
    <div
      onClick={onClick}
      className={`relative ${dims} rounded-full shrink-0 select-none ${
        onClick ? 'cursor-pointer transition-transform active:scale-95' : ''
      }`}
    >
      <div
        className={`w-full h-full rounded-full overflow-hidden border flex items-center justify-center bg-[#081228] transition-all ${
          isSpeaking
            ? 'border-cyan-400 ring-2 ring-cyan-400/40 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
            : 'border-sky-400/25'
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
          <span className="text-[11px] font-semibold tracking-tight text-sky-300">
            J
          </span>
        )}
      </div>
    </div>
  );
};
