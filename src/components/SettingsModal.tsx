import React, { useState, useEffect } from 'react';
import {
  JarvisSettings,
  VoiceProfile,
  ClonedVoiceData,
  VoiceMatchProfile,
  AppPermissionKey,
  VoiceStyle,
  InteractionMode,
  RelationshipMode,
} from '../types/jarvis';
import { voiceManager } from '../modules/VoiceManager';
import { voiceCloneManager } from '../modules/VoiceCloneManager';
import { voiceMatchManager, VerificationResult } from '../modules/VoiceMatchManager';
import { permissionManager } from '../modules/PermissionManager';
import { backgroundWakeManager } from '../modules/BackgroundWakeManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager, ThemeMode } from '../modules/ThemeManager';
import { authManager } from '../modules/AuthManager';
import { personalMemoryManager, PersonalMemoryItem } from '../modules/PersonalMemoryManager';
import { reminderManager, ReminderItem } from '../modules/ReminderManager';
import { productivityVaultManager } from '../modules/ProductivityVaultManager';
import { priceWatchManager, PriceWatch } from '../modules/PriceWatchManager';
import {
  whatsAppNotificationManager,
  WhatsAppNotificationItem,
} from '../modules/WhatsAppNotificationManager';
import {
  getDefaultRemoteApiOrigin,
  getRemoteApiOrigin,
  hasCustomApiOriginOverride,
  isNativeWebViewContext,
  probeServerHealth,
  ServerHealthProbeResult,
  setCustomApiOrigin,
} from '../utils/apiOrigin';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  User,
  Volume2,
  Sun,
  Moon,
  Monitor,
  Bell,
  Brain,
  Grid,
  ShieldCheck,
  Database,
  Info,
  Play,
  Square,
  Plus,
  Trash2,
  Check,
  Mic,
  Upload,
  RotateCcw,
  Globe,
  ExternalLink,
  Download,
  Mail,
  Phone,
  PhoneIncoming,
  MessageSquare,
  Music,
  Images,
  Sparkles,
  Zap,
  Code2,
  Activity,
  Lock,
  HelpCircle,
  Copy,
  Send,
  AlertTriangle,
  Clock,
  Sliders,
  Search,
  Package,
  Heart,
  WifiOff,
} from 'lucide-react';

export type SettingsTabType =
  | 'menu'
  | 'personalization'
  | 'voice'
  | 'appearance'
  | 'notifications'
  | 'memory'
  | 'connected_apps'
  | 'permissions'
  | 'privacy'
  | 'about'
  // Legacy aliases kept for full backwards compatibility
  | 'user'
  | 'wakeup'
  | 'accessibility';

export interface SettingsModalActions {
  autoResearchEnabled?: boolean;
  onToggleAutoResearch?: () => void;
  onClearChatHistory?: () => void;
  onResetSettings?: () => void;
  onOpenInstalledApps?: () => void;
  onOpenPermissions?: () => void;
  onOpenApkModal?: () => void;
  onOpenHelp?: () => void;
  onOpenAccount?: () => void;
  onOpenStandbyHUD?: () => void;
  onOpenCallHUD?: () => void;
  onOpenCallAssistant?: () => void;
  onOpenMusicPlayer?: () => void;
  onOpenGallery?: () => void;
  onOpenMissionControl?: () => void;
  onOpenAutomations?: () => void;
  onOpenVault?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenPrivacy?: () => void;
  onOpenLiveCaptions?: () => void;
  onOpenSelfEvolution?: (tab?: 'features' | 'heal') => void;
  onOpenApkStudio?: () => void;
  onOpenOfflineMode?: () => void;
  onOpenVoiceStudio?: () => void;
}

interface SettingsModalProps {
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: JarvisSettings) => void;
  onClose: () => void;
  initialTab?: SettingsTabType;
  actions?: SettingsModalActions;
}

type CanonicalSection =
  | 'menu'
  | 'personalization'
  | 'voice'
  | 'appearance'
  | 'notifications'
  | 'memory'
  | 'connected_apps'
  | 'permissions'
  | 'privacy'
  | 'about';

const resolveSection = (tab: SettingsTabType): CanonicalSection => {
  switch (tab) {
    case 'user':
      return 'personalization';
    case 'wakeup':
      return 'voice';
    case 'accessibility':
      return 'permissions';
    default:
      return tab;
  }
};

const SECTION_TITLES: Record<CanonicalSection, string> = {
  menu: 'Settings',
  personalization: 'Personalization',
  voice: 'Voice',
  appearance: 'Appearance',
  notifications: 'Notifications & Reminders',
  memory: 'Memory',
  connected_apps: 'Connected Apps',
  permissions: 'Permissions',
  privacy: 'Data & Privacy',
  about: 'About JARVIS',
};

const SUPPORT_EMAIL = 'mohitgurjar988729@gmail.com';
const SUPPORT_WHATSAPP = '8829049423';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onClose,
  initialTab = 'menu',
  actions,
}) => {
  const [activeSection, setActiveSection] = useState<CanonicalSection>(() =>
    resolveSection(initialTab)
  );
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [themeMode, setThemeMode] = useState<ThemeMode>(themeManager.getMode());

  // Permissions state
  const [permissionsList, setPermissionsList] = useState(() => permissionManager.getAll());
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const [showAdvancedAccessibility, setShowAdvancedAccessibility] = useState(false);

  // Voice & TTS state
  const [showAddVoice, setShowAddVoice] = useState(false);
  const [newVoiceName, setNewVoiceName] = useState('');
  const [newVoicePitch, setNewVoicePitch] = useState(1.0);
  const [newVoiceRate, setNewVoiceRate] = useState(1.0);
  const [newVoiceType, setNewVoiceType] = useState<'custom' | 'mohit' | 'jarvis'>('custom');
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [showAdvancedVoice, setShowAdvancedVoice] = useState(false);
  const [voiceEngineNotice, setVoiceEngineNotice] = useState<string>(() =>
    voiceManager.getLastEngineNotice()
  );

  // Wake Word status
  const [wakeStatus, setWakeStatus] = useState<{
    enabled: boolean;
    listening: boolean;
    foregroundServiceActive: boolean;
    error?: string | null;
  }>({
    enabled: settings.wakeWordEnabled,
    listening: backgroundWakeManager.isWakeListening(),
    foregroundServiceActive: false,
    error: null,
  });

  // Android Default Digital Assistant & Outside-App Continuity status
  const [isDefaultAssistant, setIsDefaultAssistant] = useState<boolean>(() => {
    try {
      return Boolean((window as any)?.JarvisAndroid?.isDefaultDigitalAssistant?.());
    } catch {
      return false;
    }
  });
  const [overlayGranted, setOverlayGranted] = useState<boolean>(() =>
    permissionManager.hasOverlayPermission()
  );
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean>(() =>
    permissionManager.hasBatteryOptimizationExemption()
  );

  // Personal Memory & Reminders state
  const [memories, setMemories] = useState<PersonalMemoryItem[]>(() =>
    personalMemoryManager.getMemories()
  );
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(() =>
    personalMemoryManager.isMemoryEnabled()
  );
  const [autoMemoryEnabled, setAutoMemoryEnabled] = useState<boolean>(() =>
    personalMemoryManager.isAutoMemoryEnabled()
  );
  const [newMemoryText, setNewMemoryText] = useState('');
  const [confirmClearMemories, setConfirmClearMemories] = useState(false);
  const [reminders, setReminders] = useState<ReminderItem[]>(() =>
    reminderManager.getAllReminders()
  );
  const [newReminderTitle, setNewReminderTitle] = useState('');
  const [newReminderMinutes, setNewReminderMinutes] = useState<number>(10);

  // Privacy / Developer states
  const [confirmSensitiveActions, setConfirmSensitiveActions] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_confirm_sensitive_actions') !== 'false';
    } catch {
      return true;
    }
  });
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmResetSettings, setConfirmResetSettings] = useState(false);
  const [showDeveloperTools, setShowDeveloperTools] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(null);
  const [memorySearchQuery, setMemorySearchQuery] = useState('');
  const [memoryBackupNotice, setMemoryBackupNotice] = useState<string | null>(null);
  const importBackupRef = React.useRef<HTMLInputElement>(null);
  const [priceWatches, setPriceWatches] = useState<PriceWatch[]>(() => priceWatchManager.getAll());
  const [newWatchProduct, setNewWatchProduct] = useState('');
  const [newWatchPrice, setNewWatchPrice] = useState('');
  const [priceCheckNotice, setPriceCheckNotice] = useState<string | null>(null);
  const [isCheckingPrices, setIsCheckingPrices] = useState(false);
  const [phoneNotifications, setPhoneNotifications] = useState<WhatsAppNotificationItem[]>(() =>
    whatsAppNotificationManager.getAllNotifications()
  );
  const [gmailConnected, setGmailConnected] = useState<boolean>(() =>
    Boolean(authManager.getGmailAccessToken())
  );
  const [gmailLoading, setGmailLoading] = useState(false);

  // Voice Cloning & Voice Match state
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingAudioLevel, setRecordingAudioLevel] = useState(0);
  const [isPlayingOriginal, setIsPlayingOriginal] = useState(false);
  const [isTestingClonedVoice, setIsTestingClonedVoice] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [isTrainingVoiceMatch, setIsTrainingVoiceMatch] = useState(false);
  const [trainingPass, setTrainingPass] = useState(1);
  const [trainingPassSamples, setTrainingPassSamples] = useState<
    { pitchHz: number; durationSec: number; audioUrl: string }[]
  >([]);
  const [trainingAudioLevel, setTrainingAudioLevel] = useState(0);
  const [recorderStopper, setRecorderStopper] = useState<
    (() => Promise<{ pitchHz: number; durationSec: number; audioUrl: string }>) | null
  >(null);
  const [isRecordingPass, setIsRecordingPass] = useState(false);
  const [voiceMatchTestResult, setVoiceMatchTestResult] = useState<VerificationResult | null>(null);
  const [isTestingVoiceMatchLive, setIsTestingVoiceMatchLive] = useState(false);
  const [voiceMatchError, setVoiceMatchError] = useState<string | null>(null);

  // About copy feedback
  const [copiedContact, setCopiedContact] = useState<'email' | 'phone' | null>(null);
  const [serverUrlInput, setServerUrlInput] = useState<string>(() => getRemoteApiOrigin());
  const [serverUrlNotice, setServerUrlNotice] = useState<string | null>(null);
  const [serverProbe, setServerProbe] = useState<ServerHealthProbeResult | null>(null);
  const [isProbingServer, setIsProbingServer] = useState(false);

  const runServerHealthProbe = async (overrideOrigin?: string) => {
    setIsProbingServer(true);
    try {
      const result = await probeServerHealth(overrideOrigin);
      setServerProbe(result);
    } finally {
      setIsProbingServer(false);
    }
  };

  useEffect(() => {
    setActiveSection(resolveSection(initialTab));
  }, [initialTab]);

  useEffect(() => {
    if (activeSection === 'connected_apps') {
      setServerUrlInput(getRemoteApiOrigin());
      setServerUrlNotice(null);
      void runServerHealthProbe();
    }
  }, [activeSection]);

  useEffect(() => {
    return themeManager.subscribe((resolved, mode) => {
      setIsDark(resolved === 'dark');
      setThemeMode(mode);
    });
  }, []);

  useEffect(() => {
    const unsubNotice = voiceManager.onVoiceNotice((notice) => {
      setVoiceEngineNotice(notice || '');
    });
    return () => {
      unsubNotice();
    };
  }, []);

  useEffect(() => {
    return backgroundWakeManager.subscribeStatus((st) => {
      setWakeStatus(st);
    });
  }, []);

  useEffect(() => {
    const syncAssistantStatus = (ev?: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (typeof detail?.default_assistant === 'boolean') {
        setIsDefaultAssistant(detail.default_assistant);
      } else {
        try {
          setIsDefaultAssistant(
            Boolean((window as any)?.JarvisAndroid?.isDefaultDigitalAssistant?.())
          );
        } catch {}
      }
      if (typeof detail?.overlay_display === 'boolean') {
        setOverlayGranted(detail.overlay_display);
      } else {
        setOverlayGranted(permissionManager.hasOverlayPermission());
      }
      if (typeof detail?.battery_unrestricted === 'boolean') {
        setBatteryUnrestricted(detail.battery_unrestricted);
      } else {
        setBatteryUnrestricted(permissionManager.hasBatteryOptimizationExemption());
      }
    };
    syncAssistantStatus();
    window.addEventListener('jarvis-native-resume', syncAssistantStatus);
    return () => window.removeEventListener('jarvis-native-resume', syncAssistantStatus);
  }, []);

  useEffect(() => {
    const unsubPerm = permissionManager.subscribe(() => {
      setPermissionsList(permissionManager.getAll());
    });
    const unsubMem = personalMemoryManager.subscribe(() => {
      setMemories(personalMemoryManager.getMemories());
      setMemoryEnabled(personalMemoryManager.isMemoryEnabled());
      setAutoMemoryEnabled(personalMemoryManager.isAutoMemoryEnabled());
    });
    const unsubRem = reminderManager.subscribe((items) => {
      setReminders([...items]);
    });
    const unsubWatch = priceWatchManager.subscribe((items) => {
      setPriceWatches([...items]);
    });
    const unsubNotif = whatsAppNotificationManager.subscribe((items) => {
      setPhoneNotifications([...items]);
    });
    return () => {
      unsubPerm();
      unsubMem();
      unsubRem();
      unsubWatch();
      unsubNotif();
    };
  }, []);

  // Purge legacy synthetic cloned samples
  useEffect(() => {
    if (settings.clonedVoice && !settings.clonedVoice.isRealMic) {
      onUpdateSettings({
        ...settings,
        clonedVoice: undefined,
        replyInUserVoiceEnabled: false,
        selectedVoiceId:
          settings.selectedVoiceId === 'cloned-user-voice'
            ? 'jarvis-default'
            : settings.selectedVoiceId,
      });
    }
  }, []);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (isRecordingSample) {
      interval = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setRecordingSeconds(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isRecordingSample]);

  useEffect(() => {
    return () => {
      voiceCloneManager.stopAudio();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeSection !== 'menu') {
          setActiveSection('menu');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSection, onClose]);

  const allVoices = voiceManager.getAllProfiles();
  const isNativeAndroid =
    typeof window !== 'undefined' && Boolean((window as any).JarvisAndroid);

  // Styling tokens — midnight-navy glassmorphic surface
  const bgSurface = isDark ? 'bg-[#060e20]/96 backdrop-blur-xl' : 'bg-white';
  const bgGroup = isDark ? 'bg-[#0b1730]/85' : 'bg-blue-50/45';
  const borderSubtle = isDark ? 'border-sky-400/14' : 'border-blue-100';
  const rowHover = isDark ? 'hover:bg-sky-400/8' : 'hover:bg-blue-50/80';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-300' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputStyle = isDark
    ? 'bg-[#0f1f40] border-sky-400/18 text-slate-100 placeholder-slate-500 focus:border-sky-400'
    : 'bg-white border-blue-200 text-slate-900 placeholder-slate-400 focus:border-blue-500';

  // Voice Handlers
  const handleSelectVoice = (voiceId: string) => {
    soundEffects.play('click');
    voiceManager.unlockAudio();
    voiceManager.resetNeuralTtsState();
    setVoiceEngineNotice('');
    const targetVoice = allVoices.find((v) => v.id === voiceId);
    const nextPitch =
      voiceId === 'cloned-user-voice' && settings.clonedVoice
        ? settings.clonedVoice.calibratedPitch
        : targetVoice?.pitch ?? 1.0;
    const nextRate =
      voiceId === 'cloned-user-voice' && settings.clonedVoice
        ? settings.clonedVoice.calibratedRate
        : targetVoice?.rate ?? 1.0;

    voiceManager.setVoiceProfile(voiceId);
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.updateVoiceParameters({
      pitch: nextPitch,
      rate: nextRate,
      volume: settings.voiceVolume,
    });

    onUpdateSettings({
      ...settings,
      selectedVoiceId: voiceId,
      selectedSystemVoiceURI: null,
      replyInUserVoiceEnabled: voiceId === 'cloned-user-voice',
      companionRelationshipMode: String(voiceId).includes('friday')
        ? settings.companionRelationshipMode || 'friend'
        : 'friend',
      voicePitch: nextPitch,
      voiceSpeed: nextRate,
    });

    if (targetVoice) {
      setPreviewingId(targetVoice.id);
      void voiceManager
        .previewVoice({
          ...targetVoice,
          pitch: nextPitch,
          rate: nextRate,
          volume: settings.voiceVolume,
          voiceURI: undefined,
        })
        .finally(() => {
          setPreviewingId((cur) => (cur === targetVoice.id ? null : cur));
        });
    }
  };

  const handlePreviewVoice = async (voice: VoiceProfile) => {
    setPreviewingId(voice.id);
    setVoiceEngineNotice('');
    voiceManager.resetNeuralTtsState();
    soundEffects.play('click');
    await voiceManager.previewVoice({
      ...voice,
      volume: settings.voiceVolume,
      voiceURI: voice.id === settings.selectedVoiceId ? undefined : voice.voiceURI,
    });
    setPreviewingId((cur) => (cur === voice.id ? null : cur));
  };

  const handleSaveCustomVoice = () => {
    if (!newVoiceName.trim()) return;
    const added = voiceManager.addCustomVoice({
      name: newVoiceName.trim(),
      description: 'Custom synthetic voice profile',
      type: newVoiceType,
      pitch: newVoicePitch,
      rate: newVoiceRate,
      volume: 1.0,
      lang: 'en-IN',
    });

    onUpdateSettings({
      ...settings,
      selectedVoiceId: added.id,
      customVoices: [...settings.customVoices, added],
    });

    setShowAddVoice(false);
    setNewVoiceName('');
    soundEffects.play('complete');
  };

  const handleDeleteVoice = (id: string) => {
    soundEffects.play('click');
    voiceManager.deleteCustomVoice(id);
    onUpdateSettings({
      ...settings,
      selectedVoiceId:
        settings.selectedVoiceId === id ? 'jarvis-default' : settings.selectedVoiceId,
      customVoices: settings.customVoices.filter((v) => v.id !== id),
    });
  };

  // Permission Handlers
  const handleTogglePermission = async (key: AppPermissionKey, currentVal: boolean) => {
    const nextVal = !currentVal;
    let effectiveGranted = nextVal;
    setPermissionNotice(null);

    if (nextVal) {
      try {
        const w = typeof window !== 'undefined' ? (window as any) : {};
        if (key === 'microphone') {
          const res = await permissionManager.ensureMicrophonePermission();
          effectiveGranted = res.granted;
          if (!res.granted) {
            setPermissionNotice(
              res.message || 'Microphone access denied. Allow Microphone in system settings.'
            );
          }
        } else if (key === 'contacts_call') {
          const res = await permissionManager.ensureContactsPermission();
          effectiveGranted = res.granted;
          if (!res.granted) {
            setPermissionNotice(res.message || 'Contacts permission is required.');
          }
        } else if (key === 'call_phone') {
          if (w.JarvisAndroid?.requestCallAndContactsPermissions) {
            permissionManager.setPermission('call_phone', true);
            const res = await permissionManager.ensureCallPermission();
            effectiveGranted = res.granted;
            if (!res.granted) {
              setPermissionNotice(res.message || 'CALL_PHONE permission was denied.');
            }
          } else {
            effectiveGranted = true;
            setPermissionNotice(
              'Web/PWA call confirmation enabled. Native CALL_PHONE applies in Android APK.'
            );
          }
        } else if (key === 'call_assistant') {
          const res = await permissionManager.ensureCallAssistantPermissions();
          effectiveGranted = res.granted;
          if (!res.granted) {
            setPermissionNotice(
              res.message || 'Phone State / Answer Calls permission is required for AI Call Assistant.'
            );
          }
        } else if (key === 'sms_read') {
          const res = await permissionManager.ensureSmsPermission();
          effectiveGranted = res.granted || !res.isNativeAndroid;
          if (!res.granted && res.isNativeAndroid) {
            setPermissionNotice(res.message || 'SMS permission denied on Android.');
          }
        } else if (key === 'gmail_access') {
          if (!authManager.getGmailAccessToken()) {
            await authManager.authorizeGmailOAuth();
          }
          effectiveGranted = Boolean(authManager.getGmailAccessToken());
          setGmailConnected(effectiveGranted);
        } else if (key === 'music_storage' && w.JarvisAndroid?.hasMusicStoragePermission) {
          if (!w.JarvisAndroid.hasMusicStoragePermission()) {
            w.JarvisAndroid.requestMusicStoragePermission?.();
          }
          effectiveGranted = Boolean(w.JarvisAndroid.hasMusicStoragePermission());
        } else if (key === 'overlay_display' && w.JarvisAndroid?.hasOverlayPermission) {
          if (!w.JarvisAndroid.hasOverlayPermission()) {
            w.JarvisAndroid.openOverlaySettings?.();
          }
          effectiveGranted = Boolean(w.JarvisAndroid.hasOverlayPermission());
        } else if (key === 'accessibility_service') {
          if (w.JarvisAndroid?.isAccessibilityServiceEnabled) {
            if (!w.JarvisAndroid.isAccessibilityServiceEnabled()) {
              w.JarvisAndroid.openAccessibilitySettings?.();
              setPermissionNotice(
                'Accessibility optional hai: sirf screen click/scroll/read automation ke liye Settings mein JARVIS ON karein.'
              );
            }
            effectiveGranted = Boolean(w.JarvisAndroid.isAccessibilityServiceEnabled());
          } else {
            effectiveGranted = false;
            setPermissionNotice(
              'Accessibility Service Android APK ka optional screen automation feature hai (normal features bina iske kaam karte hain).'
            );
          }
        }
      } catch (err: any) {
        effectiveGranted = false;
        setPermissionNotice(err?.message || `Unable to enable ${key.replace(/_/g, ' ')}.`);
      }
    }

    permissionManager.setPermission(key, effectiveGranted);
    setPermissionsList(permissionManager.getAll());
    onUpdateSettings({
      ...settings,
      permissions: permissionManager.getPermissionsMap(),
      accessibilityServiceEnabled:
        key === 'accessibility_service' ? effectiveGranted : settings.accessibilityServiceEnabled,
    });
  };

  const handleGrantSafeDefaults = async () => {
    setPermissionNotice(null);
    const safeKeys: AppPermissionKey[] = [
      'open_apps',
      'youtube_play',
      'whatsapp_messaging',
      'instagram_follow_msg',
    ];
    safeKeys.forEach((k) => permissionManager.setPermission(k, true));
    try {
      await permissionManager.ensureMicrophonePermission();
    } catch {}
    if (!isNativeAndroid) {
      permissionManager.setPermission('contacts_call', true);
      permissionManager.setPermission('call_phone', true);
      permissionManager.setPermission('music_storage', true);
    }
    setPermissionsList(permissionManager.getAll());
    soundEffects.play('complete');
    onUpdateSettings({
      ...settings,
      permissions: permissionManager.getPermissionsMap(),
      accessibilityServiceEnabled: Boolean(permissionManager.isGranted('accessibility_service')),
    });
    setPermissionNotice('Safe defaults updated.');
  };

  // Voice Cloning Handlers
  const handleStartVoiceRecording = async () => {
    try {
      setCloneError(null);
      soundEffects.play('click');
      await voiceCloneManager.startRecording((level) => {
        setRecordingAudioLevel(level);
      });
      setIsRecordingSample(true);
    } catch (err: any) {
      setCloneError(err?.message || 'Microphone permission required.');
      setIsRecordingSample(false);
    }
  };

  const handleStopAndAbsorbVoice = async () => {
    if (!isRecordingSample) return;
    try {
      soundEffects.play('confirm');
      setIsRecordingSample(false);
      setIsAnalyzing(true);
      const result = await voiceCloneManager.stopRecording();
      const newCloneData: ClonedVoiceData = {
        sampleAudioUrl: result.audioUrl,
        calibratedPitch: result.calibratedPitch,
        calibratedRate: result.calibratedRate,
        pitchHz: result.pitchHz,
        sampleDurationSec: result.durationSec,
        recordedAt: Date.now(),
        sampleText: 'Sample voice calibration sentence',
        isRealMic: true,
      };
      const profile = voiceCloneManager.createClonedVoiceProfile(settings.userName, newCloneData);
      voiceManager.registerClonedVoice(profile);
      onUpdateSettings({
        ...settings,
        clonedVoice: newCloneData,
        replyInUserVoiceEnabled: true,
        selectedVoiceId: profile.id,
        voicePitch: result.calibratedPitch,
        voiceSpeed: result.calibratedRate,
      });
      setIsAnalyzing(false);
      soundEffects.play('complete');
      await voiceManager.speak(
        `Namaste ${settings.userName}! Maine aapki awaaz calibrate kar li hai.`,
        { voiceId: profile.id, pitch: profile.pitch, rate: profile.rate }
      );
    } catch (err: any) {
      setCloneError(err?.message || 'Voice calibration failed.');
      setIsAnalyzing(false);
    }
  };

  const handleVoiceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setCloneError(null);
      soundEffects.play('confirm');
      setIsAnalyzing(true);
      const result = await voiceCloneManager.absorbAudioFile(file);
      const newCloneData: ClonedVoiceData = {
        sampleAudioUrl: result.audioUrl,
        calibratedPitch: result.calibratedPitch,
        calibratedRate: result.calibratedRate,
        pitchHz: result.pitchHz,
        sampleDurationSec: result.durationSec,
        recordedAt: Date.now(),
        sampleText: file.name || 'Uploaded voice sample',
        isRealMic: true,
      };
      const profile = voiceCloneManager.createClonedVoiceProfile(settings.userName, newCloneData);
      voiceManager.registerClonedVoice(profile);
      onUpdateSettings({
        ...settings,
        clonedVoice: newCloneData,
        replyInUserVoiceEnabled: true,
        selectedVoiceId: profile.id,
        voicePitch: result.calibratedPitch,
        voiceSpeed: result.calibratedRate,
      });
      setIsAnalyzing(false);
      soundEffects.play('complete');
    } catch (err: any) {
      setCloneError(err?.message || 'Unable to process audio file.');
      setIsAnalyzing(false);
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteClonedSample = () => {
    voiceCloneManager.stopAudio();
    setIsPlayingOriginal(false);
    soundEffects.play('click');
    onUpdateSettings({
      ...settings,
      clonedVoice: undefined,
      replyInUserVoiceEnabled: false,
      selectedVoiceId:
        settings.selectedVoiceId === 'cloned-user-voice'
          ? 'jarvis-default'
          : settings.selectedVoiceId,
    });
  };

  const handleToggleCloneMode = (enable: boolean) => {
    soundEffects.play('click');
    if (enable) {
      if (settings.clonedVoice) {
        onUpdateSettings({
          ...settings,
          replyInUserVoiceEnabled: true,
          selectedVoiceId: 'cloned-user-voice',
        });
      } else {
        setCloneError('Record or upload a voice sample first.');
      }
    } else {
      onUpdateSettings({
        ...settings,
        replyInUserVoiceEnabled: false,
        selectedVoiceId: 'jarvis-default',
      });
    }
  };

  const handlePlayOriginalSample = () => {
    if (!settings.clonedVoice?.sampleAudioUrl) return;
    soundEffects.play('click');
    setIsPlayingOriginal(true);
    voiceCloneManager.playAudio(settings.clonedVoice.sampleAudioUrl, () => {
      setIsPlayingOriginal(false);
    });
  };

  const handleStopOriginalSample = () => {
    voiceCloneManager.stopAudio();
    setIsPlayingOriginal(false);
  };

  const handleTestClonedVoice = async () => {
    soundEffects.play('click');
    setIsTestingClonedVoice(true);
    await voiceManager.speak(
      `Haan ${settings.userName}, calibrated voice check complete.`,
      {
        voiceId: 'cloned-user-voice',
        pitch: settings.clonedVoice?.calibratedPitch ?? 1.0,
        rate: settings.clonedVoice?.calibratedRate ?? 1.0,
      }
    );
    setIsTestingClonedVoice(false);
  };

  const handleUpdatePitchTweak = (newPitch: number) => {
    if (!settings.clonedVoice) return;
    const cleanPitch = Number(newPitch.toFixed(2));
    const updatedClone: ClonedVoiceData = {
      ...settings.clonedVoice,
      calibratedPitch: cleanPitch,
    };
    const updatedProfile = voiceCloneManager.createClonedVoiceProfile(
      settings.userName,
      updatedClone
    );
    voiceManager.registerClonedVoice(updatedProfile);
    voiceManager.updateVoiceParameters({ pitch: cleanPitch });
    onUpdateSettings({
      ...settings,
      clonedVoice: updatedClone,
      voicePitch: cleanPitch,
    });
  };

  const handleUpdateRateTweak = (newRate: number) => {
    if (!settings.clonedVoice) return;
    const cleanRate = Number(newRate.toFixed(2));
    const updatedClone: ClonedVoiceData = {
      ...settings.clonedVoice,
      calibratedRate: cleanRate,
    };
    const updatedProfile = voiceCloneManager.createClonedVoiceProfile(
      settings.userName,
      updatedClone
    );
    voiceManager.registerClonedVoice(updatedProfile);
    voiceManager.updateVoiceParameters({ rate: cleanRate });
    onUpdateSettings({
      ...settings,
      clonedVoice: updatedClone,
      voiceSpeed: cleanRate,
    });
  };

  // Voice Match Handlers
  const handleStartPassRecording = async () => {
    try {
      setVoiceMatchError(null);
      const recorder = await voiceMatchManager.recordTrainingPass((level) => {
        setTrainingAudioLevel(level);
      });
      setRecorderStopper(() => recorder.stop);
      setIsRecordingPass(true);
    } catch (err: any) {
      setVoiceMatchError(err?.message || 'Microphone access denied.');
      setIsRecordingPass(false);
    }
  };

  const handleFinishPassRecording = async () => {
    if (!recorderStopper) return;
    try {
      soundEffects.play('confirm');
      setIsRecordingPass(false);
      const sample = await recorderStopper();
      const updatedSamples = [...trainingPassSamples, sample];
      setTrainingPassSamples(updatedSamples);
      setRecorderStopper(null);

      if (trainingPass >= 2) {
        const profile = voiceMatchManager.createProfile(
          updatedSamples,
          settings.wakeWord || 'Hey Jarvis'
        );
        onUpdateSettings({
          ...settings,
          wakeWordEnabled: true,
          voiceMatchEnabled: true,
          voiceMatchProfile: profile,
        });
        setIsTrainingVoiceMatch(false);
        soundEffects.play('complete');
      } else {
        setTrainingPass((prev) => prev + 1);
      }
    } catch (err: any) {
      setVoiceMatchError(err?.message || 'Training pass failed.');
      setIsRecordingPass(false);
    }
  };

  const handleTestLiveVoiceMatch = async () => {
    try {
      setVoiceMatchError(null);
      setIsTestingVoiceMatchLive(true);
      setVoiceMatchTestResult(null);
      await voiceMatchManager.startLiveAcousticMonitor();
      setTimeout(() => {
        const result = voiceMatchManager.verifySpeaker(settings.voiceMatchProfile);
        voiceMatchManager.stopLiveAcousticMonitor();
        setVoiceMatchTestResult(result);
        setIsTestingVoiceMatchLive(false);
      }, 3500);
    } catch (err: any) {
      voiceMatchManager.stopLiveAcousticMonitor();
      setVoiceMatchError(err?.message || 'Live test failed.');
      setIsTestingVoiceMatchLive(false);
    }
  };

  // Export & Privacy Handlers
  const handleToggleConfirmSensitive = (val: boolean) => {
    soundEffects.play('click');
    setConfirmSensitiveActions(val);
    try {
      localStorage.setItem('jarvis_confirm_sensitive_actions', String(val));
    } catch {}
  };

  const handleExportAllData = () => {
    soundEffects.play('confirm');
    const data = {
      exportTimestamp: new Date().toISOString(),
      settings: {
        userName: settings.userName,
        preferredLanguage: settings.preferredLanguage,
        wakeWord: settings.wakeWord,
      },
      personalMemories: personalMemoryManager.getAllMemories(),
      reminders: reminderManager.getAllReminders(),
      vaultNotes: productivityVaultManager.getNotes(),
      expenses: productivityVaultManager.getExpenses(),
      habits: productivityVaultManager.getHabits(),
      goals: productivityVaultManager.getGoals(),
      meetings: productivityVaultManager.getMeetings(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis_data_export_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setPrivacyNotice('Data exported as JSON.');
    setMemoryBackupNotice('Backup file downloaded.');
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      const memCandidates = Array.isArray(parsed?.personalMemories)
        ? parsed.personalMemories
        : Array.isArray(parsed)
        ? parsed
        : [];
      const res = personalMemoryManager.importMemories(memCandidates);
      soundEffects.play('confirm');
      const msg = `Backup restored: ${res.imported} memories imported (${res.skipped} skipped/duplicate).`;
      setPrivacyNotice(msg);
      setMemoryBackupNotice(msg);
    } catch {
      const errMsg = 'Invalid JSON backup file. Kripya valid JARVIS export JSON select karein.';
      setPrivacyNotice(errMsg);
      setMemoryBackupNotice(errMsg);
    }
  };

  const handleToggleGmail = async () => {
    soundEffects.play('click');
    if (gmailConnected) {
      authManager.clearGmailAccessToken();
      permissionManager.setPermission('gmail_access', false);
      setGmailConnected(false);
      setPermissionsList(permissionManager.getAll());
      return;
    }
    setGmailLoading(true);
    try {
      await authManager.authorizeGmailOAuth();
      const ok = Boolean(authManager.getGmailAccessToken());
      setGmailConnected(ok);
      permissionManager.setPermission('gmail_access', ok);
      setPermissionsList(permissionManager.getAll());
    } catch (err: any) {
      setPermissionNotice(err?.message || 'Gmail sign-in cancelled or failed.');
    } finally {
      setGmailLoading(false);
    }
  };

  const launchSecondary = (fn?: () => void) => {
    if (!fn) return;
    soundEffects.play('click');
    onClose();
    fn();
  };

  const grantedPermCount = permissionsList.filter((p) => p.granted).length;
  const activeReminderCount = reminders.filter((r) => r.status === 'scheduled').length;
  const currentVoice = allVoices.find((v) => v.id === settings.selectedVoiceId);
  const langSummary =
    settings.preferredLanguage === 'hi-IN'
      ? 'Hindi'
      : settings.preferredLanguage === 'en-IN'
      ? 'Indian English'
      : settings.preferredLanguage === 'en-US'
      ? 'US English'
      : 'Auto';

  const renderSwitch = (checked: boolean, onToggle: () => void, ariaLabel: string) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onToggle}
      className={`w-11 h-6 rounded-full transition-all relative p-0.5 cursor-pointer shrink-0 ${
        checked
          ? 'bg-gradient-to-r from-blue-600 to-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.35)]'
          : isDark
          ? 'bg-slate-700'
          : 'bg-slate-300'
      }`}
    >
      <div
        className={`w-5 h-5 rounded-full bg-white transition-transform shadow-sm ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );

  const directoryGroups: {
    group: string;
    items: {
      id: CanonicalSection;
      label: string;
      subtitle: string;
      value?: string;
      icon: React.ComponentType<{ className?: string }>;
    }[];
  }[] = [
    {
      group: 'Assistant & Voice',
      items: [
        {
          id: 'voice',
          label: 'Voice & Background Assistant',
          subtitle: 'Jarvis / Friday, custom voice, wake word & background',
          value: currentVoice?.name?.split(' ')[0] || 'Jarvis',
          icon: Volume2,
        },
        {
          id: 'personalization',
          label: 'Voice & Language Preferences',
          subtitle: 'Profile name, Hindi/Hinglish/English & live research',
          value: settings.userName || 'Mohit',
          icon: User,
        },
        {
          id: 'appearance',
          label: 'App Appearance',
          subtitle: 'Dark/light theme, UI sounds & haptics',
          value: themeMode === 'system' ? 'Auto' : themeMode === 'dark' ? 'Dark' : 'Light',
          icon: Sun,
        },
        {
          id: 'notifications',
          label: 'Notifications',
          subtitle: 'Reminders, price alerts & live notifications',
          value:
            activeReminderCount + priceWatches.length > 0
              ? `${activeReminderCount + priceWatches.length} active`
              : 'None',
          icon: Bell,
        },
      ],
    },
    {
      group: 'Intelligence, AI & Connections',
      items: [
        {
          id: 'connected_apps',
          label: 'AI & Connection Settings',
          subtitle: 'Server URL, Gmail, Android apps, Dialer & Music',
          value: gmailConnected ? 'Gmail on' : undefined,
          icon: Grid,
        },
        {
          id: 'memory',
          label: 'Personal Memory',
          subtitle: 'Saved preferences & personal context',
          value: memoryEnabled ? `${memories.length} saved` : 'Off',
          icon: Brain,
        },
        {
          id: 'permissions',
          label: 'Permissions',
          subtitle: 'Microphone, calls, SMS, overlay & Android access',
          value: `${grantedPermCount}/${permissionsList.length}`,
          icon: ShieldCheck,
        },
      ],
    },
    {
      group: 'System',
      items: [
        {
          id: 'privacy',
          label: 'Data & Privacy',
          subtitle: 'Confirmations, export, wipe & developer tools',
          icon: Database,
        },
        {
          id: 'about',
          label: 'About JARVIS',
          subtitle: 'Capabilities, compatibility & support',
          icon: Info,
        },
      ],
    },
  ];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 animate-fade-in font-sans select-none backdrop-blur-sm ${
        isDark ? 'bg-[#020612]/78' : 'bg-slate-900/30'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={SECTION_TITLES[activeSection]}
        className={`w-full sm:max-w-xl h-[94dvh] sm:h-auto sm:max-h-[86vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden shadow-[0_24px_72px_rgba(2,6,23,0.75)] pb-[env(safe-area-inset-bottom,0px)] ${bgSurface} ${borderSubtle} ${textPrimary}`}
      >
        {/* Minimal Glassmorphic Header */}
        <div
          className={`px-4 sm:px-5 h-14 border-b flex items-center justify-between gap-2 shrink-0 ${borderSubtle}`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {activeSection !== 'menu' && (
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveSection('menu');
                }}
                className={`w-10 h-10 -ml-2 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${rowHover} ${textPrimary}`}
                aria-label="Back to Settings"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            <h2 className="text-[16px] font-semibold tracking-tight truncate">
              {SECTION_TITLES[activeSection]}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-10 h-10 -mr-1 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${rowHover} ${textMuted}`}
            aria-label="Close Settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
          {/* 0. MAIN DIRECTORY MENU */}
          {activeSection === 'menu' && (
            <div className="space-y-5">
              {directoryGroups.map((grp) => (
                <div key={grp.group} className="space-y-1.5">
                  <div className={`px-1 text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-sky-300/75' : 'text-blue-700/75'}`}>
                    {grp.group}
                  </div>
                  <div className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${isDark ? 'divide-sky-400/10' : 'divide-blue-100'}`}>
                    {grp.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            setActiveSection(item.id);
                          }}
                          className={`w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Icon className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                            <div className="min-w-0">
                              <div className={`text-[14px] font-medium truncate ${textPrimary}`}>
                                {item.label}
                              </div>
                              <div className={`text-[12px] truncate ${textMuted}`}>
                                {item.subtitle}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {item.value && (
                              <span className={`text-xs ${textMuted}`}>{item.value}</span>
                            )}
                            <ChevronRight className={`w-4 h-4 ${textMuted}`} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 1. PERSONALIZATION */}
          {activeSection === 'personalization' && (
            <div className="space-y-4">
              <div className={`rounded-2xl border p-4 space-y-4 ${bgGroup} ${borderSubtle}`}>
                <div>
                  <label className={`text-xs font-medium block mb-1.5 ${textSecondary}`}>
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={settings.userName}
                    onChange={(e) => onUpdateSettings({ ...settings, userName: e.target.value })}
                    placeholder="Enter your name"
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none ${inputStyle}`}
                  />
                  <p className={`text-[11px] mt-1.5 ${textMuted}`}>
                    JARVIS addresses you using this name in replies and voice greetings.
                  </p>
                </div>

                <div className={`border-t pt-4 ${borderSubtle}`}>
                  <label className={`text-xs font-medium block mb-2 ${textSecondary}`}>
                    Response & Voice Language ({langSummary})
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'auto' as const, label: 'Auto (Hinglish)' },
                      { id: 'hi-IN' as const, label: 'Hindi (India)' },
                      { id: 'en-IN' as const, label: 'English (India)' },
                      { id: 'en-US' as const, label: 'English (US)' },
                    ].map((lang) => {
                      const active = settings.preferredLanguage === lang.id;
                      return (
                        <button
                          key={lang.id}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            onUpdateSettings({ ...settings, preferredLanguage: lang.id });
                          }}
                          className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
                            active
                              ? 'bg-sky-500/15 border-sky-500 text-sky-400'
                              : `${borderSubtle} ${textSecondary} ${rowHover}`
                          }`}
                        >
                          <span>{lang.label}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Companion Persona & Emotional Bond */}
              <div className={`rounded-2xl border p-4 space-y-4 ${bgGroup} ${borderSubtle}`}>
                <div>
                  <div className="flex items-center gap-2">
                    <Heart className="w-4 h-4 text-sky-400" />
                    <span className={`text-sm font-medium ${textPrimary}`}>
                      Companion Persona & Emotions
                    </span>
                  </div>
                  <p className={`text-xs mt-1 ${textMuted}`}>
                    Jarvis (Boy) ya Friday (Girl) chunein — voice, grammar aur emotions aapke companion ke hisaab se badal jayenge.
                  </p>
                </div>

                <div>
                  <label className={`text-xs font-medium block mb-2 ${textSecondary}`}>
                    Active Companion
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {
                        voiceId: 'jarvis-default',
                        title: 'Jarvis (Boy)',
                        subtitle: 'Male · Confident & Caring',
                      },
                      {
                        voiceId: 'friday-cyber',
                        title: 'Friday (Girl)',
                        subtitle: 'Young Girl · Sweet & Expressive',
                      },
                    ].map((comp) => {
                      const isFriday = String(settings.selectedVoiceId || '').includes('friday');
                      const active =
                        comp.voiceId === 'friday-cyber' ? isFriday : !isFriday;
                      return (
                        <button
                          key={comp.voiceId}
                          type="button"
                          onClick={() => handleSelectVoice(comp.voiceId)}
                          className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                            active
                              ? 'bg-sky-500/15 border-sky-500'
                              : `${borderSubtle} ${rowHover}`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`text-xs font-semibold ${
                                active ? 'text-sky-400' : textPrimary
                              }`}
                            >
                              {comp.title}
                            </span>
                            {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                          </div>
                          <p className={`text-[11px] mt-0.5 ${textMuted}`}>{comp.subtitle}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`border-t pt-4 ${borderSubtle}`}>
                  {String(settings.selectedVoiceId || '').includes('friday') ? (
                    <>
                      <label className={`text-xs font-medium block mb-1 ${textSecondary}`}>
                        Friday Emotional Style
                      </label>
                      <p className={`text-[11px] mb-2.5 ${textMuted}`}>
                        Normal baatcheet mein Friday friendly rehti hai — romantic tarike se sirf tab baat karegi jab aap khud romantic baat karenge.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              id: 'friend',
                              title: 'Friendly & Sweet',
                              subtitle: 'Warm dosti, jokes & romantic jab aap bolein',
                            },
                            {
                              id: 'partner',
                              title: 'Friday Romantic Ready',
                              subtitle: 'Romantic only when you talk romantically',
                            },
                          ] as { id: RelationshipMode; title: string; subtitle: string }[]
                        ).map((rel) => {
                          const active = (settings.companionRelationshipMode || 'friend') === rel.id;
                          return (
                            <button
                              key={rel.id}
                              type="button"
                              onClick={() => {
                                soundEffects.play('confirm');
                                onUpdateSettings({
                                  ...settings,
                                  companionRelationshipMode: rel.id,
                                });
                              }}
                              className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                                active
                                  ? 'bg-sky-500/15 border-sky-500'
                                  : `${borderSubtle} ${rowHover}`
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span
                                  className={`text-xs font-semibold ${
                                    active ? 'text-sky-400' : textPrimary
                                  }`}
                                >
                                  {rel.title}
                                </span>
                                {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                              </div>
                              <p className={`text-[11px] mt-0.5 ${textMuted}`}>{rel.subtitle}</p>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className={`rounded-xl border px-3 py-2.5 ${borderSubtle}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-semibold ${textPrimary}`}>
                          Jarvis Style · Loyal Best Friend
                        </span>
                        <span className="text-[11px] font-medium text-sky-400">Non-Romantic</span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                        Jarvis hamesha dosti aur smart assistant mode mein baat karta hai. Romantic baaton ke liye Friday chunein.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${isDark ? 'divide-sky-400/10' : 'divide-zinc-200'}`}>
                {actions?.onToggleAutoResearch && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <Globe className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${textSecondary}`} />
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${textPrimary}`}>
                          Auto Live Web Research
                        </div>
                        <p className={`text-xs mt-0.5 ${textMuted}`}>
                          Fetch live web facts, news & prices when questions need current info.
                        </p>
                      </div>
                    </div>
                    {renderSwitch(
                      Boolean(actions.autoResearchEnabled),
                      () => {
                        soundEffects.play('confirm');
                        actions.onToggleAutoResearch?.();
                      },
                      'Toggle Auto Live Web Research'
                    )}
                  </div>
                )}

                {actions?.onOpenAccount && (
                  <button
                    type="button"
                    onClick={() => launchSecondary(actions.onOpenAccount)}
                    className={`w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <User className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${textPrimary}`}>
                          Account & Sync Identity
                        </div>
                        <div className={`text-xs truncate ${textMuted}`}>
                          UID: {authManager.getCustomUid()}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 2. VOICE */}
          {activeSection === 'voice' && (
            <div className="space-y-4">
              {/* Response Mode: Text Only / Text + Voice / Voice Only */}
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div>
                  <div className={`text-sm font-medium ${textPrimary}`}>Response Mode</div>
                  <p className={`text-xs mt-0.5 ${textMuted}`}>
                    {(settings.interactionMode || (settings.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice')) === 'text_only'
                      ? 'Text Only: JARVIS sirf likh kar jawab dega (silent mode).'
                      : (settings.interactionMode || 'text_and_voice') === 'voice_only'
                      ? 'Voice Only: Har jawab Live Voice mode mein bol kar sunayega.'
                      : 'Text + Voice: Chat mein text bhi dikhega aur bol kar bhi sunayega.'}
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'text_only', label: 'Text Only' },
                      { id: 'text_and_voice', label: 'Text + Voice' },
                      { id: 'voice_only', label: 'Voice Only' },
                    ] as { id: InteractionMode; label: string }[]
                  ).map((modeOpt) => {
                    const currentMode: InteractionMode =
                      settings.interactionMode ||
                      (settings.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice');
                    const isActive = currentMode === modeOpt.id;
                    return (
                      <button
                        key={modeOpt.id}
                        type="button"
                        onClick={() => {
                          soundEffects.play('confirm');
                          const speakOn = modeOpt.id !== 'text_only';
                          if (!speakOn) voiceManager.stop();
                          onUpdateSettings({
                            ...settings,
                            interactionMode: modeOpt.id,
                            autoSpeakEnabled: speakOn,
                            autoSpeakExplicitlyDisabled: !speakOn,
                          });
                        }}
                        className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-sky-500/15 border-sky-500 text-sky-400'
                            : `${borderSubtle} ${textSecondary} ${rowHover}`
                        }`}
                      >
                        {modeOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Voice Selection */}
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-sm font-medium ${textPrimary}`}>Assistant Voice</span>
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      setShowAddVoice(!showAddVoice);
                    }}
                    className="text-xs font-medium text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New custom</span>
                  </button>
                </div>

                {showAddVoice && (
                  <div
                    className={`p-3 rounded-xl border space-y-3 ${
                      isDark ? 'bg-[#071126] border-sky-400/14' : 'bg-white border-blue-100'
                    }`}
                  >
                    <input
                      type="text"
                      value={newVoiceName}
                      onChange={(e) => setNewVoiceName(e.target.value)}
                      placeholder="Voice name (e.g. Studio Deep)"
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${inputStyle}`}
                    />
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className={textMuted}>Pitch</span>
                          <span className="tabular-nums">{newVoicePitch.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min="0.6"
                          max="1.4"
                          step="0.05"
                          value={newVoicePitch}
                          onChange={(e) => setNewVoicePitch(parseFloat(e.target.value))}
                          className="w-full accent-sky-400"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className={textMuted}>Speed</span>
                          <span className="tabular-nums">{newVoiceRate.toFixed(2)}x</span>
                        </div>
                        <input
                          type="range"
                          min="0.7"
                          max="1.4"
                          step="0.05"
                          value={newVoiceRate}
                          onChange={(e) => setNewVoiceRate(parseFloat(e.target.value))}
                          className="w-full accent-sky-400"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddVoice(false)}
                        className={`px-3 py-1.5 rounded-lg text-xs ${textMuted} cursor-pointer`}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveCustomVoice}
                        className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium cursor-pointer"
                      >
                        Save Voice
                      </button>
                    </div>
                  </div>
                )}

                {voiceEngineNotice && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
                    <div className="flex items-start gap-2 text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{voiceEngineNotice}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          voiceManager.resetNeuralTtsState();
                          setVoiceEngineNotice('');
                          void voiceManager.previewCurrentSettings(settings.userName);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium cursor-pointer"
                      >
                        Test Again
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          setActiveSection('connected_apps');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-amber-200 hover:bg-amber-500/10 cursor-pointer"
                      >
                        Check Server URL
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {allVoices.map((voice) => {
                    const isSelected = settings.selectedVoiceId === voice.id;
                    const isPreviewing = previewingId === voice.id;
                    return (
                      <div
                        key={voice.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'border-sky-500 bg-sky-500/12'
                            : `${borderSubtle} ${isDark ? 'bg-[#09152c]' : 'bg-white'}`
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectVoice(voice.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className={`text-sm font-medium truncate ${textPrimary}`}>
                              {voice.name}
                            </span>
                            {isSelected && <Check className="w-4 h-4 text-sky-400 shrink-0" />}
                            {isPreviewing && (
                              <span className="text-[11px] font-medium text-sky-400">
                                Playing...
                              </span>
                            )}
                          </div>
                          <p className={`text-xs truncate mt-0.5 ${textMuted}`}>
                            {voice.description}
                          </p>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePreviewVoice(voice)}
                            className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${rowHover} ${
                              isPreviewing ? 'text-sky-400 bg-sky-500/15' : textSecondary
                            }`}
                            aria-label={`Preview ${voice.name}`}
                          >
                            <Play className="w-4 h-4" />
                          </button>
                          {voice.isCustom && (
                            <button
                              type="button"
                              onClick={() => handleDeleteVoice(voice.id)}
                              className="w-9 h-9 rounded-lg flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                              aria-label={`Delete ${voice.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Speed / Pitch / Volume / Style Controls */}
              <div className={`rounded-2xl border p-4 space-y-4 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-medium ${textPrimary}`}>Speech Controls</span>
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      void voiceManager.previewCurrentSettings(settings.userName);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                </div>

                {/* Speaking Style: Calm / Normal / Energetic */}
                <div>
                  <span className={`text-xs block mb-1.5 ${textSecondary}`}>
                    Voice Style (अंदाज़)
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'calm', label: 'Calm (शांत)' },
                        { id: 'normal', label: 'Normal' },
                        { id: 'energetic', label: 'Energetic' },
                      ] as { id: VoiceStyle; label: string }[]
                    ).map((st) => {
                      const active = (settings.voiceStyle || 'normal') === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            voiceManager.setVoiceStyle(st.id);
                            onUpdateSettings({ ...settings, voiceStyle: st.id });
                          }}
                          className={`min-h-[34px] px-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-sky-500/15 border-sky-500 text-sky-400'
                              : `${borderSubtle} ${textSecondary} ${rowHover}`
                          }`}
                        >
                          {st.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={textSecondary}>Speaking Speed</span>
                      <span className={`tabular-nums font-mono ${textMuted}`}>
                        {settings.voiceSpeed.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.6"
                      max="1.5"
                      step="0.05"
                      value={settings.voiceSpeed}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        voiceManager.updateVoiceParameters({ rate: val });
                        onUpdateSettings({ ...settings, voiceSpeed: val });
                      }}
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={textSecondary}>Pitch</span>
                      <span className={`tabular-nums font-mono ${textMuted}`}>
                        {settings.voicePitch.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.6"
                      max="1.5"
                      step="0.05"
                      value={settings.voicePitch}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        voiceManager.updateVoiceParameters({ pitch: val });
                        onUpdateSettings({ ...settings, voicePitch: val });
                      }}
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={textSecondary}>Volume</span>
                      <span className={`tabular-nums font-mono ${textMuted}`}>
                        {Math.round(settings.voiceVolume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.2"
                      max="1.0"
                      step="0.05"
                      value={settings.voiceVolume}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        voiceManager.updateVoiceParameters({ volume: val });
                        onUpdateSettings({ ...settings, voiceVolume: val });
                      }}
                      className="w-full accent-sky-400"
                    />
                  </div>
                </div>
              </div>

              {/* Background Live Listening ON / OFF */}
              <div className={`rounded-2xl border p-4 space-y-2 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-medium ${textPrimary}`}>
                        Background Live Listening
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                          settings.backgroundLiveListeningEnabled !== false
                            ? 'bg-blue-600/12 border-sky-500/35 text-sky-400'
                            : `${borderSubtle} ${textMuted}`
                        }`}
                      >
                        {settings.backgroundLiveListeningEnabled !== false ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textMuted}`}>
                      {settings.backgroundLiveListeningEnabled !== false
                        ? 'ON: Live Mode mein app minimize karne ya YouTube/WhatsApp par jaane par bhi JARVIS mic background mein active rahega.'
                        : 'OFF: JARVIS ko minimize karte hi Live Mode ka background mic band ho jayega (sirf app open rehne par sunega).'}
                    </p>
                  </div>
                  {renderSwitch(
                    settings.backgroundLiveListeningEnabled !== false,
                    () => {
                      soundEffects.play('confirm');
                      onUpdateSettings({
                        ...settings,
                        backgroundLiveListeningEnabled:
                          settings.backgroundLiveListeningEnabled === false,
                      });
                    },
                    'Toggle Background Live Listening'
                  )}
                </div>
              </div>

              {/* Background Live Orb (Floating Mini-Orb) ON / OFF */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-medium ${textPrimary}`}>
                        Background Live Orb
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                          settings.floatingOrbEnabled !== false
                            ? 'bg-blue-600/12 border-sky-500/35 text-sky-400'
                            : `${borderSubtle} ${textMuted}`
                        }`}
                      >
                        {settings.floatingOrbEnabled !== false ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textMuted}`}>
                      {settings.floatingOrbEnabled !== false
                        ? 'ON: App minimize karke YouTube / WhatsApp chalate waqt screen par Floating Live Orb dikhega (Android APK).'
                        : 'OFF: Background mein Floating Live Orb screen par nahi dikhega (mic background state alag se control hoti hai).'}
                    </p>
                  </div>
                  {renderSwitch(
                    settings.floatingOrbEnabled !== false,
                    () => {
                      soundEffects.play('confirm');
                      onUpdateSettings({
                        ...settings,
                        floatingOrbEnabled: settings.floatingOrbEnabled === false,
                      });
                    },
                    'Toggle Background Live Orb'
                  )}
                </div>

                {isNativeAndroid && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        permissionManager.openOverlaySettings();
                      }}
                      className={`min-h-[34px] px-3 rounded-xl border text-xs font-medium cursor-pointer flex items-center gap-1.5 ${
                        overlayGranted
                          ? 'border-sky-400/40 bg-sky-500/12 text-sky-400'
                          : `${borderSubtle} ${rowHover} ${textPrimary}`
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{overlayGranted ? 'Overlay Active' : 'Allow Display Over Apps'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Wake Word ("Hey Jarvis") */}
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>
                      Wake Word (&ldquo;{settings.wakeWord || 'Jarvis'}&rdquo;)
                    </div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      {wakeStatus.listening
                        ? 'Listening for wake phrase'
                        : settings.wakeWordEnabled
                        ? 'Enabled (activates in standby/foreground)'
                        : 'Hands-free wake word is off'}
                    </p>
                  </div>
                  {renderSwitch(
                    settings.wakeWordEnabled,
                    () => {
                      soundEffects.play('click');
                      onUpdateSettings({
                        ...settings,
                        wakeWordEnabled: !settings.wakeWordEnabled,
                      });
                    },
                    'Toggle Wake Word'
                  )}
                </div>

                {wakeStatus.error && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{wakeStatus.error}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {['Jarvis', 'Hey Jarvis', 'Hello Jarvis', 'Ok Jarvis'].map((phrase) => {
                    const active =
                      (settings.wakeWord || 'Jarvis').toLowerCase() === phrase.toLowerCase();
                    return (
                      <button
                        key={phrase}
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          onUpdateSettings({ ...settings, wakeWord: phrase });
                        }}
                        className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-sky-500/15 border-sky-500 text-sky-400'
                            : `${borderSubtle} ${textSecondary} ${rowHover}`
                        }`}
                      >
                        {phrase}
                      </button>
                    );
                  })}
                </div>

                {isNativeAndroid && (
                  <div className={`pt-3 mt-1 border-t space-y-2 ${borderSubtle}`}>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          permissionManager.requestBatteryOptimizationExemption();
                        }}
                        className={`min-h-[34px] px-3 rounded-xl border text-xs font-medium cursor-pointer flex items-center gap-1.5 ${
                          batteryUnrestricted
                            ? 'border-sky-400/40 bg-sky-500/12 text-sky-400'
                            : `${borderSubtle} ${rowHover} ${textPrimary}`
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>
                          {batteryUnrestricted ? 'Battery Unrestricted' : 'Disable Battery Restriction'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Android Default Digital Assistant */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-medium ${textPrimary}`}>
                        Default Digital Assistant (Android)
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          isNativeAndroid && isDefaultAssistant ? 'text-sky-400' : textMuted
                        }`}
                      >
                        {!isNativeAndroid
                          ? 'APK Only'
                          : isDefaultAssistant
                          ? 'Active'
                          : 'Not Default'}
                      </span>
                    </div>
                    <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                      {isNativeAndroid
                        ? isDefaultAssistant
                          ? 'JARVIS aapke phone ka Default Digital Assistant hai — Power/Home hold par launch ho sakta hai.'
                          : 'Power/Home button hold ya Voice Assist se sidha JARVIS kholne ke liye default assistant set karein.'
                        : 'Web/PWA preview mein Android Default Assistant set nahi ho sakta; installed Android APK mein uplabdh hai.'}
                    </p>
                  </div>
                  {isNativeAndroid && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        try {
                          (window as any).JarvisAndroid?.openDefaultAssistantSettings?.();
                        } catch {}
                      }}
                      className="min-h-[36px] shrink-0 px-3 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{isDefaultAssistant ? 'Change in Settings' : 'Set as Default'}</span>
                    </button>
                  )}
                </div>
                <p className={`text-[11px] ${textMuted}`}>
                  Vivo / Funtouch OS: Settings → Apps → Default apps → Digital assistant app → JARVIS
                </p>
              </div>

              {/* Collapsible Advanced Voice, Cloning & Device TTS */}
              <div className={`rounded-2xl border overflow-hidden ${bgGroup} ${borderSubtle}`}>
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setShowAdvancedVoice(!showAdvancedVoice);
                  }}
                  className={`w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-left cursor-pointer ${rowHover}`}
                >
                  <div>
                    <span className={`text-sm font-medium block ${textPrimary}`}>
                      Advanced Voice Options
                    </span>
                    <span className={`text-xs ${textMuted}`}>
                      Voice calibration, experimental pitch match & OS TTS engines
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${textMuted} ${
                      showAdvancedVoice ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showAdvancedVoice && (
                  <div className={`border-t p-4 space-y-5 ${borderSubtle}`}>
                    {/* Voice Calibration / Clone Studio */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className={`text-xs font-semibold ${textPrimary}`}>
                            Voice Calibration (Reply in Your Tone)
                          </div>
                          <p className={`text-[11px] ${textMuted}`}>
                            Record 8–12 seconds or upload a clean voice recording.
                          </p>
                        </div>
                        {settings.clonedVoice &&
                          renderSwitch(
                            Boolean(settings.replyInUserVoiceEnabled),
                            () => handleToggleCloneMode(!settings.replyInUserVoiceEnabled),
                            'Toggle Calibrated User Voice'
                          )}
                      </div>

                      {cloneError && (
                        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                          {cloneError}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {!isRecordingSample ? (
                          <button
                            type="button"
                            onClick={handleStartVoiceRecording}
                            disabled={isAnalyzing}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Mic className="w-3.5 h-3.5" />
                            <span>{isAnalyzing ? 'Analyzing...' : 'Record Sample'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleStopAndAbsorbVoice}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" />
                            <span>Stop ({recordingSeconds}s · {Math.round(recordingAudioLevel * 100)}%)</span>
                          </button>
                        )}

                        <label
                          className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${borderSubtle} ${rowHover} ${textSecondary}`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload Audio</span>
                          <input
                            type="file"
                            accept="audio/*"
                            onChange={handleVoiceFileUpload}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {settings.clonedVoice && (
                        <div
                          className={`p-3 rounded-xl border space-y-3 ${
                            isDark ? 'bg-[#071126] border-sky-400/14' : 'bg-white border-blue-100'
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={
                                isPlayingOriginal ? handleStopOriginalSample : handlePlayOriginalSample
                              }
                              className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${borderSubtle} ${textSecondary}`}
                            >
                              {isPlayingOriginal ? 'Stop Sample' : 'Play Original'}
                            </button>
                            <button
                              type="button"
                              onClick={handleTestClonedVoice}
                              disabled={isTestingClonedVoice}
                              className="px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-400 text-xs font-medium cursor-pointer"
                            >
                              {isTestingClonedVoice ? 'Speaking...' : 'Test Cloned Voice'}
                            </button>
                            <button
                              type="button"
                              onClick={handleDeleteClonedSample}
                              className="px-3 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 text-xs cursor-pointer ml-auto"
                            >
                              Delete
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className={textMuted}>Pitch</span>
                                <span className="tabular-nums">
                                  {settings.clonedVoice.calibratedPitch.toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min="0.7"
                                max="1.35"
                                step="0.02"
                                value={settings.clonedVoice.calibratedPitch}
                                onChange={(e) => handleUpdatePitchTweak(parseFloat(e.target.value))}
                                className="w-full accent-sky-400"
                              />
                            </div>
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className={textMuted}>Rate</span>
                                <span className="tabular-nums">
                                  {settings.clonedVoice.calibratedRate.toFixed(2)}x
                                </span>
                              </div>
                              <input
                                type="range"
                                min="0.75"
                                max="1.3"
                                step="0.02"
                                value={settings.clonedVoice.calibratedRate}
                                onChange={(e) => handleUpdateRateTweak(parseFloat(e.target.value))}
                                className="w-full accent-sky-400"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Experimental Voice Pitch Comparison */}
                    <div className={`border-t pt-4 space-y-3 ${borderSubtle}`}>
                      <div className="flex items-center justify-between">
                        <div>
                          <div className={`text-xs font-semibold ${textPrimary}`}>
                            Experimental Wake Pitch Match
                          </div>
                          <p className={`text-[11px] ${textMuted}`}>
                            Local pitch calibration (experimental, not biometric security).
                          </p>
                        </div>
                        {settings.voiceMatchProfile?.enrolled &&
                          renderSwitch(
                            Boolean(settings.voiceMatchEnabled),
                            () =>
                              onUpdateSettings({
                                ...settings,
                                voiceMatchEnabled: !settings.voiceMatchEnabled,
                              }),
                            'Toggle Experimental Voice Match'
                          )}
                      </div>

                      {voiceMatchError && (
                        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                          {voiceMatchError}
                        </div>
                      )}

                      {!isTrainingVoiceMatch ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setVoiceMatchError(null);
                              setIsTrainingVoiceMatch(true);
                              setTrainingPass(1);
                              setTrainingPassSamples([]);
                            }}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
                          >
                            {settings.voiceMatchProfile?.enrolled
                              ? 'Re-calibrate Pitch'
                              : 'Start 2-Pass Calibration'}
                          </button>
                          {settings.voiceMatchProfile?.enrolled && (
                            <>
                              <button
                                type="button"
                                onClick={handleTestLiveVoiceMatch}
                                disabled={isTestingVoiceMatchLive}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-500/15 text-sky-400 text-xs font-medium cursor-pointer"
                              >
                                {isTestingVoiceMatchLive ? 'Listening (3.5s)...' : 'Test Match'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    ...settings,
                                    voiceMatchEnabled: false,
                                    voiceMatchProfile: undefined,
                                  })
                                }
                                className="min-h-[38px] px-3 py-1.5 rounded-xl text-rose-400 text-xs cursor-pointer"
                              >
                                Clear
                              </button>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className={`p-3 rounded-xl border space-y-2 ${borderSubtle}`}>
                          <div className="text-xs font-medium">
                            Pass {trainingPass} of 2 · Say &ldquo;{settings.wakeWord || 'Hey Jarvis'}&rdquo;
                          </div>
                          <div className="flex gap-2">
                            {!isRecordingPass ? (
                              <button
                                type="button"
                                onClick={handleStartPassRecording}
                                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs cursor-pointer"
                              >
                                Record Pass {trainingPass}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleFinishPassRecording}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs cursor-pointer"
                              >
                                Save Pass ({Math.round(trainingAudioLevel * 100)}%)
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setIsTrainingVoiceMatch(false)}
                              className={`px-3 py-1.5 rounded-lg text-xs ${textMuted} cursor-pointer`}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {voiceMatchTestResult && (
                        <div className={`text-xs p-2.5 rounded-xl border ${borderSubtle}`}>
                          {voiceMatchTestResult.verified ? 'Matched' : 'Did not match'} (Score:{' '}
                          {Math.round(voiceMatchTestResult.score * 100)}%)
                        </div>
                      )}
                    </div>

                    {/* Opt-in Phone / Offline Voice Backup when Neural Server is Auth Blocked or Offline */}
                    <div className={`border-t pt-4 flex items-center justify-between gap-3 ${borderSubtle}`}>
                      <div>
                        <div className={`text-xs font-semibold ${textPrimary}`}>
                          Phone / Offline Voice Backup
                        </div>
                        <p className={`text-[11px] mt-0.5 leading-relaxed ${textMuted}`}>
                          Default OFF rehta hai taaki online Neural Voice hi chale. Agar Remote Server Auth Blocked (302) ya offline ho, to isko ON karne par phone ki native voice se automatic bolna shuru ho jayega.
                        </p>
                      </div>
                      {renderSwitch(
                        Boolean(settings.allowOfflineDeviceVoiceFallback),
                        () => {
                          const nextVal = !settings.allowOfflineDeviceVoiceFallback;
                          soundEffects.play('confirm');
                          try {
                            localStorage.setItem(
                              'jarvis_phone_voice_user_pref_v1',
                              nextVal ? 'enabled' : 'disabled'
                            );
                          } catch {}
                          voiceManager.unlockAudio();
                          voiceManager.setAllowOfflineDeviceFallback(nextVal);
                          onUpdateSettings({
                            ...settings,
                            allowOfflineDeviceVoiceFallback: nextVal,
                          });
                        },
                        'Toggle Phone Voice Backup'
                      )}
                    </div>
                  </div>
                )}

                {/* Custom Voice Studio (Consent-gated Recording, Clone Server & Engine Specs) */}
                {actions?.onOpenVoiceStudio && (
                  <button
                    type="button"
                    onClick={() => launchSecondary(actions.onOpenVoiceStudio)}
                    className={`w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer border-t ${borderSubtle} ${rowHover}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Mic className="w-[18px] h-[18px] text-cyan-400 shrink-0" />
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${textPrimary}`}>
                          Open Custom Voice Studio
                        </div>
                        <div className={`text-xs truncate ${textMuted}`}>
                          Record voice, consent gate, clone server &amp; Hindi/Hinglish/English specs
                        </div>
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. APPEARANCE */}
          {activeSection === 'appearance' && (
            <div className="space-y-4">
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <span className={`text-sm font-medium block ${textPrimary}`}>Color Theme</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'light' as ThemeMode, label: 'Light', icon: Sun },
                    { id: 'dark' as ThemeMode, label: 'Dark', icon: Moon },
                    { id: 'system' as ThemeMode, label: 'System', icon: Monitor },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = themeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          soundEffects.play('confirm');
                          themeManager.setThemeMode(opt.id);
                          onUpdateSettings({ ...settings, themeMode: opt.id });
                        }}
                        className={`min-h-[52px] rounded-xl border flex flex-col items-center justify-center gap-1 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-sky-500/15 border-sky-500 text-sky-400'
                            : `${borderSubtle} ${textSecondary} ${rowHover}`
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>UI Sound Effects</div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      Subtle confirmation chimes (microphone chimes stay disabled)
                    </p>
                  </div>
                  {renderSwitch(
                    settings.soundEffects,
                    () => {
                      const next = !settings.soundEffects;
                      soundEffects.setEnabled(next);
                      onUpdateSettings({ ...settings, soundEffects: next });
                    },
                    'Toggle UI Sound Effects'
                  )}
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>Haptic Feedback</div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      Light vibration feedback on supported Android devices
                    </p>
                  </div>
                  {renderSwitch(
                    settings.hapticFeedback,
                    () =>
                      onUpdateSettings({
                        ...settings,
                        hapticFeedback: !settings.hapticFeedback,
                      }),
                    'Toggle Haptic Feedback'
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. NOTIFICATIONS & REMINDERS */}
          {activeSection === 'notifications' && (
            <div className="space-y-4">
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>
                      Schedule Reminder / Alarm
                    </div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      {isNativeAndroid
                        ? 'Uses Android AlarmManager for background notifications.'
                        : 'Web/PWA reminders trigger while this tab stays open.'}
                    </p>
                  </div>
                  {isNativeAndroid && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        (window as any).JarvisAndroid?.openExactAlarmSettings?.();
                      }}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer shrink-0 ${borderSubtle} ${rowHover} ${textPrimary}`}
                    >
                      Exact Alarm
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newReminderTitle}
                    onChange={(e) => setNewReminderTitle(e.target.value)}
                    placeholder="Reminder note (e.g. Drink water)"
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputStyle}`}
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={newReminderMinutes}
                      onChange={(e) =>
                        setNewReminderMinutes(Math.max(1, Number(e.target.value) || 5))
                      }
                      aria-label="Minutes from now"
                      className={`w-20 rounded-xl border px-3 py-2 text-xs text-center focus:outline-none ${inputStyle}`}
                    />
                    <span className={`text-xs ${textMuted}`}>min</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const title = newReminderTitle.trim() || 'Reminder';
                        soundEffects.play('confirm');
                        await reminderManager.scheduleReminder(
                          title,
                          Date.now() + newReminderMinutes * 60_000
                        );
                        setNewReminderTitle('');
                      }}
                      className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer shrink-0"
                    >
                      Set
                    </button>
                  </div>
                </div>
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-sm font-medium ${textPrimary}`}>
                    Scheduled ({reminders.length})
                  </span>
                  {reminders.some((r) => r.status !== 'scheduled') && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        reminderManager.clearCompletedReminders();
                      }}
                      className={`text-xs hover:underline cursor-pointer ${textMuted}`}
                    >
                      Clear completed
                    </button>
                  )}
                </div>

                {reminders.length === 0 ? (
                  <p className={`text-xs py-2 ${textMuted}`}>No reminders scheduled yet.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {reminders.map((rem) => (
                      <div
                        key={rem.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${borderSubtle}`}
                      >
                        <div className="min-w-0">
                          <div className={`text-xs font-medium truncate ${textPrimary}`}>
                            {rem.title}
                          </div>
                          <div className={`text-[11px] flex items-center gap-1.5 mt-0.5 ${textMuted}`}>
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>
                              {new Date(rem.triggerAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              ·{' '}
                              {rem.status === 'triggered'
                                ? 'Triggered'
                                : rem.status === 'cancelled'
                                ? 'Cancelled'
                                : 'Scheduled'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            reminderManager.deleteReminder(rem.id);
                          }}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                          aria-label="Delete reminder"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Price Watch Alerts Card */}
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>
                      Price Watch Alerts ({priceWatches.length})
                    </div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      {isNativeAndroid
                        ? 'Periodic background checks via WorkManager + instant manual check.'
                        : 'Live verified retailer checks while online.'}
                    </p>
                  </div>
                  {priceWatches.length > 0 && (
                    <button
                      type="button"
                      disabled={isCheckingPrices}
                      onClick={async () => {
                        soundEffects.play('click');
                        setIsCheckingPrices(true);
                        setPriceCheckNotice(null);
                        const res = await priceWatchManager.checkNow();
                        setPriceCheckNotice(res.message);
                        setIsCheckingPrices(false);
                      }}
                      className="min-h-[34px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isCheckingPrices ? 'Checking...' : 'Check All'}
                    </button>
                  )}
                </div>

                {priceCheckNotice && (
                  <div className="p-2.5 rounded-xl bg-sky-500/12 border border-sky-400/30 text-sky-400 text-xs flex items-center justify-between gap-2">
                    <span>{priceCheckNotice}</span>
                    <button
                      type="button"
                      onClick={() => setPriceCheckNotice(null)}
                      className="text-xs font-medium cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newWatchProduct}
                    onChange={(e) => setNewWatchProduct(e.target.value)}
                    placeholder="Product (e.g. iPhone 15 128GB)"
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputStyle}`}
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      value={newWatchPrice}
                      onChange={(e) => setNewWatchPrice(e.target.value)}
                      placeholder="Target ₹"
                      aria-label="Target Price"
                      className={`w-24 rounded-xl border px-3 py-2 text-xs text-center focus:outline-none ${inputStyle}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const prod = newWatchProduct.trim();
                        const target = Number(newWatchPrice);
                        if (!prod || !Number.isFinite(target) || target <= 0) return;
                        soundEffects.play('confirm');
                        priceWatchManager.add(prod, target);
                        void priceWatchManager.requestNotificationPermission();
                        setNewWatchProduct('');
                        setNewWatchPrice('');
                      }}
                      className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer shrink-0"
                    >
                      Watch
                    </button>
                  </div>
                </div>

                {priceWatches.length === 0 ? (
                  <p className={`text-xs py-1 ${textMuted}`}>
                    No active price alerts. Add a product &amp; target price above.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {priceWatches.map((pw) => (
                      <div
                        key={pw.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${borderSubtle}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-medium truncate ${textPrimary}`}>
                              {pw.product}
                            </span>
                            <span
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                                pw.status === 'target-reached'
                                  ? 'bg-sky-500/15 text-sky-400'
                                  : isDark
                                  ? 'bg-sky-400/10 text-slate-300'
                                  : 'bg-blue-100 text-slate-700'
                              }`}
                            >
                              {pw.status === 'target-reached' ? 'Target Reached' : 'Watching'}
                            </span>
                          </div>
                          <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                            Target: ₹{pw.targetPrice.toLocaleString('en-IN')}
                            {pw.lastObservedPrice
                              ? ` · Last: ₹${pw.lastObservedPrice.toLocaleString('en-IN')}`
                              : ''}
                            {pw.lastCheckNote ? ` · ${pw.lastCheckNote}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isCheckingPrices}
                            onClick={async () => {
                              soundEffects.play('click');
                              setIsCheckingPrices(true);
                              const res = await priceWatchManager.checkNow(pw.id);
                              setPriceCheckNotice(res.message);
                              setIsCheckingPrices(false);
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${borderSubtle} ${rowHover} ${textSecondary}`}
                          >
                            Check
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              priceWatchManager.remove(pw.id);
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                            aria-label={`Remove ${pw.product}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Live Phone Notifications Card */}
              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>
                      Phone Notification Reader ({phoneNotifications.filter((n) => n.unread).length} unread)
                    </div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      {isNativeAndroid
                        ? whatsAppNotificationManager.isNotificationAccessGranted()
                          ? 'Android Notification Listener active.'
                          : 'Enable Android Notification Access to read status bar alerts.'
                        : 'Synced status-bar notifications & web inbox alerts.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isNativeAndroid &&
                      !whatsAppNotificationManager.isNotificationAccessGranted() && (
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            whatsAppNotificationManager.openNotificationAccessSettings();
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Enable Access
                        </button>
                      )}
                    {phoneNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          whatsAppNotificationManager.clearAllNotifications();
                        }}
                        className={`text-xs hover:underline cursor-pointer ${textMuted}`}
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                </div>

                {phoneNotifications.length === 0 ? (
                  <p className={`text-xs py-1 ${textMuted}`}>No captured app notifications right now.</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {phoneNotifications.slice(0, 12).map((notif) => (
                      <div
                        key={notif.id}
                        className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 ${borderSubtle}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-medium truncate ${textPrimary}`}>
                              {notif.appName} · {notif.senderName}
                            </span>
                            {notif.unread && (
                              <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                            )}
                          </div>
                          <p className={`text-[11px] truncate mt-0.5 ${textMuted}`}>
                            {notif.messages[notif.messages.length - 1]}
                          </p>
                        </div>
                        {notif.unread && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              whatsAppNotificationManager.markAsRead(notif.id);
                            }}
                            className={`px-2 py-1 rounded-lg border text-[10px] cursor-pointer shrink-0 ${borderSubtle} ${textMuted}`}
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. MEMORY */}
          {activeSection === 'memory' && (
            <div className="space-y-4">
              <div className={`rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 ${bgGroup} ${borderSubtle}`}>
                <div>
                  <div className={`text-sm font-medium ${textPrimary}`}>Personal Memory</div>
                  <p className={`text-xs mt-0.5 ${textMuted}`}>
                    Stored locally on your device. Powers personalized context across chats.
                  </p>
                </div>
                {renderSwitch(
                  memoryEnabled,
                  () => {
                    soundEffects.play('confirm');
                    personalMemoryManager.setMemoryEnabled(!memoryEnabled);
                  },
                  'Toggle Personal Memory'
                )}
              </div>

              <div className={`rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 ${bgGroup} ${borderSubtle} ${!memoryEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                <div>
                  <div className={`text-sm font-medium ${textPrimary}`}>Auto-Learn from Conversations</div>
                  <p className={`text-xs mt-0.5 ${textMuted}`}>
                    Automatically remembers personal facts, likes &amp; key dates (passwords &amp; OTPs are never saved).
                  </p>
                </div>
                {renderSwitch(
                  autoMemoryEnabled,
                  () => {
                    soundEffects.play('confirm');
                    personalMemoryManager.setAutoMemoryEnabled(!autoMemoryEnabled);
                  },
                  'Toggle Auto-Learn Memory'
                )}
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <span className={`text-sm font-medium block ${textPrimary}`}>Add Memory</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newMemoryText}
                    onChange={(e) => setNewMemoryText(e.target.value)}
                    placeholder="e.g. Mera office Jaipur me hai"
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputStyle}`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newMemoryText.trim();
                      if (!clean) return;
                      soundEffects.play('confirm');
                      personalMemoryManager.saveMemory(clean, 'personal', true, 'manual');
                      setNewMemoryText('');
                    }}
                    className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer shrink-0"
                  >
                    Save
                  </button>
                </div>
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className={`text-sm font-medium ${textPrimary}`}>
                    Saved Memories ({memories.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportAllData}
                      className={`text-xs px-2.5 py-1 rounded-lg border cursor-pointer flex items-center gap-1 ${borderSubtle} ${textSecondary} ${rowHover}`}
                    >
                      <Download className="w-3 h-3" />
                      <span>Export</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => importBackupRef.current?.click()}
                      className={`text-xs px-2.5 py-1 rounded-lg border cursor-pointer flex items-center gap-1 ${borderSubtle} ${textSecondary} ${rowHover}`}
                    >
                      <Upload className="w-3 h-3" />
                      <span>Import</span>
                    </button>
                    {memories.length > 0 &&
                      (!confirmClearMemories ? (
                        <button
                          type="button"
                          onClick={() => setConfirmClearMemories(true)}
                          className="text-xs text-rose-400 hover:underline cursor-pointer"
                        >
                          Clear all
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              personalMemoryManager.clearAllMemories();
                              setConfirmClearMemories(false);
                            }}
                            className="text-xs font-medium text-rose-400 hover:underline cursor-pointer"
                          >
                            Confirm clear
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearMemories(false)}
                            className={`text-xs ${textMuted} cursor-pointer`}
                          >
                            Cancel
                          </button>
                        </div>
                      ))}
                  </div>
                </div>

                {memoryBackupNotice && (
                  <p className="text-xs text-sky-400">{memoryBackupNotice}</p>
                )}

                {memories.length > 2 && (
                  <div className="relative">
                    <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${textMuted}`} />
                    <input
                      type="text"
                      value={memorySearchQuery}
                      onChange={(e) => setMemorySearchQuery(e.target.value)}
                      placeholder="Search saved memories..."
                      className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs focus:outline-none ${inputStyle}`}
                    />
                  </div>
                )}

                {memories.length === 0 ? (
                  <p className={`text-xs py-2 ${textMuted}`}>
                    No memories saved yet. Say &ldquo;Remember that...&rdquo; or add one above.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {memories
                      .filter((m) =>
                        !memorySearchQuery.trim() ||
                        m.content.toLowerCase().includes(memorySearchQuery.trim().toLowerCase()) ||
                        m.category.toLowerCase().includes(memorySearchQuery.trim().toLowerCase())
                      )
                      .map((mem) => (
                      <div
                        key={mem.id}
                        className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${borderSubtle}`}
                      >
                        <div className="min-w-0">
                          <div className={`text-xs ${textPrimary}`}>{mem.content}</div>
                          <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                            {mem.category} · {mem.source === 'auto' ? 'Auto-learned' : 'Saved'} · {new Date(mem.updatedAt).toLocaleDateString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            personalMemoryManager.deleteMemory(mem.id);
                          }}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                          aria-label="Delete memory"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. CONNECTED APPS */}
          {activeSection === 'connected_apps' && (
            <div className="space-y-4">
              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                {/* Gmail OAuth */}
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Mail className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                    <div className="min-w-0">
                      <div className={`text-sm font-medium ${textPrimary}`}>Gmail Inbox</div>
                      <div className={`text-xs truncate ${textMuted}`}>
                        {gmailConnected ? 'Connected via Google OAuth' : 'Not connected'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleGmail}
                    disabled={gmailLoading}
                    className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-medium cursor-pointer shrink-0 ${
                      gmailConnected
                        ? 'border-rose-500/40 text-rose-400 hover:bg-rose-500/10'
                        : 'bg-blue-600 border-sky-500 text-white'
                    }`}
                  >
                    {gmailLoading ? 'Wait...' : gmailConnected ? 'Disconnect' : 'Connect'}
                  </button>
                </div>

                {/* Android Installed Apps */}
                {actions?.onOpenInstalledApps && (
                  <button
                    type="button"
                    onClick={() => launchSecondary(actions.onOpenInstalledApps)}
                    className={`w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Grid className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${textPrimary}`}>
                          Installed Android Apps
                        </div>
                        <div className={`text-xs truncate ${textMuted}`}>
                          Inspect launchable packages & deep-link capabilities
                        </div>
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
                  </button>
                )}

                {/* Offline AI & Local Model Manager */}
                {actions?.onOpenOfflineMode && (
                  <button
                    type="button"
                    onClick={() => launchSecondary(actions.onOpenOfflineMode)}
                    className={`w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <WifiOff className="w-[18px] h-[18px] text-cyan-400 shrink-0" />
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${textPrimary}`}>
                          Offline AI &amp; Local Model Manager
                        </div>
                        <div className={`text-xs truncate ${textMuted}`}>
                          Online/Auto/Offline mode, local models, llama-server &amp; private notes
                        </div>
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
                  </button>
                )}
              </div>

              <div className={`text-[11px] font-medium uppercase tracking-wider px-1 ${textMuted}`}>
                AI Server Connection (APK / Remote)
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <Globe className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${textSecondary}`} />
                    <div className="min-w-0">
                      <div className={`text-sm font-medium ${textPrimary}`}>
                        JARVIS AI Backend Status
                      </div>
                      <div className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                        {isProbingServer
                          ? 'Server connection check ho raha hai...'
                          : serverProbe &&
                            !serverProbe.ok &&
                            isNativeWebViewContext() &&
                            !hasCustomApiOriginOverride() &&
                            (serverProbe.errorType === 'auth' || serverProbe.errorType === 'not_found')
                          ? 'Bina website link ke Local Commands, Photo Studio, Open-Meteo Weather, Wikipedia aur Phone Voice active hain. Optional Cloud AI Server ke liye neeche apna public HTTPS URL daal sakte hain.'
                          : serverProbe
                          ? serverProbe.reason
                          : 'Remote server connection verify karein.'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 ${
                      serverProbe?.ok && serverProbe.aiConfigured !== false
                        ? 'bg-sky-500/15 text-cyan-400 border border-sky-400/30'
                        : serverProbe &&
                          !serverProbe.ok &&
                          isNativeWebViewContext() &&
                          !hasCustomApiOriginOverride() &&
                          (serverProbe.errorType === 'auth' || serverProbe.errorType === 'not_found')
                        ? 'bg-sky-500/15 text-cyan-400 border border-sky-400/30'
                        : serverProbe?.errorType === 'auth'
                        ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                        : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                    }`}
                  >
                    {isProbingServer
                      ? 'Checking...'
                      : serverProbe?.ok
                      ? serverProbe.aiConfigured === false
                        ? 'Key Missing'
                        : 'Online'
                      : serverProbe &&
                        isNativeWebViewContext() &&
                        !hasCustomApiOriginOverride() &&
                        (serverProbe.errorType === 'auth' || serverProbe.errorType === 'not_found')
                      ? 'Direct Mode'
                      : serverProbe?.errorType === 'auth'
                      ? 'Auth Blocked'
                      : serverProbe?.errorType === 'not_found' || serverProbe?.notFoundOrAuthBlocked
                      ? '404 / Not Public'
                      : serverProbe?.errorType === 'quota'
                      ? 'Quota Full'
                      : serverProbe?.errorType === 'timeout'
                      ? 'Timeout'
                      : serverProbe?.errorType === 'offline'
                      ? 'Offline'
                      : 'Unreachable'}
                  </span>
                </div>

                <div className="space-y-2">
                  <label className={`block text-[11px] font-medium ${textSecondary}`}>
                    Remote Backend Origin URL (APK ke liye)
                  </label>
                  <input
                    type="url"
                    value={serverUrlInput}
                    onChange={(e) => {
                      setServerUrlInput(e.target.value);
                      if (serverUrlNotice) setServerUrlNotice(null);
                    }}
                    placeholder={getDefaultRemoteApiOrigin()}
                    className={`w-full min-h-[40px] px-3 rounded-xl border text-xs outline-none ${inputStyle}`}
                  />
                  {serverUrlNotice && (
                    <p className="text-[11px] text-amber-400 leading-relaxed">{serverUrlNotice}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        const cleaned = serverUrlInput.trim().replace(/\/+$/, '');
                        if (!/^https?:\/\//i.test(cleaned)) {
                          setServerUrlNotice('Valid URL daalein jo https:// ya http:// se shuru ho.');
                          return;
                        }
                        try {
                          const parsed = new URL(cleaned);
                          if (!parsed.hostname) {
                            setServerUrlNotice('Valid server hostname daalein.');
                            return;
                          }
                        } catch {
                          setServerUrlNotice('Server URL ka format sahi nahi hai.');
                          return;
                        }
                        setServerUrlNotice(
                          /^http:\/\//i.test(cleaned)
                            ? 'Warning: Android APK mein plain http:// (LAN ke alawa) block ho sakta hai — HTTPS URL preferred hai.'
                            : null
                        );
                        setCustomApiOrigin(cleaned);
                        try {
                          (window as any).JarvisAndroid?.setLiveApiOrigin?.(cleaned);
                        } catch {}
                        voiceManager.resetNeuralTtsState();
                        void runServerHealthProbe(cleaned);
                      }}
                      className="min-h-[36px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer"
                    >
                      Save & Test
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        voiceManager.resetNeuralTtsState();
                        void runServerHealthProbe();
                      }}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${borderSubtle} ${textSecondary} ${rowHover}`}
                    >
                      Test Current
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        const def = getDefaultRemoteApiOrigin();
                        setServerUrlNotice(null);
                        setCustomApiOrigin(null);
                        setServerUrlInput(def);
                        try {
                          (window as any).JarvisAndroid?.setLiveApiOrigin?.(def);
                        } catch {}
                        voiceManager.resetNeuralTtsState();
                        void runServerHealthProbe(def);
                      }}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${borderSubtle} ${textMuted} ${rowHover}`}
                    >
                      Reset Default
                    </button>
                  </div>
                  {serverProbe && !serverProbe.ok && !settings.allowOfflineDeviceVoiceFallback && (
                    <div
                      className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                        isDark
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}
                    >
                      <div className="text-[11px] leading-relaxed">
                        Server {serverProbe.errorType === 'auth' ? 'Auth Blocked' : 'unreachable'} hai, isliye Neural Voice abhi play nahi ho paa rahi. Automatic bolne ke liye Phone Voice Backup ON karein:
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('confirm');
                          try {
                            localStorage.setItem('jarvis_phone_voice_user_pref_v1', 'enabled');
                          } catch {}
                          voiceManager.unlockAudio();
                          voiceManager.setAllowOfflineDeviceFallback(true);
                          onUpdateSettings({
                            ...settings,
                            allowOfflineDeviceVoiceFallback: true,
                            autoSpeakEnabled: true,
                            interactionMode:
                              settings.interactionMode === 'text_only'
                                ? 'text_and_voice'
                                : settings.interactionMode || 'text_and_voice',
                          });
                          void voiceManager.speak('Phone Voice Backup ON ho gaya hai.');
                        }}
                        className="shrink-0 min-h-[34px] px-3 rounded-lg bg-blue-600 text-white text-xs font-medium cursor-pointer"
                      >
                        Enable Phone Voice
                      </button>
                    </div>
                  )}
                  <p className={`text-[11px] leading-relaxed ${textMuted}`}>
                    Note: AI Studio ki default <code className="font-mono">ais-pre-...</code> URL browser cookie auth-gate ke peeche rehti hai (<code className="font-mono">HTTP 302 Auth Blocked</code>), isliye installed APK uspar direct connect nahi kar sakti. Full online Gemini AI + Neural Voice ke liye <code className="font-mono">server.ts</code> ko public Cloud Run / Render / Railway / Cloudflare Tunnel HTTPS URL par host karke yahan save karein — ya offline/local commands ke saath automatic bolne ke liye upar <strong>Phone Voice Backup</strong> ON karein.
                  </p>
                </div>
              </div>

              <div className={`text-[11px] font-medium uppercase tracking-wider px-1 ${textMuted}`}>
                Connected Tools
              </div>

              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                {[
                  {
                    label: 'AI Call Assistant (Incoming Calls)',
                    subtitle: 'Caller ID, permission-based answer & AI voice scripts',
                    icon: PhoneIncoming,
                    action: actions?.onOpenCallAssistant,
                  },
                  {
                    label: 'Phone Dialer & Contacts',
                    subtitle: 'Place voice-confirmed calls',
                    icon: Phone,
                    action: actions?.onOpenCallHUD,
                  },
                  {
                    label: 'Offline Music Player',
                    subtitle: 'Play device MP3 tracks & local audio',
                    icon: Music,
                    action: actions?.onOpenMusicPlayer,
                  },
                  {
                    label: 'Phone Gallery Search',
                    subtitle: 'Search & analyze device photos',
                    icon: Images,
                    action: actions?.onOpenGallery,
                  },
                  {
                    label: 'Knowledge Vault',
                    subtitle: 'Saved notes, habits & goals',
                    icon: Sparkles,
                    action: actions?.onOpenVault,
                  },
                  {
                    label: 'Automations & Routines',
                    subtitle: 'Custom voice triggers & sequences',
                    icon: Zap,
                    action: actions?.onOpenAutomations,
                  },
                  {
                    label: 'Mission Control',
                    subtitle: 'Overview of tasks & modules',
                    icon: Sliders,
                    action: actions?.onOpenMissionControl,
                  },
                ]
                  .filter((item) => Boolean(item.action))
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => launchSecondary(item.action)}
                        className={`w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                          <div className="min-w-0">
                            <div className={`text-sm font-medium ${textPrimary}`}>{item.label}</div>
                            <div className={`text-xs truncate ${textMuted}`}>{item.subtitle}</div>
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* 7. PERMISSIONS */}
          {activeSection === 'permissions' && (
            <div className="space-y-4">
              {permissionNotice && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start justify-between gap-2">
                  <span>{permissionNotice}</span>
                  <button
                    type="button"
                    onClick={() => setPermissionNotice(null)}
                    className="text-xs font-medium px-2 py-0.5 rounded bg-amber-500/20 cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-xs ${textMuted}`}>
                  {grantedPermCount} of {permissionsList.length} permissions enabled
                </span>
                <div className="flex items-center gap-2">
                  {isNativeAndroid && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        permissionManager.openNativeAppSettings();
                      }}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
                    >
                      Android Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleGrantSafeDefaults}
                    className="min-h-[36px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer"
                  >
                    Allow Safe Defaults
                  </button>
                </div>
              </div>

              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                {permissionsList.map((perm) => (
                  <div
                    key={perm.key}
                    className="px-4 py-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-medium ${textPrimary}`}>{perm.title}</span>
                        <span
                          className={`text-[11px] font-medium ${
                            perm.granted ? 'text-sky-400' : textMuted
                          }`}
                        >
                          {perm.granted ? 'Granted' : 'Off'}
                        </span>
                      </div>
                      <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                        {perm.description}
                      </p>
                    </div>
                    <div className="pt-0.5 shrink-0">
                      {renderSwitch(
                        perm.granted,
                        () => handleTogglePermission(perm.key, perm.granted),
                        `Toggle ${perm.title}`
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Android Default Digital Assistant */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-medium ${textPrimary}`}>
                        Default Digital Assistant App
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          isNativeAndroid && isDefaultAssistant ? 'text-sky-400' : textMuted
                        }`}
                      >
                        {!isNativeAndroid
                          ? 'APK Only'
                          : isDefaultAssistant
                          ? 'Active on Android'
                          : 'Not Default'}
                      </span>
                    </div>
                    <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                      {isNativeAndroid
                        ? isDefaultAssistant
                          ? 'JARVIS system Digital Assistant ke roop mein set hai.'
                          : 'Android Default Apps screen kholkar JARVIS ko system Digital Assistant chunein.'
                        : 'Browser preview Android system RoleManager / VoiceInteractionService expose nahi karta; yeh Android APK mein kaam karta hai.'}
                    </p>
                  </div>
                  {isNativeAndroid && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        try {
                          (window as any).JarvisAndroid?.openDefaultAssistantSettings?.();
                        } catch {}
                      }}
                      className="min-h-[36px] shrink-0 px-3 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{isDefaultAssistant ? 'Manage' : 'Set as Default Assistant'}</span>
                    </button>
                  )}
                </div>
                <p className={`text-[11px] ${textMuted}`}>
                  Vivo V2065 Path: Settings → Apps → Default apps → Digital assistant app → JARVIS
                </p>
              </div>

              {isNativeAndroid && (
                <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-medium ${textPrimary}`}>
                          Unrestricted Background Battery (Vivo V2065)
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            batteryUnrestricted ? 'text-sky-400' : textMuted
                          }`}
                        >
                          {batteryUnrestricted ? 'Unrestricted' : 'Optimized'}
                        </span>
                      </div>
                      <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                        Doosri apps kholne ke baad background Wake-Word service ko Vivo system kill hone se bachane ke liye Unrestricted chunein.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        permissionManager.requestBatteryOptimizationExemption();
                      }}
                      className="min-h-[36px] shrink-0 px-3 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer"
                    >
                      {batteryUnrestricted ? 'Manage' : 'Allow'}
                    </button>
                  </div>
                </div>
              )}

              {/* AI Call Assistant (Incoming Calls & Permission-Based Answer) */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm font-medium ${textPrimary}`}>
                        AI Call Assistant (Incoming Calls)
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          !isNativeAndroid
                            ? textMuted
                            : permissionsList.find((p) => p.key === 'call_assistant')?.granted
                            ? 'text-sky-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {!isNativeAndroid
                          ? 'APK Only'
                          : permissionsList.find((p) => p.key === 'call_assistant')?.granted
                          ? 'Active'
                          : 'Permission Needed'}
                      </span>
                    </div>
                    <p className={`text-xs mt-0.5 leading-relaxed ${textMuted}`}>
                      Incoming call par caller batata hai aur SIRF aapki anumati se call uthata/decline karta hai. Android 12 par speakerphone + AI voice scripts support karta hai.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {actions?.onOpenCallAssistant && (
                    <button
                      type="button"
                      onClick={() => launchSecondary(actions.onOpenCallAssistant)}
                      className="min-h-[36px] px-3 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer"
                    >
                      Open Call Assistant
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      soundEffects.play('click');
                      const res = await permissionManager.ensureCallAssistantPermissions();
                      setPermissionsList(permissionManager.getAll());
                      if (!res.granted) {
                        setPermissionNotice(
                          res.message ||
                            'Phone State aur Answer Phone Calls permission allow karein.'
                        );
                      } else {
                        setPermissionNotice('AI Call Assistant permissions active hain.');
                      }
                    }}
                    className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
                  >
                    Allow Call Permissions
                  </button>
                </div>
              </div>

              {/* Collapsible Advanced Android Accessibility */}
              <div className={`rounded-2xl border overflow-hidden ${bgGroup} ${borderSubtle}`}>
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setShowAdvancedAccessibility(!showAdvancedAccessibility);
                  }}
                  className={`w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-left cursor-pointer ${rowHover}`}
                >
                  <div>
                    <span className={`text-sm font-medium block ${textPrimary}`}>
                      Advanced Android Accessibility (Optional)
                    </span>
                    <span className={`text-xs ${textMuted}`}>
                      Only for on-screen automation · JARVIS works normally without it
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${textMuted} ${
                      showAdvancedAccessibility ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showAdvancedAccessibility && (
                  <div className={`border-t p-4 space-y-3 text-xs ${borderSubtle} ${textMuted}`}>
                    <p className="leading-relaxed">
                      <strong>Without Accessibility (Works Normally):</strong> App opening, Voice
                      Assistant, AI Chat, YouTube search/music links, WhatsApp opening, Calls,
                      Alarms, Reminders, Weather &amp; News.
                    </p>
                    <p className="leading-relaxed">
                      <strong>Only With Optional Accessibility:</strong> Auto-scroll, button click
                      on other apps, screen text reading, YouTube player pause/seek/fullscreen
                      buttons, and reading/auto-typing inside WhatsApp chats.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {isNativeAndroid && (
                        <button
                          type="button"
                          onClick={() =>
                            (window as any).JarvisAndroid?.openAccessibilitySettings?.()
                          }
                          className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer flex items-center gap-1.5 ${borderSubtle} ${textPrimary}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Accessibility Settings</span>
                        </button>
                      )}
                      {actions?.onOpenPermissions && (
                        <button
                          type="button"
                          onClick={() => launchSecondary(actions.onOpenPermissions)}
                          className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer ${borderSubtle} ${textPrimary}`}
                        >
                          Open Detailed Matrix
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 8. DATA & PRIVACY */}
          {activeSection === 'privacy' && (
            <div className="space-y-4">
              {privacyNotice && (
                <div className="p-3 rounded-xl bg-sky-500/12 border border-sky-400/30 text-sky-400 text-xs flex items-center justify-between">
                  <span>{privacyNotice}</span>
                  <button
                    type="button"
                    onClick={() => setPrivacyNotice(null)}
                    className="text-xs font-medium cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              )}

              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-sm font-medium ${textPrimary}`}>
                      Confirm Sensitive Actions
                    </div>
                    <p className={`text-xs mt-0.5 ${textMuted}`}>
                      Ask before placing calls, sending messages, or opening payments
                    </p>
                  </div>
                  {renderSwitch(
                    confirmSensitiveActions,
                    () => handleToggleConfirmSensitive(!confirmSensitiveActions),
                    'Toggle Confirm Sensitive Actions'
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleExportAllData}
                  className={`w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                >
                  <div className="flex items-center gap-3">
                    <Download className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                    <div>
                      <div className={`text-sm font-medium ${textPrimary}`}>Export Data (JSON)</div>
                      <div className={`text-xs ${textMuted}`}>
                        Download memories, reminders & vault notes
                      </div>
                    </div>
                  </div>
                  <ChevronRight className={`w-4 h-4 ${textMuted}`} />
                </button>

                <button
                  type="button"
                  onClick={() => importBackupRef.current?.click()}
                  className={`w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                >
                  <div className="flex items-center gap-3">
                    <Upload className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                    <div>
                      <div className={`text-sm font-medium ${textPrimary}`}>Import Backup (JSON)</div>
                      <div className={`text-xs ${textMuted}`}>
                        Restore saved memories from an exported JSON file
                      </div>
                    </div>
                  </div>
                  <ChevronRight className={`w-4 h-4 ${textMuted}`} />
                </button>

                <input
                  ref={importBackupRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportBackupFile}
                  className="hidden"
                />

                {actions?.onOpenPrivacy && (
                  <button
                    type="button"
                    onClick={() => launchSecondary(actions.onOpenPrivacy)}
                    className={`w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                  >
                    <div className="flex items-center gap-3">
                      <ShieldCheck className={`w-[18px] h-[18px] shrink-0 ${textSecondary}`} />
                      <div>
                        <div className={`text-sm font-medium ${textPrimary}`}>
                          Privacy & Security Auditor
                        </div>
                        <div className={`text-xs ${textMuted}`}>
                          Review permission & memory governance
                        </div>
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 ${textMuted}`} />
                  </button>
                )}
              </div>

              {/* Destructive Controls */}
              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                {actions?.onClearChatHistory && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-rose-400">Clear Chat History</div>
                      <div className={`text-xs ${textMuted}`}>
                        Remove all stored conversations from this device
                      </div>
                    </div>
                    {!confirmClearChat ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClearChat(true)}
                        className="min-h-[36px] px-3 rounded-xl border border-rose-500/35 text-rose-400 text-xs font-medium cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('confirm');
                            actions.onClearChatHistory?.();
                            setConfirmClearChat(false);
                            setPrivacyNotice('Chat history cleared.');
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearChat(false)}
                          className={`min-h-[36px] px-2.5 text-xs ${textMuted} cursor-pointer`}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-rose-400">Wipe Saved Memories</div>
                    <div className={`text-xs ${textMuted}`}>
                      Permanently delete {memories.length} stored memory items
                    </div>
                  </div>
                  {!confirmClearMemories ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearMemories(true)}
                      disabled={memories.length === 0}
                      className="min-h-[36px] px-3 rounded-xl border border-rose-500/35 text-rose-400 text-xs font-medium cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      Wipe
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('confirm');
                          personalMemoryManager.clearAllMemories();
                          setConfirmClearMemories(false);
                          setPrivacyNotice('All personal memories deleted.');
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-medium cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearMemories(false)}
                        className={`min-h-[36px] px-2.5 text-xs ${textMuted} cursor-pointer`}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                {actions?.onResetSettings && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className={`text-sm font-medium ${textPrimary}`}>
                        Reset Preferences to Defaults
                      </div>
                      <div className={`text-xs ${textMuted}`}>
                        Restore default voice, theme &amp; wake settings (keeps chats &amp; memories)
                      </div>
                    </div>
                    {!confirmResetSettings ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResetSettings(true)}
                        className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium cursor-pointer shrink-0 ${borderSubtle} ${rowHover} ${textPrimary}`}
                      >
                        Reset
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('confirm');
                            actions.onResetSettings?.();
                            setConfirmResetSettings(false);
                            setPrivacyNotice('Preferences reset to defaults.');
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-blue-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetSettings(false)}
                          className={`min-h-[36px] px-2.5 text-xs ${textMuted} cursor-pointer`}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Collapsible Developer & System Tools (hidden by default) */}
              <div className={`rounded-2xl border overflow-hidden ${bgGroup} ${borderSubtle}`}>
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setShowDeveloperTools(!showDeveloperTools);
                  }}
                  className={`w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-left cursor-pointer ${rowHover}`}
                >
                  <div>
                    <span className={`text-sm font-medium block ${textPrimary}`}>
                      Developer & System Tools
                    </span>
                    <span className={`text-xs ${textMuted}`}>
                      Self-coding widgets, diagnostics, standby HUD & APK export
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${textMuted} ${
                      showDeveloperTools ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showDeveloperTools && (
                  <div
                    className={`border-t divide-y ${borderSubtle} ${
                      isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                    }`}
                  >
                    {[
                      {
                        label: 'APK Mod Studio (No-Root)',
                        subtitle: 'Inspect, AI-patch, rebuild/sign & backup APKs via SAF',
                        icon: Package,
                        action: actions?.onOpenApkStudio,
                        enabled: Boolean(actions?.onOpenApkStudio),
                      },
                      {
                        label: 'Self-Coding & Auto-Fix',
                        subtitle: 'Build runtime widgets & diagnose errors',
                        icon: Code2,
                        action: () => actions?.onOpenSelfEvolution?.('features'),
                        enabled: Boolean(actions?.onOpenSelfEvolution),
                      },
                      {
                        label: 'System Diagnostics',
                        subtitle: 'Inspect runtime checks & API health',
                        icon: Activity,
                        action: actions?.onOpenDiagnostics,
                        enabled: Boolean(actions?.onOpenDiagnostics),
                      },
                      {
                        label: 'Voice Typing (Live Captions)',
                        subtitle: 'Continuous dictation & live captions',
                        icon: Mic,
                        action: actions?.onOpenLiveCaptions,
                        enabled: Boolean(actions?.onOpenLiveCaptions),
                      },
                      {
                        label: 'Standby OLED Clock',
                        subtitle: 'Minimal ambient clock & quick triggers',
                        icon: Lock,
                        action: actions?.onOpenStandbyHUD,
                        enabled: Boolean(actions?.onOpenStandbyHUD),
                      },
                      {
                        label: 'Download Project ZIP & APK',
                        subtitle: 'Android Studio build & source archive',
                        icon: Download,
                        action: actions?.onOpenApkModal,
                        enabled: Boolean(actions?.onOpenApkModal),
                      },
                    ]
                      .filter((t) => t.enabled)
                      .map((tool) => {
                        const Icon = tool.icon;
                        return (
                          <button
                            key={tool.label}
                            type="button"
                            onClick={() => launchSecondary(tool.action)}
                            className={`w-full min-h-[50px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${textMuted}`} />
                              <div className="min-w-0">
                                <div className={`text-xs font-medium ${textPrimary}`}>
                                  {tool.label}
                                </div>
                                <div className={`text-[11px] truncate ${textMuted}`}>
                                  {tool.subtitle}
                                </div>
                              </div>
                            </div>
                            <ChevronRight className={`w-4 h-4 shrink-0 ${textMuted}`} />
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 9. ABOUT JARVIS */}
          {activeSection === 'about' && (
            <div className="space-y-4">
              <div className={`rounded-2xl border p-4 space-y-2 ${bgGroup} ${borderSubtle}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-base font-semibold ${textPrimary}`}>JARVIS Assistant</span>
                  <span className={`text-xs font-mono ${textMuted}`}>Android 12 · PWA</span>
                </div>
                <p className={`text-xs leading-relaxed ${textMuted}`}>
                  Personal bilingual Hindi/Hinglish & English AI assistant built with Capacitor 8
                  for Android (`com.jarvis.assistant`) and modern mobile browsers.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className={`rounded-2xl border p-4 space-y-2 ${bgGroup} ${borderSubtle}`}>
                  <div className="font-medium text-sky-400">Works Offline</div>
                  <ul className={`space-y-1.5 list-disc list-inside ${textMuted}`}>
                    <li>Launching installed Android apps</li>
                    <li>Local memories & device reminders</li>
                    <li>Native Android AlarmManager alerts</li>
                    <li>Offline MP3s & local music player</li>
                  </ul>
                </div>
                <div className={`rounded-2xl border p-4 space-y-2 ${bgGroup} ${borderSubtle}`}>
                  <div className={`font-medium ${textPrimary}`}>Requires Internet</div>
                  <ul className={`space-y-1.5 list-disc list-inside ${textMuted}`}>
                    <li>Gemini AI chat & photo analysis</li>
                    <li>Live web search & price checks</li>
                    <li>Gmail inbox via Google OAuth</li>
                    <li>Cloud speech recognition & OCR assets</li>
                  </ul>
                </div>
              </div>

              <div
                className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
                  isDark ? 'divide-sky-400/10' : 'divide-zinc-200'
                }`}
              >
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className={`text-xs font-medium ${textPrimary}`}>Support Email</div>
                    <div className={`text-xs truncate font-mono ${textMuted}`}>
                      {SUPPORT_EMAIL}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(SUPPORT_EMAIL);
                        setCopiedContact('email');
                        setTimeout(() => setCopiedContact(null), 2000);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${borderSubtle} ${textSecondary}`}
                    >
                      {copiedContact === 'email' ? (
                        <Check className="w-3.5 h-3.5 text-sky-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedContact === 'email' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <a
                      href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                        'JARVIS Support'
                      )}`}
                      className="min-h-[34px] px-3 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1"
                    >
                      <Send className="w-3 h-3" />
                      <span>Email</span>
                    </a>
                  </div>
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className={`text-xs font-medium ${textPrimary}`}>WhatsApp Support</div>
                    <div className={`text-xs font-mono ${textMuted}`}>+91 {SUPPORT_WHATSAPP}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(SUPPORT_WHATSAPP);
                        setCopiedContact('phone');
                        setTimeout(() => setCopiedContact(null), 2000);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${borderSubtle} ${textSecondary}`}
                    >
                      {copiedContact === 'phone' ? (
                        <Check className="w-3.5 h-3.5 text-sky-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedContact === 'phone' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <a
                      href={`https://wa.me/91${SUPPORT_WHATSAPP}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[34px] px-3 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1"
                    >
                      <MessageSquare className="w-3 h-3" />
                      <span>Chat</span>
                    </a>
                  </div>
                </div>

                {actions?.onOpenHelp && (
                  <button
                    type="button"
                    onClick={() => launchSecondary(actions.onOpenHelp)}
                    className={`w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${rowHover}`}
                  >
                    <div className="flex items-center gap-3">
                      <HelpCircle className={`w-4 h-4 shrink-0 ${textMuted}`} />
                      <span className={`text-xs font-medium ${textPrimary}`}>
                        Help & Quick Commands Guide
                      </span>
                    </div>
                    <ChevronRight className={`w-4 h-4 ${textMuted}`} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
