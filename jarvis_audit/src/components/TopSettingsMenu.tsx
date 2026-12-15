import React, { useState, useEffect } from 'react';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager, ThemeMode } from '../modules/ThemeManager';
import { JarvisAvatar } from './AIFaceHero';
import { LiquidAmbientBackground } from '../utils/liquidGlass';
import {
  X,
  MessageSquare,
  ShieldCheck,
  Smartphone,
  HelpCircle,
  Lock,
  Phone,
  Music,
  ChevronRight,
  Sun,
  Moon,
  Monitor,
  Download,
  Volume2,
  VolumeX,
  Zap,
  Activity,
  User,
  Brain,
  Images,
  Sparkles,
  Mic,
} from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
import { CustomEmailUser, authManager } from '../modules/AuthManager';
import { SettingsTabType } from './SettingsModal';

interface TopSettingsMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings: (tab?: SettingsTabType) => void;
  onOpenChatHistory: () => void;
  onOpenInstalledApps: () => void;
  onOpenPermissions: () => void;
  onOpenApkModal: () => void;
  onOpenHelp: () => void;
  onOpenAccount: () => void;
  onOpenStandbyHUD: () => void;
  onOpenCallHUD: () => void;
  onOpenMusicPlayer: () => void;
  onOpenGallery?: () => void;
  onOpenMissionControl?: () => void;
  onOpenAutomations?: () => void;
  onOpenVault?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenPrivacy?: () => void;
  onOpenLiveCaptions?: () => void;
  currentUser: FirebaseUser | CustomEmailUser | null;
  userName: string;
  wakeWordEnabled: boolean;
  historyCount: number;
  autoSpeakEnabled?: boolean;
  onToggleAutoSpeak?: () => void;
}

export const TopSettingsMenu: React.FC<TopSettingsMenuProps> = ({
  isOpen,
  onClose,
  onOpenSettings,
  onOpenChatHistory,
  onOpenInstalledApps,
  onOpenPermissions,
  onOpenApkModal,
  onOpenHelp,
  onOpenAccount,
  onOpenStandbyHUD,
  onOpenCallHUD,
  onOpenMusicPlayer,
  onOpenGallery,
  onOpenMissionControl,
  onOpenAutomations,
  onOpenVault,
  onOpenDiagnostics,
  onOpenPrivacy,
  onOpenLiveCaptions,
  currentUser,
  userName,
  wakeWordEnabled,
  historyCount,
  autoSpeakEnabled = true,
  onToggleAutoSpeak,
}) => {
  const [themeMode, setThemeMode] = useState<ThemeMode>(themeManager.getMode());
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());

  useEffect(() => {
    return themeManager.subscribe((resolved, mode) => {
      setIsDark(resolved === 'dark');
      setThemeMode(mode);
    });
  }, []);

  if (!isOpen) return null;

  const handleAction = (cb: () => void) => {
    soundEffects.play('click');
    onClose();
    cb();
  };

  const handleSetTheme = (mode: ThemeMode) => {
    soundEffects.play('confirm');
    themeManager.setThemeMode(mode);
  };

  const displayName =
    currentUser?.displayName || (userName && userName.trim() ? userName : 'Mohit');

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-300' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-cyan-400' : 'text-blue-600';

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/90' : 'bg-slate-900/20'
      } backdrop-blur-md`}
    >
      <div className="flex-1" onClick={onClose} />

      <div
        className={`w-full max-w-sm sm:max-w-md h-full flex flex-col liquid-glass-elevated border-l animate-slide-in-right relative overflow-hidden ${
          isDark ? 'text-white border-white/12 bg-black' : 'text-slate-900 border-white/80'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="drawer" />

        <div
          className={`relative z-10 px-5 py-4 border-b flex items-center justify-between shrink-0 liquid-glass-subtle ${
            isDark ? 'border-white/12 bg-black' : 'border-white/70'
          }`}
        >
          <div className="flex items-center gap-3">
            <JarvisAvatar size="sm" />
            <div>
              <h2 className={`text-sm font-semibold tracking-tight ${textPrimary}`}>
                System Menu
              </h2>
              <p className={`text-[11px] ${textMuted}`}>
                J.A.R.V.I.S. Control & Navigation
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
            aria-label="Close system menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* 1. Liquid Glass Profile Card */}
          <div className="p-4 rounded-3xl liquid-glass flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full p-[1.5px] bg-gradient-to-tr from-blue-500 via-cyan-400 to-amber-400 shadow-[0_0_16px_rgba(37,99,235,0.35)] shrink-0">
                {currentUser?.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={displayName}
                    className="w-full h-full rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div
                    className={`w-full h-full rounded-full flex items-center justify-center font-semibold text-sm ${
                      isDark ? 'bg-black text-cyan-300 border border-cyan-500/30' : 'bg-white/80 text-blue-700'
                    }`}
                  >
                    {displayName[0]?.toUpperCase() || 'M'}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className={`text-sm font-semibold truncate ${textPrimary}`}>
                  {displayName}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                    UID: {authManager.getCustomUid()}
                  </span>
                </div>
              </div>
            </div>

            <button
              onClick={() => handleAction(onOpenAccount)}
              className="px-3.5 py-2 rounded-full liquid-send-btn text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap"
            >
              {currentUser ? 'Account' : 'Sign In'}
            </button>
          </div>

          {/* 2. Liquid Glass Appearance Controls & Night Mode Toggle */}
          <div className="p-3.5 rounded-3xl liquid-glass space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div>
                <span className={`text-xs font-semibold block ${textPrimary}`}>
                  Night Mode Toggle
                </span>
                <span className={`text-[10px] block ${textMuted}`}>
                  {isDark ? 'ON: Midnight Dark Theme' : 'OFF: Light Lavender/White Liquid Glass'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('confirm');
                  themeManager.toggleNightMode();
                }}
                className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                  isDark ? 'bg-cyan-500 shadow-[0_0_10px_rgba(6,182,212,0.5)]' : 'bg-violet-500/30 border border-violet-400/50'
                }`}
                aria-label="Toggle Night Mode"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    isDark ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl liquid-glass-subtle">
              <button
                type="button"
                onClick={() => handleSetTheme('light')}
                className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                  themeMode === 'light'
                    ? 'liquid-send-btn text-white'
                    : isDark
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Lavender</span>
              </button>

              <button
                type="button"
                onClick={() => handleSetTheme('dark')}
                className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                  themeMode === 'dark'
                    ? 'liquid-send-btn text-white'
                    : isDark
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Night ON</span>
              </button>

              <button
                type="button"
                onClick={() => handleSetTheme('system')}
                className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                  themeMode === 'system'
                    ? 'liquid-send-btn text-white'
                    : isDark
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Auto</span>
              </button>
            </div>
          </div>

          {/* Automatic Speech & Voice Output Toggle */}
          <div className="p-3.5 rounded-3xl liquid-glass space-y-2">
            <div className="flex items-center justify-between px-1">
              <div className="min-w-0 pr-2">
                <span className={`text-xs font-semibold flex items-center gap-1.5 ${textPrimary}`}>
                  {autoSpeakEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Automatic Voice (Auto-Speak)</span>
                </span>
                <span className={`text-[10px] block ${textMuted}`}>
                  {autoSpeakEnabled
                    ? 'ON: JARVIS har jawab bol kar dega'
                    : 'OFF: Silent mode (sirf text response aayega)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('confirm');
                  onToggleAutoSpeak?.();
                }}
                className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer shrink-0 ${
                  autoSpeakEnabled
                    ? 'bg-cyan-500 shadow-[0_0_10px_rgba(6,182,212,0.5)]'
                    : isDark
                    ? 'bg-slate-800 border border-slate-700'
                    : 'bg-slate-300'
                }`}
                aria-label="Toggle Auto-Speak"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    autoSpeakEnabled ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* JARVIS Core Systems & Intelligence */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className={`text-xs font-semibold ${accentText}`}>
                JARVIS Core Systems & Intelligence
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleAction(() => onOpenMissionControl?.())}
                className="p-3 rounded-2xl liquid-glass text-left transition-all flex flex-col justify-between group cursor-pointer hover:border-cyan-400/55 min-h-[72px]"
              >
                <div className="flex items-center justify-between">
                  <Zap className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-cyan-600'}`} />
                  <ChevronRight className={`w-3.5 h-3.5 ${textMuted} group-hover:translate-x-0.5 transition-all`} />
                </div>
                <div>
                  <span className={`font-semibold text-xs block ${textPrimary}`}>Mission Control</span>
                  <span className={`text-[10px] block ${textMuted}`}>HUD & Phone Controls</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onOpenAutomations?.())}
                className="p-3 rounded-2xl liquid-glass text-left transition-all flex flex-col justify-between group cursor-pointer hover:border-emerald-400/55 min-h-[72px]"
              >
                <div className="flex items-center justify-between">
                  <Brain className={`w-4 h-4 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
                  <ChevronRight className={`w-3.5 h-3.5 ${textMuted} group-hover:translate-x-0.5 transition-all`} />
                </div>
                <div>
                  <span className={`font-semibold text-xs block ${textPrimary}`}>Automations</span>
                  <span className={`text-[10px] block ${textMuted}`}>Visual Routines & Blocks</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onOpenVault?.())}
                className="p-3 rounded-2xl liquid-glass text-left transition-all flex flex-col justify-between group cursor-pointer hover:border-amber-400/55 min-h-[72px]"
              >
                <div className="flex items-center justify-between">
                  <Sparkles className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-600'}`} />
                  <ChevronRight className={`w-3.5 h-3.5 ${textMuted} group-hover:translate-x-0.5 transition-all`} />
                </div>
                <div>
                  <span className={`font-semibold text-xs block ${textPrimary}`}>Knowledge Vault</span>
                  <span className={`text-[10px] block ${textMuted}`}>Notes, Expenses, Habits</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onOpenDiagnostics?.())}
                className="p-3 rounded-2xl liquid-glass text-left transition-all flex flex-col justify-between group cursor-pointer hover:border-sky-400/55 min-h-[72px]"
              >
                <div className="flex items-center justify-between">
                  <Activity className={`w-4 h-4 ${isDark ? 'text-sky-400' : 'text-sky-600'}`} />
                  <ChevronRight className={`w-3.5 h-3.5 ${textMuted} group-hover:translate-x-0.5 transition-all`} />
                </div>
                <div>
                  <span className={`font-semibold text-xs block ${textPrimary}`}>Diagnostics</span>
                  <span className={`text-[10px] block ${textMuted}`}>Mic, AI & System Test</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onOpenPrivacy?.())}
                className="p-3 rounded-2xl liquid-glass text-left transition-all flex flex-col justify-between group cursor-pointer hover:border-indigo-400/55 min-h-[72px]"
              >
                <div className="flex items-center justify-between">
                  <ShieldCheck className={`w-4 h-4 ${isDark ? 'text-indigo-400' : 'text-indigo-600'}`} />
                  <ChevronRight className={`w-3.5 h-3.5 ${textMuted} group-hover:translate-x-0.5 transition-all`} />
                </div>
                <div>
                  <span className={`font-semibold text-xs block ${textPrimary}`}>Privacy & Auditor</span>
                  <span className={`text-[10px] block ${textMuted}`}>Permissions & Memory</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onOpenLiveCaptions?.())}
                className="p-3 rounded-2xl liquid-glass text-left transition-all flex flex-col justify-between group cursor-pointer hover:border-purple-400/55 min-h-[72px]"
              >
                <div className="flex items-center justify-between">
                  <Mic className={`w-4 h-4 ${isDark ? 'text-purple-400' : 'text-purple-600'}`} />
                  <ChevronRight className={`w-3.5 h-3.5 ${textMuted} group-hover:translate-x-0.5 transition-all`} />
                </div>
                <div>
                  <span className={`font-semibold text-xs block ${textPrimary}`}>Voice Typing</span>
                  <span className={`text-[10px] block ${textMuted}`}>Hindi & English Speech</span>
                </div>
              </button>
            </div>
          </div>

          {/* 3. Settings Options */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className={`text-xs font-semibold ${accentText}`}>
                Settings Options (Alag-Alag Settings)
              </span>
              <button
                type="button"
                onClick={() => handleAction(() => onOpenSettings('menu'))}
                className={`text-[11px] font-medium underline cursor-pointer ${textSecondary}`}
              >
                All Settings
              </button>
            </div>

            <button
              onClick={() => handleAction(() => onOpenSettings('voice'))}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-cyan-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center shrink-0">
                  <Volume2 className={`w-4 h-4 ${isDark ? 'text-cyan-300' : 'text-cyan-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    1. Voice & Awaaz Settings
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Human voice change, speed, pitch & voice clone
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${accentText} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>

            <button
              onClick={() => handleAction(() => onOpenSettings('wakeup'))}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-amber-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0">
                  <Zap className={`w-4 h-4 ${isDark ? 'text-amber-300' : 'text-amber-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    2. Wake Word ("Hey Jarvis")
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Background wake word ON/OFF & Voice Match
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-600'} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>

            <button
              onClick={() => handleAction(() => onOpenSettings('permissions'))}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-emerald-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <ShieldCheck className={`w-4 h-4 ${isDark ? 'text-emerald-300' : 'text-emerald-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    3. App Permissions (ON / OFF)
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Mic, YouTube, WhatsApp, Instagram permissions
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${isDark ? 'text-emerald-400' : 'text-emerald-600'} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>

            <button
              onClick={() => handleAction(() => onOpenSettings('accessibility'))}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-indigo-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center shrink-0">
                  <Activity className={`w-4 h-4 ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    4. Accessibility & Automation
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Android screen automation & deep link settings
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${isDark ? 'text-indigo-400' : 'text-indigo-600'} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>

            <button
              onClick={() => handleAction(() => onOpenSettings('user'))}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-pink-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-pink-500/20 border border-pink-400/35 flex items-center justify-center shrink-0">
                  <User className={`w-4 h-4 ${isDark ? 'text-pink-300' : 'text-pink-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    5. Name, Language & Sound
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Change name ({userName}), Hindi/English & sound effects
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${isDark ? 'text-pink-400' : 'text-pink-600'} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>

            <button
              onClick={() => handleAction(() => onOpenSettings('memory'))}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-purple-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-400/35 flex items-center justify-center shrink-0">
                  <Brain className={`w-4 h-4 ${isDark ? 'text-purple-300' : 'text-purple-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    6. Memory, Reminders & Offline Status
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Saved memories, Android alarms & offline features
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${isDark ? 'text-purple-400' : 'text-purple-600'} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>

            <button
              onClick={() => handleAction(onOpenApkModal)}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-cyan-400/55"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center shrink-0">
                  <Download className={`w-4 h-4 ${isDark ? 'text-cyan-300' : 'text-cyan-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    Download Project ZIP & Android APK
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    Updated complete source ZIP + APK build instructions
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${accentText} group-hover:translate-x-0.5 transition-all shrink-0`} />
            </button>
          </div>

          {/* 4. Conversation History */}
          <div className="space-y-2.5 pt-1">
            <span className={`text-xs font-semibold px-1 block ${textSecondary}`}>
              Conversation History
            </span>

            <button
              onClick={() => handleAction(onOpenChatHistory)}
              className="w-full p-3.5 rounded-2xl liquid-glass text-left transition-all flex items-center justify-between group cursor-pointer hover:border-cyan-400/50"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-cyan-400/35 flex items-center justify-center shrink-0">
                  <MessageSquare className={`w-4 h-4 ${accentText}`} />
                </div>
                <div className="min-w-0">
                  <span className={`font-semibold text-xs sm:text-sm block truncate ${textPrimary}`}>
                    Conversation History
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    {historyCount} saved messages · Search & export
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 ${textMuted} group-hover:text-cyan-400 shrink-0`} />
            </button>
          </div>

          {/* 5. Quick Utilities 2x2 Grid */}
          <div className="pt-1">
            <p className={`text-xs font-semibold px-1 mb-2 ${textSecondary}`}>
              Quick Utilities
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => handleAction(onOpenStandbyHUD)}
                className="p-3 rounded-2xl liquid-glass text-left flex items-center gap-2.5 transition-all cursor-pointer hover:border-cyan-400/50"
              >
                <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
                  <Lock className={`w-4 h-4 ${accentText}`} />
                </div>
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block truncate ${textPrimary}`}>
                    Standby HUD
                  </span>
                  <span className={`text-[10px] block truncate ${textMuted}`}>
                    Always-on OLED
                  </span>
                </div>
              </button>

              <button
                onClick={() => handleAction(onOpenCallHUD)}
                className="p-3 rounded-2xl liquid-glass text-left flex items-center gap-2.5 transition-all cursor-pointer hover:border-cyan-400/50"
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
                  <Phone className={`w-4 h-4 ${isDark ? 'text-emerald-300' : 'text-emerald-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block truncate ${textPrimary}`}>
                    Phone Dialer
                  </span>
                  <span className={`text-[10px] block truncate ${textMuted}`}>
                    Real voice call
                  </span>
                </div>
              </button>

              <button
                onClick={() => handleAction(onOpenMusicPlayer)}
                className="p-3 rounded-2xl liquid-glass text-left flex items-center gap-2.5 transition-all cursor-pointer hover:border-cyan-400/50"
              >
                <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center shrink-0">
                  <Music className={`w-4 h-4 ${isDark ? 'text-purple-300' : 'text-purple-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block truncate ${textPrimary}`}>
                    Music Player
                  </span>
                  <span className={`text-[10px] block truncate ${textMuted}`}>
                    Offline audio
                  </span>
                </div>
              </button>

              <button
                onClick={() => onOpenGallery && handleAction(onOpenGallery)}
                className="p-3 rounded-2xl liquid-glass text-left flex items-center gap-2.5 transition-all cursor-pointer hover:border-cyan-400/50"
              >
                <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
                  <Images className={`w-4 h-4 ${accentText}`} />
                </div>
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block truncate ${textPrimary}`}>
                    Phone Gallery
                  </span>
                  <span className={`text-[10px] block truncate ${textMuted}`}>
                    Photos & Prices
                  </span>
                </div>
              </button>

              <button
                onClick={() => handleAction(onOpenHelp)}
                className="p-3 rounded-2xl liquid-glass text-left flex items-center gap-2.5 transition-all cursor-pointer hover:border-cyan-400/50"
              >
                <div className="w-8 h-8 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0">
                  <HelpCircle className={`w-4 h-4 ${isDark ? 'text-sky-300' : 'text-sky-600'}`} />
                </div>
                <div className="min-w-0">
                  <span className={`text-xs font-semibold block truncate ${textPrimary}`}>
                    Help Guide
                  </span>
                  <span className={`text-[10px] block truncate ${textMuted}`}>
                    Commands & FAQ
                  </span>
                </div>
              </button>
            </div>
          </div>
        </div>

        <div
          className={`relative z-10 px-5 py-3.5 border-t text-xs flex items-center justify-between shrink-0 liquid-glass-subtle ${
            isDark ? 'border-white/12 text-slate-300' : 'border-white/70 text-slate-700'
          }`}
        >
          <span className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                wakeWordEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400'
              }`}
            />
            <span>Wake Word · {wakeWordEnabled ? 'Active' : 'Standby'}</span>
          </span>
          <span className={`font-semibold ${accentText}`}>J.A.R.V.I.S. Liquid AI</span>
        </div>
      </div>
    </div>
  );
};
