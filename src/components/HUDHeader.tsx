import React from 'react';
import {
  Menu,
  Search,
  Settings,
  Square,
  SquarePen,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { ConnectionModeState } from '../types/jarvis';

interface HUDHeaderProps {
  onOpenApps: () => void;
  onClearHistory: () => void;
  voiceName: string;
  accessibilityActive: boolean;
  isDark?: boolean;
  isOnline?: boolean;
  connectionState?: ConnectionModeState;
  isModelLoading?: boolean;
  onOpenOfflineMode?: () => void;
  hasMessages?: boolean;
  isSearchOpen?: boolean;
  onToggleSearch?: () => void;
  onOpenMenu?: () => void;
  onOpenSettings?: () => void;
  onNewChat?: () => void;
  onOpenTerminal?: () => void;
  onOpenHistory?: () => void;
  onOpenMissionControl?: () => void;
  onOpenLiveVoice?: () => void;
  autoSpeakEnabled?: boolean;
  isSpeakingVoice?: boolean;
  onToggleAutoSpeak?: () => void;
  onStopSpeaking?: () => void;
}

export const HUDHeader: React.FC<HUDHeaderProps> = ({
  isDark = true,
  isOnline = true,
  connectionState,
  isModelLoading = false,
  onOpenOfflineMode,
  hasMessages = false,
  isSearchOpen = false,
  onToggleSearch,
  onOpenMenu,
  onOpenSettings,
  onNewChat,
  onOpenTerminal,
  autoSpeakEnabled = true,
  isSpeakingVoice = false,
  onToggleAutoSpeak,
  onStopSpeaking,
}) => {
  return (
    <header
      className={`w-full pt-[env(safe-area-inset-top,0px)] px-2 sm:px-4 flex items-center justify-between gap-1.5 select-none z-30 border-b transition-colors backdrop-blur-md ${
        isDark
          ? 'bg-[#040916]/85 border-sky-400/12 text-slate-100'
          : 'bg-white/88 border-blue-100 text-slate-900'
      }`}
    >
      <div className="w-full h-14 flex items-center justify-between gap-1.5">
        {/* Left: Menu Trigger + JARVIS Wordmark + Subtle Real Online/Offline Indicator */}
        <div className="flex items-center gap-1.5 min-w-0">
          {onOpenMenu && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onOpenMenu();
              }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isDark
                  ? 'text-slate-300 hover:text-sky-200 hover:bg-sky-400/10'
                  : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50'
              }`}
              title="Open Menu"
              aria-label="Open JARVIS Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <div className="flex items-center gap-2 min-w-0 pl-0.5">
            <span
              className={`text-[15px] font-semibold tracking-[0.14em] uppercase truncate ${
                isDark ? 'text-slate-100' : 'text-slate-900'
              }`}
            >
              JARVIS
            </span>
            {(() => {
              const effState: ConnectionModeState =
                connectionState || (isOnline ? 'online' : 'offline');
              const label = isModelLoading
                ? 'Loading'
                : effState === 'switching'
                ? 'Switching'
                : effState === 'offline'
                ? 'Offline'
                : 'Online';
              const toneClass = isModelLoading
                ? isDark
                  ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200'
                  : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                : effState === 'switching'
                ? isDark
                  ? 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-800'
                : effState === 'online'
                ? isDark
                  ? 'bg-sky-500/10 border-sky-400/25 text-sky-300 hover:bg-sky-500/20'
                  : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                : isDark
                ? 'bg-slate-800/80 border-slate-600/40 text-slate-300 hover:bg-slate-700/80'
                : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200';
              const dotClass = isModelLoading
                ? 'bg-cyan-300 animate-pulse'
                : effState === 'switching'
                ? 'bg-amber-400 animate-pulse'
                : effState === 'online'
                ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.85)]'
                : 'bg-slate-400';

              if (onOpenOfflineMode) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      onOpenOfflineMode();
                    }}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 transition-colors cursor-pointer ${toneClass}`}
                    title="Open Offline AI & Local Model Manager"
                    aria-label={`AI mode: ${label}. Open Offline AI Manager`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
                    <span>{label}</span>
                  </button>
                );
              }
              return (
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${toneClass}`}
                  title={effState === 'online' ? 'Connected online' : 'Offline — local commands active'}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
                  <span>{label}</span>
                </span>
              );
            })()}
          </div>
        </div>

        {/* Right: Minimal Action Icons */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {isSpeakingVoice && onStopSpeaking && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onStopSpeaking();
              }}
              className={`min-h-[38px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors border ${
                isDark
                  ? 'bg-rose-500/15 border-rose-400/30 text-rose-300 hover:bg-rose-500/25'
                  : 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
              }`}
              title="Stop Speaking"
              aria-label="Stop Speaking"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </button>
          )}

          {onToggleAutoSpeak && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onToggleAutoSpeak();
              }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                autoSpeakEnabled
                  ? isDark
                    ? 'text-sky-400 hover:bg-sky-400/10'
                    : 'text-blue-600 hover:bg-blue-50'
                  : isDark
                  ? 'bg-amber-500/12 text-amber-300 hover:bg-amber-500/20'
                  : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
              }`}
              title={autoSpeakEnabled ? 'Voice Reply ON (Tap to Mute)' : 'Voice Muted (Tap to Unmute)'}
              aria-label={autoSpeakEnabled ? 'Mute Voice Replies' : 'Unmute Voice Replies'}
            >
              {autoSpeakEnabled ? (
                <Volume2 className="w-[18px] h-[18px]" />
              ) : (
                <VolumeX className="w-[18px] h-[18px]" />
              )}
            </button>
          )}

          {hasMessages && onToggleSearch && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onToggleSearch();
              }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isSearchOpen
                  ? isDark
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-blue-100 text-blue-700'
                  : isDark
                  ? 'text-slate-300 hover:text-sky-200 hover:bg-sky-400/10'
                  : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50'
              }`}
              title="Search in Chat"
              aria-label="Search in Chat"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>
          )}

          {onOpenTerminal && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onOpenTerminal();
              }}
              className={`min-w-[40px] h-10 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'text-cyan-300 hover:text-cyan-200 hover:bg-cyan-400/10'
                  : 'text-blue-700 hover:text-blue-800 hover:bg-blue-50'
              }`}
              title="Open JARVIS Terminal"
              aria-label="Open JARVIS Terminal"
            >
              <Terminal className="w-[18px] h-[18px] shrink-0" />
              <span className="hidden sm:inline">Terminal</span>
            </button>
          )}

          {onNewChat && hasMessages && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onNewChat();
              }}
              className={`min-w-[40px] h-10 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'text-slate-200 hover:text-white hover:bg-sky-400/10'
                  : 'text-slate-700 hover:text-slate-950 hover:bg-blue-50'
              }`}
              title="New Chat"
              aria-label="Start New Chat"
            >
              <SquarePen className="w-[18px] h-[18px] shrink-0" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          )}

          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onOpenSettings();
              }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isDark
                  ? 'text-slate-300 hover:text-sky-200 hover:bg-sky-400/10'
                  : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50'
              }`}
              title="Settings"
              aria-label="Open Settings"
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
