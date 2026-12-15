import React from 'react';
import { Menu, Search, Square, SquarePen, Terminal, Volume2, VolumeX } from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';

interface HUDHeaderProps {
  onOpenApps: () => void;
  onClearHistory: () => void;
  voiceName: string;
  accessibilityActive: boolean;
  isDark?: boolean;
  hasMessages?: boolean;
  isSearchOpen?: boolean;
  onToggleSearch?: () => void;
  onOpenMenu?: () => void;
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
  hasMessages = false,
  isSearchOpen = false,
  onToggleSearch,
  onOpenMenu,
  onNewChat,
  onOpenTerminal,
  autoSpeakEnabled = true,
  isSpeakingVoice = false,
  onToggleAutoSpeak,
  onStopSpeaking,
}) => {
  return (
    <header
      className={`w-full h-14 px-2.5 sm:px-4 flex items-center justify-between gap-2 select-none z-30 border-b transition-colors ${
        isDark
          ? 'bg-[#0d0d0d]/95 border-white/[0.07] text-zinc-100'
          : 'bg-white/95 border-zinc-200/80 text-zinc-900'
      }`}
    >
      {/* Left: Menu Trigger + Subtle Brand */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        {onOpenMenu && (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onOpenMenu();
            }}
            className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isDark
                ? 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
                : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100'
            }`}
            title="Open Menu"
            aria-label="Open JARVIS Menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}

        <span
          className={`text-[15px] font-semibold tracking-tight truncate px-1 ${
            isDark ? 'text-zinc-100' : 'text-zinc-900'
          }`}
        >
          JARVIS
        </span>
      </div>

      {/* Right: Stop Speaking (when active) + Voice Reply Toggle + Search Chat + New Chat */}
      <div className="flex items-center gap-1 shrink-0">
        {isSpeakingVoice && onStopSpeaking && (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onStopSpeaking();
            }}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              isDark
                ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                : 'bg-rose-50 text-rose-600 hover:bg-rose-100'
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
            className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              autoSpeakEnabled
                ? isDark
                  ? 'text-emerald-400 hover:bg-white/[0.06]'
                  : 'text-emerald-600 hover:bg-zinc-100'
                : isDark
                ? 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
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
            className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isSearchOpen
                ? 'bg-[#10a37f]/15 text-[#10a37f]'
                : isDark
                ? 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
                : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100'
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
            className={`min-w-[44px] min-h-[44px] sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isDark
                ? 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10'
                : 'text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50'
            }`}
            title="Open JARVIS Terminal"
            aria-label="Open JARVIS Terminal"
          >
            <Terminal className="w-[18px] h-[18px] shrink-0" />
            <span className="hidden sm:inline">Terminal</span>
          </button>
        )}

        {onNewChat && (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onNewChat();
            }}
            className={`min-w-[44px] min-h-[44px] sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isDark
                ? hasMessages
                  ? 'text-zinc-200 hover:text-white hover:bg-white/[0.06]'
                  : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.04]'
                : hasMessages
                ? 'text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100'
                : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100'
            }`}
            title="New Chat"
            aria-label="Start New Chat"
          >
            <SquarePen className="w-[18px] h-[18px] shrink-0" />
            <span className="hidden sm:inline">New chat</span>
          </button>
        )}
      </div>
    </header>
  );
};

