import React, { useState, useEffect } from 'react';
import { AppPermissionKey } from '../types/jarvis';
import { permissionManager } from '../modules/PermissionManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';
import {
  ShieldCheck,
  X,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  UserPlus,
  PlayCircle,
  Mic,
  Layers,
  Sparkles,
  Phone,
  Mail,
} from 'lucide-react';
import { authManager } from '../modules/AuthManager';

interface PermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPermissionChange: () => void;
}

export const PermissionsModal: React.FC<PermissionsModalProps> = ({
  isOpen,
  onClose,
  onPermissionChange,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setStatusMessage(null);
    const unsub = permissionManager.subscribe(() => {
      setTick((t) => t + 1);
      onPermissionChange();
    });
    const onResume = () => {
      setTick((t) => t + 1);
      onPermissionChange();
    };
    window.addEventListener('jarvis-native-resume', onResume);
    return () => {
      unsub();
      window.removeEventListener('jarvis-native-resume', onResume);
    };
  }, [isOpen, onPermissionChange]);

  if (!isOpen) return null;

  const permissions = permissionManager.getAll();

  const handleToggle = async (key: AppPermissionKey, currentVal: boolean) => {
    const nextVal = !currentVal;
    setStatusMessage(null);
    if (nextVal) {
      try {
        const w = typeof window !== 'undefined' ? (window as any) : {};
        if (key === 'microphone') {
          const res = await permissionManager.ensureMicrophonePermission();
          if (!res.granted) {
            setStatusMessage(
              res.message ||
                'Microphone permission was denied or unavailable. Please allow Microphone in Android App Settings.'
            );
            onPermissionChange();
            return;
          }
        } else if (key === 'contacts_call') {
          const cRes = await permissionManager.ensureContactsPermission();
          await permissionManager.ensureCallPermission();
          if (!cRes.granted) {
            setStatusMessage(
              cRes.message ||
                'Contacts permission was denied. Please allow Contacts in Android App Settings.'
            );
            permissionManager.setPermission(key, false);
            onPermissionChange();
            return;
          }
        } else if (key === 'sms_read') {
          const sRes = await permissionManager.ensureSmsPermission();
          if (!sRes.granted && sRes.isNativeAndroid) {
            setStatusMessage(
              sRes.message ||
                'SMS permission was denied or restricted by Android. Please allow SMS permission in Android App Settings.'
            );
            permissionManager.setPermission(key, false);
            onPermissionChange();
            return;
          }
        } else if (key === 'music_storage') {
          if (w.JarvisAndroid && typeof w.JarvisAndroid.requestMusicStoragePermission === 'function') {
            if (!w.JarvisAndroid.hasMusicStoragePermission?.()) {
              w.JarvisAndroid.requestMusicStoragePermission();
            }
          }
        } else if (key === 'accessibility_service') {
          if (w.JarvisAndroid && typeof w.JarvisAndroid.openAccessibilitySettings === 'function') {
            if (!w.JarvisAndroid.isAccessibilityServiceEnabled?.()) {
              w.JarvisAndroid.openAccessibilitySettings();
            }
          }
        } else if (key === 'overlay_display') {
          if (w.JarvisAndroid && typeof w.JarvisAndroid.openOverlaySettings === 'function') {
            if (!w.JarvisAndroid.hasOverlayPermission?.()) {
              w.JarvisAndroid.openOverlaySettings();
            }
          }
        } else if (key === 'gmail_access') {
          if (!authManager.getGmailAccessToken()) {
            await authManager.authorizeGmailOAuth();
          }
        }
      } catch (err: any) {
        console.warn(`Permission/OAuth prompt notice for ${key}:`, err);
        setStatusMessage(
          err?.message || `Could not enable ${key.replace('_', ' ')} permission. Please check App Settings.`
        );
      }
    }
    permissionManager.setPermission(key, nextVal);
    onPermissionChange();
  };

  const handleGrantAll = () => {
    permissions.forEach((p) => {
      permissionManager.setPermission(p.key, true);
    });
    soundEffects.play('complete');
    onPermissionChange();
  };

  const getIcon = (key: AppPermissionKey) => {
    switch (key) {
      case 'open_apps':
        return <ExternalLink className="w-5 h-5 text-cyan-400" />;
      case 'youtube_play':
        return <PlayCircle className="w-5 h-5 text-red-400" />;
      case 'whatsapp_messaging':
        return <MessageSquare className="w-5 h-5 text-emerald-400" />;
      case 'instagram_follow_msg':
        return <UserPlus className="w-5 h-5 text-pink-400" />;
      case 'music_storage':
        return <PlayCircle className="w-5 h-5 text-purple-400" />;
      case 'accessibility_service':
        return <ShieldCheck className="w-5 h-5 text-indigo-400" />;
      case 'microphone':
        return <Mic className="w-5 h-5 text-cyan-400" />;
      case 'overlay_display':
        return <Layers className="w-5 h-5 text-amber-400" />;
      case 'contacts_call':
        return <Phone className="w-5 h-5 text-emerald-400" />;
      case 'gmail_access':
        return <Mail className="w-5 h-5 text-rose-400" />;
      case 'sms_read':
        return <MessageSquare className="w-5 h-5 text-sky-400" />;
      default:
        return <Sparkles className="w-5 h-5 text-cyan-400" />;
    }
  };

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-300' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-cyan-300' : 'text-blue-600';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/90' : 'bg-slate-900/20'
      } backdrop-blur-sm`}
    >
      <div
        className={`w-full max-w-lg liquid-glass-elevated rounded-3xl flex flex-col overflow-hidden max-h-[90vh] relative ${
          isDark ? 'text-white border-white/12 bg-black' : 'text-slate-900 border-white/80'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header */}
        <div
          className={`relative z-10 px-6 py-4 border-b liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-white/12 bg-black' : 'border-white/70'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className={`font-semibold text-base ${textPrimary}`}>
                Permissions & Automation
              </h2>
              <p className={`text-xs ${textMuted}`}>
                Android System & Deep Automation Access
              </p>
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

        {/* Info Banner */}
        <div
          className={`relative z-10 px-6 py-3 border-b liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-white/10' : 'border-white/70'
          }`}
        >
          <div className={`flex items-center gap-2 text-xs ${textSecondary}`}>
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Non-Root Android Automation Ready</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                permissionManager.openNativeAppSettings();
              }}
              className="text-xs font-medium px-3 py-1.5 rounded-full liquid-circle-btn cursor-pointer"
            >
              App Settings
            </button>
            <button
              onClick={handleGrantAll}
              className="text-xs font-medium text-white liquid-send-btn px-3.5 py-1.5 rounded-full cursor-pointer"
            >
              Grant All
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="relative z-10 mx-5 mt-3 p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex items-start justify-between gap-2">
            <span className="leading-relaxed">{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 shrink-0 cursor-pointer"
            >
              OK
            </button>
          </div>
        )}

        {/* Permissions List */}
        <div className="relative z-10 p-5 overflow-y-auto space-y-3 flex-1">
          {permissions.map((perm) => (
            <div
              key={perm.key}
              className={`p-4 rounded-2xl liquid-glass transition-all ${
                perm.granted ? 'border-cyan-400/40' : 'opacity-80'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-2xl liquid-glass-subtle mt-0.5">
                    {getIcon(perm.key)}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className={`text-sm font-semibold ${textPrimary}`}>
                        {perm.title}
                      </h3>
                      <span
                        className={`text-[11px] font-medium ${
                          perm.granted ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        · {perm.granted ? 'Active' : 'Required'}
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      {perm.description}
                    </p>
                    <p className={`mt-2 text-[11px] ${accentText}`}>
                      {perm.requiredFor.join(' · ')}
                    </p>
                  </div>
                </div>

                {/* Toggle Switch */}
                <button
                  onClick={() => handleToggle(perm.key, perm.granted)}
                  className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 mt-1 ${
                    perm.granted ? 'bg-[#2546ff]' : 'bg-slate-600/70'
                  }`}
                  role="switch"
                  aria-checked={perm.granted}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform transform shadow-md ${
                      perm.granted ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div
          className={`relative z-10 px-6 py-4 border-t liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-white/12' : 'border-white/70'
          }`}
        >
          <span className={`text-xs tabular-nums ${textMuted}`}>
            {permissions.filter((p) => p.granted).length} of {permissions.length} Active
          </span>
          <button
            onClick={() => {
              soundEffects.play('confirm');
              onClose();
            }}
            className="px-5 py-2 rounded-full liquid-send-btn text-white font-semibold text-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
