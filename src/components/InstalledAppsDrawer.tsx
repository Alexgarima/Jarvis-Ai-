import React, { useState, useEffect } from 'react';
import { appManager, ExtendedAppMetadata } from '../modules/AppManager';
import { visualGalleryManager } from '../modules/VisualGalleryManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';
import {
  X,
  Youtube,
  Instagram,
  MessageCircle,
  Compass,
  Calculator,
  Settings,
  Camera,
  Clock,
  Phone,
  MapPin,
  Play,
  Terminal,
  Download,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';

interface InstalledAppsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCommand: (cmd: string) => void;
  onOpenApkModal?: () => void;
}

export const InstalledAppsDrawer: React.FC<InstalledAppsDrawerProps> = ({
  isOpen,
  onClose,
  onSelectCommand,
  onOpenApkModal,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [apps, setApps] = useState<ExtendedAppMetadata[]>(() => appManager.getInstalledApps());
  const [searchFilter, setSearchFilter] = useState('');
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [indexedPhotoCount, setIndexedPhotoCount] = useState<number>(
    () => visualGalleryManager.getIndexedPhotos().length
  );

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      setIsDiscovering(true);
      const discovered = appManager.syncDynamicallyDiscoveredAndroidApps();
      setApps(discovered);
      setIndexedPhotoCount(visualGalleryManager.getIndexedPhotos().length);
      setIsDiscovering(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const filteredApps = apps.filter((app) => {
    const q = searchFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      app.name.toLowerCase().includes(q) ||
      app.packageName.toLowerCase().includes(q) ||
      app.category.toLowerCase().includes(q) ||
      (app.aliases || []).some((al) => al.toLowerCase().includes(q))
    );
  });

  const renderIcon = (name: string) => {
    switch (name) {
      case 'youtube':
        return <Youtube className="w-5 h-5 text-red-400" />;
      case 'instagram':
        return <Instagram className="w-5 h-5 text-pink-400" />;
      case 'message-circle':
        return <MessageCircle className="w-5 h-5 text-emerald-400" />;
      case 'compass':
        return <Compass className="w-5 h-5 text-blue-400" />;
      case 'calculator':
        return <Calculator className="w-5 h-5 text-amber-400" />;
      case 'settings':
        return <Settings className="w-5 h-5 text-slate-400" />;
      case 'camera':
        return <Camera className="w-5 h-5 text-purple-400" />;
      case 'clock':
        return <Clock className="w-5 h-5 text-emerald-400" />;
      case 'phone':
        return <Phone className="w-5 h-5 text-green-400" />;
      case 'map-pin':
        return <MapPin className="w-5 h-5 text-rose-400" />;
      default:
        return <Terminal className="w-5 h-5 text-emerald-400" />;
    }
  };

  const textPrimary = isDark ? 'text-white' : 'text-[#0f1f18]';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-end animate-fade-in font-sans select-none ${
        isDark ? 'bg-[#050b09]/88' : 'bg-slate-900/20'
      } backdrop-blur-sm`}
    >
      <div className="flex-1 h-full" onClick={onClose} />
      <div
        className={`w-full max-w-md h-full liquid-glass-elevated border-l flex flex-col animate-slide-in-right relative overflow-hidden ${
          isDark ? 'text-white border-emerald-500/15 bg-[#07110e]' : 'text-[#0f1f18] border-white/80'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="drawer" />

        {/* Header */}
        <div
          className={`relative z-10 px-5 py-4 border-b liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-emerald-500/15 bg-[#07110e]/95' : 'border-white/70'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-400">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <span className={`font-semibold text-sm block ${textPrimary}`}>
                Installed Apps & Intents
              </span>
              <span className={`text-xs block ${textMuted}`}>
                Android Automation Subsystems
              </span>
            </div>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="relative z-10 flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
          {/* Dynamic App Discovery & Search Toolbar */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="flex-1 relative">
                <Search className="w-3.5 h-3.5 text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder={`Search ${apps.length} discovered apps...`}
                  className={`w-full pl-8 pr-3 py-2 rounded-xl liquid-glass-subtle text-xs outline-none ${textPrimary}`}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setIsDiscovering(true);
                  const refreshed = appManager.syncDynamicallyDiscoveredAndroidApps();
                  setApps([...refreshed]);
                  setTimeout(() => setIsDiscovering(false), 300);
                }}
                className={`px-3 py-2 rounded-xl liquid-glass-subtle flex items-center gap-1.5 cursor-pointer ${textSecondary}`}
                title="Refresh Dynamic App Discovery"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isDiscovering ? 'animate-spin' : ''}`} />
                <span>Scan</span>
              </button>
            </div>

            {/* Visual Gallery Search Indexer Banner */}
            <div className="liquid-glass rounded-2xl p-3 flex items-center justify-between gap-2 border border-emerald-500/30">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className={`font-semibold text-xs ${textPrimary}`}>
                    Smart Gallery Visual Search
                  </span>
                </div>
                <p className={`text-[11px] truncate ${textMuted}`}>
                  {indexedPhotoCount > 0
                    ? `${indexedPhotoCount} photos indexed for AI content search`
                    : 'Index photos to search by sunglasses, car, selfie, etc.'}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  soundEffects.play('click');
                  const added = await visualGalleryManager.promptUserToSelectGalleryPhotos();
                  setIndexedPhotoCount(visualGalleryManager.getIndexedPhotos().length);
                  if (added.length > 0) {
                    onSelectCommand('Jarvis Gallery mein meri sunglasses wali photo dhoondo');
                    onClose();
                  }
                }}
                className="px-2.5 py-1.5 rounded-xl liquid-send-btn text-white text-[11px] font-semibold shrink-0 cursor-pointer"
              >
                + Index Photos
              </button>
            </div>
          </div>

          <p className={`text-xs leading-relaxed px-1 ${textMuted}`}>
            Tap any universal command below to test J.A.R.V.I.S. in-app actions, deep links, and verified execution.
          </p>

          <div className="space-y-3">
            {filteredApps.map((app) => (
              <div
                key={app.id}
                className="liquid-glass rounded-2xl p-4 space-y-2.5 transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2.5 rounded-xl liquid-glass-subtle shrink-0">
                      {renderIcon(app.icon)}
                    </div>
                    <div className="min-w-0">
                      <span className={`font-semibold text-sm block truncate ${textPrimary}`}>
                        {app.name}
                      </span>
                      <span className={`text-[11px] block truncate ${textMuted}`}>
                        {app.packageName} · {app.category}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Capability Profile Badges */}
                {app.supportedActions && app.supportedActions.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {app.supportedActions.slice(0, 5).map((cap) => (
                      <span
                        key={cap}
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/25 ${
                          isDark ? 'text-emerald-300' : 'text-emerald-800'
                        }`}
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                )}

                {/* Sample voice commands */}
                <div
                  className={`pt-2 border-t space-y-1.5 ${
                    isDark ? 'border-white/10' : 'border-slate-300/60'
                  }`}
                >
                  <div className="flex flex-col gap-1.5">
                    {app.sampleCommands.map((cmd, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          soundEffects.play('click');
                          onSelectCommand(cmd);
                          onClose();
                        }}
                        className={`text-left py-2 px-3 rounded-xl liquid-glass-subtle hover:border-emerald-400/50 text-xs transition-all flex items-center justify-between group cursor-pointer ${textSecondary}`}
                      >
                        <span className="truncate">&ldquo;{cmd}&rdquo;</span>
                        <Play className="w-3 h-3 text-emerald-400 opacity-70 group-hover:opacity-100 transition-opacity fill-current shrink-0 ml-2" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div
          className={`relative z-10 p-4 border-t liquid-glass-subtle shrink-0 space-y-2.5 ${
            isDark ? 'border-white/12' : 'border-white/70'
          }`}
        >
          {onOpenApkModal && (
            <button
              onClick={() => {
                soundEffects.play('click');
                onClose();
                onOpenApkModal();
              }}
              className="w-full py-2.5 px-4 rounded-2xl liquid-send-btn text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download Android APK & Setup Guide</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
