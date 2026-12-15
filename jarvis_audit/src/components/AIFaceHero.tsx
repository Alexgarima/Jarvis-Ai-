import React from 'react';
import { OrbState } from '../types/jarvis';

interface AIFaceHeroProps {
  state: OrbState;
  audioLevel?: number;
  onClick?: () => void;
}

/** Compact luminous JARVIS orb inspired by the supplied blue-glass reference. */
export const AIFaceHero: React.FC<AIFaceHeroProps> = ({ state, audioLevel = 0, onClick }) => {
  const active = state === 'listening' || state === 'speaking';
  const scale = active ? 1 + Math.min(0.08, audioLevel * 0.14) : 1;
  const status = state === 'listening' ? 'Listening...' : state === 'thinking' ? 'Thinking...' : state === 'speaking' ? 'Speaking...' : 'JARVIS is ready';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open JARVIS live voice assistant"
      title="Tap to talk with JARVIS"
      className="jarvis-orb-button group relative flex flex-col items-center justify-center focus:outline-none"
    >
      <span className={`jarvis-orb-aura ${active ? 'is-active' : ''} ${state === 'thinking' ? 'is-thinking' : ''}`} />
      <span className="jarvis-orb-shell" style={{ transform: `scale(${scale})` }}>
        <span className="jarvis-orb-core" />
        <span className="jarvis-orb-highlight" />
        <span className="jarvis-orb-spark jarvis-orb-spark-one" />
        <span className="jarvis-orb-spark jarvis-orb-spark-two" />
      </span>
      <span className="jarvis-orb-status"><i className={active ? 'active' : state === 'thinking' ? 'thinking' : ''} />{status}</span>
    </button>
  );
};

export const JarvisAvatar: React.FC<{ size?: 'sm' | 'md' | 'lg'; isSpeaking?: boolean; onClick?: () => void }> = ({ size = 'md', isSpeaking = false, onClick }) => (
  <button type="button" onClick={onClick} aria-label="JARVIS" className={`jarvis-mini-orb jarvis-mini-orb-${size} ${isSpeaking ? 'is-speaking' : ''}`}><span /></button>
);
