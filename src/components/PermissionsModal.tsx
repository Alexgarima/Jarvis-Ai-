import React, { useState, useEffect } from 'react';
import { AppPermissionKey } from '../types/jarvis';
import { permissionManager } from '../modules/PermissionManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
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
  PhoneCall,
  PhoneIncoming,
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
          if (!cRes.granted) {
            setStatusMessage(
              cRes.message ||
                'Contacts permission was denied. Please allow Contacts in Android App Settings.'
            );
            permissionManager.setPermission(key, false);
            onPermissionChange();
            return;
          }
        } else if (key === 'call_phone') {
          if (w.JarvisAndroid && typeof w.JarvisAndroid.requestCallAndContactsPermissions === 'function') {
            permissionManager.setPermission('call_phone', true);
            const pRes = await permissionManager.ensureCallPermission();
            if (!pRes.granted) {
              setStatusMessage(
                pRes.message ||
                  'Phone Call (CALL_PHONE) permission denied. Please allow Phone access in Android App Settings.'
              );
              permissionManager.setPermission('call_phone', false);
              onPermissionChange();
              return;
            }
          } else {
            permissionManager.setPermission('call_phone', true);
            setStatusMessage(
              'Web/PWA Call confirmation enabled. Native CALL_PHONE applies in Android APK.'
            );
          }
        } else if (key === 'call_assistant') {
          const caRes = await permissionManager.ensureCallAssistantPermissions();
          if (!caRes.granted) {
            setStatusMessage(
              caRes.message ||
                'Incoming Call Detection & Answer permissions Android APK mein allow karni hongi.'
            );
            permissionManager.setPermission('call_assistant', false);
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
              setStatusMessage(
                'Accessibility optional hai: sirf on-screen clicks, scroll aur screen read ke liye Android Settings mein JARVIS ON karein. Normal features bina iske bhi chalte hain.'
              );
            }
            const liveGranted = Boolean(w.JarvisAndroid.isAccessibilityServiceEnabled?.());
            permissionManager.setPermission(key, liveGranted);
            onPermissionChange();
            return;
          } else {
            setStatusMessage(
              'Accessibility Service sirf installed Android APK ka optional screen automation feature hai. Voice, AI chat aur normal actions bina iske chalte hain.'
            );
            permissionManager.setPermission(key, false);
            onPermissionChange();
            return;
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
        setStatusMessage(
          err?.message || `Could not enable ${key.replace(/_/g, ' ')} permission.`
        );
      }
    }
    permissionManager.setPermission(key, nextVal);
    onPermissionChange();
  };

  const handleGrantAll = async () => {
    const safeFeatureKeys: AppPermissionKey[] = [
      'open_apps',
      'youtube_play',
      'whatsapp_messaging',
      'instagram_follow_msg',
    ];
    safeFeatureKeys.forEach((k) => permissionManager.setPermission(k, true));

    const deniedOrSpecial: string[] = [];

    try {
      const micRes = await permissionManager.ensureMicrophonePermission();
      if (!micRes.granted) deniedOrSpecial.push('Microphone');
    } catch {
      deniedOrSpecial.push('Microphone');
    }

    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (w.JarvisAndroid) {
      try {
        const callRes = await permissionManager.ensureCallPermission();
        if (!callRes.granted) deniedOrSpecial.push('Phone Call & Contacts');
      } catch {
        deniedOrSpecial.push('Phone Call & Contacts');
      }
      if (!w.JarvisAndroid.hasMusicStoragePermission?.()) deniedOrSpecial.push('Music Storage');
      if (!w.JarvisAndroid.hasOverlayPermission?.()) deniedOrSpecial.push('Overlay HUD');
      // Accessibility Service is strictly optional and never treated as denied/mandatory here.
    } else {
      permissionManager.setPermission('contacts_call', true);
      permissionManager.setPermission('call_phone', true);
      permissionManager.setPermission('music_storage', true);
    }

    if (deniedOrSpecial.length > 0) {
      setStatusMessage(
        `App actions enabled. System approval required individually for: ${deniedOrSpecial.join(', ')}.`
      );
    } else {
      setStatusMessage(null);
      soundEffects.play('complete');
    }
    onPermissionChange();
  };

  const getIcon = (key: AppPermissionKey) => {
    const iconCls = `w-[18px] h-[18px] ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`;
    switch (key) {
      case 'open_apps':
        return <ExternalLink className={iconCls} />;
      case 'youtube_play':
        return <PlayCircle className={iconCls} />;
      case 'whatsapp_messaging':
        return <MessageSquare className={iconCls} />;
      case 'instagram_follow_msg':
        return <UserPlus className={iconCls} />;
      case 'music_storage':
        return <PlayCircle className={iconCls} />;
      case 'accessibility_service':
        return <ShieldCheck className={iconCls} />;
      case 'microphone':
        return <Mic className={iconCls} />;
      case 'overlay_display':
        return <Layers className={iconCls} />;
      case 'contacts_call':
        return <Phone className={iconCls} />;
      case 'call_phone':
        return <PhoneCall className={iconCls} />;
      case 'call_assistant':
        return <PhoneIncoming className={iconCls} />;
      case 'gmail_access':
        return <Mail className={iconCls} />;
      case 'sms_read':
        return <MessageSquare className={iconCls} />;
      default:
        return <Sparkles className={iconCls} />;
    }
  };

  const bgSurface = isDark ? 'bg-[#111111]' : 'bg-white';
  const bgGroup = isDark ? 'bg-[#1a1a1a]' : 'bg-zinc-50';
  const borderSubtle = isDark ? 'border-white/[0.08]' : 'border-zinc-200';
  const rowHover = isDark ? 'hover:bg-white/[0.05]' : 'hover:bg-zinc-100';
  const textPrimary = isDark ? 'text-zinc-100' : 'text-zinc-900';
  const textSecondary = isDark ? 'text-zinc-300' : 'text-zinc-700';
  const textMuted = isDark ? 'text-zinc-400' : 'text-zinc-500';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/75' : 'bg-zinc-900/30'
      }`}
    >
      <div
        className={`w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden h-[92dvh] sm:h-auto sm:max-h-[88vh] shadow-2xl ${bgSurface} ${borderSubtle} ${textPrimary}`}
      >
        <div
          className={`px-5 h-14 border-b flex items-center justify-between shrink-0 ${borderSubtle}`}
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#10a37f]" />
            <h2 className={`font-semibold text-[16px] ${textPrimary}`}>Permissions</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-10 h-10 -mr-1 rounded-xl flex items-center justify-center cursor-pointer ${rowHover} ${textMuted}`}
            aria-label="Close Permissions"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className={`px-5 py-3 border-b flex items-center justify-between gap-2 ${borderSubtle}`}
        >
          <div className={`flex items-center gap-2 text-xs ${textSecondary}`}>
            <CheckCircle2 className="w-4 h-4 text-[#10a37f] shrink-0" />
            <span>Non-Root Android Ready</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                permissionManager.openNativeAppSettings();
              }}
              className={`min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-xl border cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
            >
              App Settings
            </button>
            <button
              type="button"
              onClick={handleGrantAll}
              className="min-h-[36px] text-xs font-medium text-white bg-[#10a37f] hover:bg-[#0e906f] px-3.5 py-1.5 rounded-xl cursor-pointer"
            >
              Grant All
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start justify-between gap-2">
            <span className="leading-relaxed">{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-xs font-medium px-2 py-0.5 rounded bg-amber-500/20 shrink-0 cursor-pointer"
            >
              OK
            </button>
          </div>
        )}

        <div className="p-4 overflow-y-auto flex-1">
          <div
            className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
              isDark ? 'divide-white/[0.06]' : 'divide-zinc-200'
            }`}
          >
            {permissions.map((perm) => (
              <div key={perm.key} className="p-4 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 shrink-0">{getIcon(perm.key)}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className={`text-sm font-medium ${textPrimary}`}>{perm.title}</h3>
                      <span
                        className={`text-[11px] font-medium ${
                          perm.granted ? 'text-[#10a37f]' : textMuted
                        }`}
                      >
                        {perm.key === 'accessibility_service'
                          ? perm.granted
                            ? 'Optional · Active'
                            : 'Optional · Off'
                          : perm.granted
                          ? 'Granted'
                          : 'Off'}
                      </span>
                    </div>
                    <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                      {perm.description}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggle(perm.key, perm.granted)}
                  className={`w-11 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer shrink-0 mt-0.5 ${
                    perm.granted ? 'bg-[#10a37f]' : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                  }`}
                  role="switch"
                  aria-checked={perm.granted}
                  aria-label={`Toggle ${perm.title}`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      perm.granted ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div
          className={`px-5 py-3.5 border-t flex items-center justify-between shrink-0 ${borderSubtle}`}
        >
          <span className={`text-xs tabular-nums ${textMuted}`}>
            {permissions.filter((p) => p.granted).length} of {permissions.length} active
          </span>
          <button
            type="button"
            onClick={() => {
              soundEffects.play('confirm');
              onClose();
            }}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#10a37f] text-white font-medium text-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
