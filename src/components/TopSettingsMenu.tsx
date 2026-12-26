import React, { useState, useEffect } from 'react';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { JarvisAvatar } from './AIFaceHero';
import {
  X,
  MessageSquare,
  Phone,
  PhoneIncoming,
  Music,
  ChevronRight,
  ChevronDown,
  Volume2,
  VolumeX,
  Zap,
  Brain,
  Images,
  Sparkles,
  Mic,
  Camera,
  FileText,
  Grid,
  Settings,
  Download,
  Package,
  Terminal,
  Layers,
  Wand2,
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
  onOpenCallAssistant?: () => void;
  onOpenMusicPlayer: () => void;
  onOpenGallery?: () => void;
  onOpenMissionControl?: () => void;
  onOpenAutomations?: () => void;
  onOpenVault?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenPrivacy?: () => void;
  onOpenLiveCaptions?: () => void;
  onOpenSelfEvolution?: (tab?: 'features' | 'heal') => void;
  onOpenApkStudio?: () => void;
  onOpenTerminal?: () => void;
  onOpenAstrologer?: () => void;
  onAttachPhoto?: () => void;
  onOpenPhotoEditor?: () => void;
  onUploadDocument?: () => void;
  currentUser: FirebaseUser | CustomEmailUser | null;
  userName: string;
  wakeWordEnabled: boolean;
  historyCount: number;
  autoSpeakEnabled?: boolean;
  onToggleAutoSpeak?: () => void;
  backgroundLiveListeningEnabled?: boolean;
  onToggleBackgroundLiveListening?: () => void;
  floatingOrbEnabled?: boolean;
  onToggleFloatingOrb?: () => void;
  autoResearchEnabled?: boolean;
  onToggleAutoResearch?: () => void;
}

export const TopSettingsMenu: React.FC<TopSettingsMenuProps> = ({
  isOpen,
  onClose,
  onOpenSettings,
  onOpenChatHistory,
  onOpenInstalledApps,
  onOpenApkModal,
  onOpenApkStudio,
  onOpenTerminal,
  onOpenAstrologer,
  onOpenAccount,
  onOpenCallHUD,
  onOpenCallAssistant,
  onOpenMusicPlayer,
  onOpenGallery,
  onOpenMissionControl,
  onOpenAutomations,
  onOpenVault,
  onOpenLiveCaptions,
  onAttachPhoto,
  onOpenPhotoEditor,
  onUploadDocument,
  currentUser,
  userName,
  historyCount,
  autoSpeakEnabled = true,
  onToggleAutoSpeak,
  backgroundLiveListeningEnabled = true,
  onToggleBackgroundLiveListening,
  floatingOrbEnabled = true,
  onToggleFloatingOrb,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [toolsExpanded, setToolsExpanded] = useState(false);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  if (!isOpen) return null;

  const handleAction = (cb?: () => void) => {
    if (!cb) return;
    soundEffects.play('click');
    onClose();
    cb();
  };

  const displayName =
    currentUser?.displayName || (userName && userName.trim() ? userName : 'Mohit');

  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-300' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const rowHover = isDark ? 'hover:bg-sky-400/10' : 'hover:bg-blue-50';
  const borderSubtle = isDark ? 'border-sky-400/14' : 'border-blue-100';

  const secondaryTools = [
    ...(onOpenApkStudio
      ? [{ label: 'APK Mod Studio (No-Root)', icon: Package, onClick: onOpenApkStudio }]
      : []),
    { label: 'Download JARVIS APK', icon: Download, onClick: onOpenApkModal },
    { label: 'Installed Apps', icon: Grid, onClick: onOpenInstalledApps },
    { label: 'Phone Dialer', icon: Phone, onClick: onOpenCallHUD },
    ...(onOpenCallAssistant
      ? [{ label: 'AI Call Assistant', icon: PhoneIncoming, onClick: onOpenCallAssistant }]
      : []),
    { label: 'Offline Music', icon: Music, onClick: onOpenMusicPlayer },
    ...(onOpenGallery ? [{ label: 'Phone Gallery', icon: Images, onClick: onOpenGallery }] : []),
    ...(onOpenLiveCaptions
      ? [{ label: 'Voice Typing', icon: Mic, onClick: onOpenLiveCaptions }]
      : []),
    ...(onOpenVault ? [{ label: 'Knowledge Vault', icon: Sparkles, onClick: onOpenVault }] : []),
    ...(onOpenAutomations
      ? [{ label: 'Automations', icon: Brain, onClick: onOpenAutomations }]
      : []),
    ...(onOpenMissionControl
      ? [{ label: 'Mission Control', icon: Zap, onClick: onOpenMissionControl }]
      : []),
  ];

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-start animate-fade-in font-sans select-none backdrop-blur-sm ${
        isDark ? 'bg-[#020612]/72' : 'bg-slate-900/25'
      }`}
    >
      <div
        className={`w-[82vw] max-w-[320px] h-full flex flex-col border-r relative overflow-hidden pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-xl ${
          isDark
            ? 'bg-[#060f22]/96 text-slate-100 border-sky-400/15 shadow-[16px_0_48px_rgba(2,6,23,0.65)]'
            : 'bg-white/98 text-slate-900 border-blue-100 shadow-xl'
        }`}
      >
        {/* Minimal Drawer Header */}
        <div
          className={`px-4 h-14 border-b flex items-center justify-between shrink-0 ${borderSubtle}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <JarvisAvatar size="sm" />
            <span className={`text-[15px] font-semibold tracking-tight truncate ${textPrimary}`}>
              JARVIS
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-10 h-10 -mr-1 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${rowHover} ${textMuted}`}
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Essential Menu Body */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {/* Primary Actions */}
          <div className="space-y-0.5">
            {onOpenTerminal && (
              <button
                type="button"
                onClick={() => handleAction(onOpenTerminal)}
                className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Terminal className="w-[18px] h-[18px] shrink-0 text-sky-400" />
                  <div className="min-w-0">
                    <span className={`text-sm font-medium block truncate ${textPrimary}`}>
                      JARVIS Terminal
                    </span>
                    <span className={`text-[11px] block truncate ${textMuted}`}>
                      Workspace, device &amp; APK shell
                    </span>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
              </button>
            )}

            {onOpenAstrologer && (
              <button
                type="button"
                onClick={() => handleAction(onOpenAstrologer)}
                className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Sparkles className="w-[18px] h-[18px] shrink-0 text-amber-400" />
                  <div className="min-w-0">
                    <span className={`text-sm font-medium block truncate ${textPrimary}`}>
                      Kundli &amp; Astrologer
                    </span>
                    <span className={`text-[11px] block truncate ${textMuted}`}>
                      Vedic Kundli, Mahadasha &amp; Future
                    </span>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => handleAction(onOpenChatHistory)}
              className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${rowHover}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <MessageSquare className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                <div className="min-w-0">
                  <span className={`text-sm font-medium block truncate ${textPrimary}`}>
                    Chat History
                  </span>
                  <span className={`text-[11px] block truncate ${textMuted}`}>
                    {historyCount} messages
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
            </button>

            {onAttachPhoto && (
              <button
                type="button"
                onClick={() => handleAction(onAttachPhoto)}
                className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <Camera className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                <span className={`text-sm font-medium truncate ${textPrimary}`}>
                  Attach Photo
                </span>
              </button>
            )}

            {onOpenPhotoEditor && (
              <button
                type="button"
                onClick={() => handleAction(onOpenPhotoEditor)}
                className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Wand2 className="w-[18px] h-[18px] shrink-0 text-cyan-400" />
                  <div className="min-w-0">
                    <span className={`text-sm font-medium block truncate ${textPrimary}`}>
                      Photo Editor Studio
                    </span>
                    <span className={`text-[11px] block truncate ${textMuted}`}>
                      Offline filters, crop, text &amp; draw
                    </span>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
              </button>
            )}

            {onUploadDocument && (
              <button
                type="button"
                onClick={() => handleAction(onUploadDocument)}
                className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <FileText className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                <span className={`text-sm font-medium truncate ${textPrimary}`}>
                  Read PDF / Document
                </span>
              </button>
            )}
          </div>

          {/* Quick Audio & Background Live Toggles */}
          {(onToggleAutoSpeak || onToggleBackgroundLiveListening) && (
            <div className={`border-t pt-3 space-y-1 ${borderSubtle}`}>
              {onToggleAutoSpeak && (
                <div className="min-h-[44px] px-3 py-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {autoSpeakEnabled ? (
                      <Volume2 className="w-[18px] h-[18px] text-sky-400 shrink-0" />
                    ) : (
                      <VolumeX className={`w-[18px] h-[18px] shrink-0 ${textMuted}`} />
                    )}
                    <span className={`text-sm font-medium truncate ${textPrimary}`}>
                      Auto-Speak
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSpeakEnabled}
                    aria-label="Toggle Auto-Speak"
                    onClick={() => {
                      soundEffects.play('confirm');
                      onToggleAutoSpeak();
                    }}
                    className={`w-11 h-6 rounded-full transition-all relative p-0.5 cursor-pointer shrink-0 ${
                      autoSpeakEnabled
                        ? 'bg-gradient-to-r from-blue-600 to-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.35)]'
                        : isDark
                        ? 'bg-slate-700'
                        : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        autoSpeakEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}

              {onToggleBackgroundLiveListening && (
                <div className="min-h-[44px] px-3 py-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Mic
                      className={`w-[18px] h-[18px] shrink-0 ${
                        backgroundLiveListeningEnabled ? 'text-sky-400' : textMuted
                      }`}
                    />
                    <div className="min-w-0">
                      <span className={`text-sm font-medium block truncate ${textPrimary}`}>
                        Background Live
                      </span>
                      <span className={`text-[10px] block truncate ${textMuted}`}>
                        {backgroundLiveListeningEnabled
                          ? 'Active when minimized'
                          : 'Pauses when minimized'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={backgroundLiveListeningEnabled}
                    aria-label="Toggle Background Live Listening"
                    onClick={() => {
                      soundEffects.play('confirm');
                      onToggleBackgroundLiveListening();
                    }}
                    className={`w-11 h-6 rounded-full transition-all relative p-0.5 cursor-pointer shrink-0 ${
                      backgroundLiveListeningEnabled
                        ? 'bg-gradient-to-r from-blue-600 to-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.35)]'
                        : isDark
                        ? 'bg-slate-700'
                        : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        backgroundLiveListeningEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}

              {onToggleFloatingOrb && (
                <div className="min-h-[44px] px-3 py-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Layers
                      className={`w-[18px] h-[18px] shrink-0 ${
                        floatingOrbEnabled ? 'text-sky-400' : textMuted
                      }`}
                    />
                    <div className="min-w-0">
                      <span className={`text-sm font-medium block truncate ${textPrimary}`}>
                        Background Live Orb
                      </span>
                      <span className={`text-[10px] block truncate ${textMuted}`}>
                        {floatingOrbEnabled
                          ? 'Floating orb over apps ON'
                          : 'Floating orb hidden'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={floatingOrbEnabled}
                    aria-label="Toggle Background Live Orb"
                    onClick={() => {
                      soundEffects.play('confirm');
                      onToggleFloatingOrb();
                    }}
                    className={`w-11 h-6 rounded-full transition-all relative p-0.5 cursor-pointer shrink-0 ${
                      floatingOrbEnabled
                        ? 'bg-gradient-to-r from-blue-600 to-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.35)]'
                        : isDark
                        ? 'bg-slate-700'
                        : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        floatingOrbEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Collapsible Tools Drawer (hidden by default for minimal look) */}
          <div className={`border-t pt-3 ${borderSubtle}`}>
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setToolsExpanded((prev) => !prev);
              }}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-left transition-colors cursor-pointer ${rowHover}`}
            >
              <span className={`text-xs font-medium uppercase tracking-wider ${textMuted}`}>
                Tools
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${textMuted} ${
                  toolsExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>

            {toolsExpanded && (
              <div className="mt-1 space-y-0.5">
                {secondaryTools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.label}
                      type="button"
                      onClick={() => handleAction(tool.onClick)}
                      className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${textMuted}`} />
                      <span className={`text-[13px] font-medium truncate ${textSecondary}`}>
                        {tool.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Clean Bottom Account & Settings Footer */}
        <div
          className={`p-3 border-t space-y-1 shrink-0 ${borderSubtle} ${
            isDark ? 'bg-[#050c1d]/95' : 'bg-white'
          }`}
        >
          <button
            type="button"
            onClick={() => handleAction(onOpenAccount)}
            className={`w-full min-h-[48px] px-2.5 py-2 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${rowHover}`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 overflow-hidden border ${
                  isDark
                    ? 'bg-sky-500/18 border-sky-400/25 text-sky-200'
                    : 'bg-blue-100 border-blue-200 text-blue-800'
                }`}
              >
                {currentUser?.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={displayName}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  displayName[0]?.toUpperCase() || 'M'
                )}
              </div>
              <div className="min-w-0">
                <p className={`text-sm font-medium truncate ${textPrimary}`}>{displayName}</p>
                <p className={`text-[11px] truncate ${textMuted}`}>
                  {currentUser ? 'Account' : `UID: ${authManager.getCustomUid()}`}
                </p>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
          </button>

          <button
            type="button"
            onClick={() => handleAction(() => onOpenSettings('menu'))}
            className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${rowHover}`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Settings className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
              <span className={`text-sm font-medium truncate ${textPrimary}`}>Settings</span>
            </div>
            <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
          </button>
        </div>
      </div>

      <div className="flex-1" onClick={onClose} aria-hidden="true" />
    </div>
  );
};
