import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  ArrowUp,
  AudioLines,
  Camera,
  FileText,
  ImagePlus,
  Mic,
  MicOff,
  Plus,
  ScanText,
  Square,
  Terminal,
  Volume2,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';

import {
  AppPermissionKey,
  ChatMessage,
  CompanionPersona,
  JarvisSettings,
  MissingAppOffer,
  OrbState,
  RelationshipMode,
  StructuredAction,
} from './types/jarvis';
import { actionExecutor } from './modules/ActionExecutor';
import { aiManager } from './modules/AIManager';
import { appManager } from './modules/AppManager';
import {
  authManager,
  CustomEmailUser,
  getUserDisplayName,
} from './modules/AuthManager';
import { backgroundWakeManager } from './modules/BackgroundWakeManager';
import { Contact } from './modules/CallManager';
import { chatHistoryManager } from './modules/ChatHistoryManager';
import { documentReaderManager } from './modules/DocumentReaderManager';
import { permissionManager } from './modules/PermissionManager';
import { reminderManager, ReminderItem } from './modules/ReminderManager';
import { soundEffects } from './modules/SoundEffects';
import { speechManager, isVoiceBargeInStopCommand } from './modules/SpeechManager';
import { themeManager } from './modules/ThemeManager';
import { DEFAULT_VOICES, voiceManager } from './modules/VoiceManager';
import { dynamicFeatureManager, DynamicFeatureSpec } from './modules/DynamicFeatureManager';
import { selfHealingManager } from './modules/SelfHealingManager';
import { terminalManager } from './modules/TerminalManager';
import { audioFocusManager } from './modules/AudioFocusManager';
import { incomingCallAssistantManager } from './modules/IncomingCallAssistantManager';
import { liveVoiceSessionManager } from './modules/LiveVoiceSessionManager';
import { offlineAIManager, OfflineModeSnapshot } from './modules/OfflineAIManager';
import {
  hasCustomApiOriginOverride,
  isNativeWebViewContext,
  probeServerHealth,
  syncRemoteOriginToNative,
} from './utils/apiOrigin';
import { ProcessedImage, processImageFile } from './utils/imageUtils';
import { resolveFullSpokenText } from './utils/speechText';

import { AccountModal } from './components/AccountModal';
import { AIOrb } from './components/AIOrb';
import { JarvisAvatar } from './components/AIFaceHero';
import { AutomationBuilderModal } from './components/AutomationBuilderModal';
import { CallHUDModal } from './components/CallHUDModal';
import { ChatHistoryModal } from './components/ChatHistoryModal';
import { ChatView } from './components/ChatView';
import { CommandHUDModal } from './components/CommandHUDModal';
import { ConfirmationModal } from './components/ConfirmationModal';
import { ContactsModal } from './components/ContactsModal';
import { DiagnosticModal } from './components/DiagnosticModal';
import { DownloadApkModal } from './components/DownloadApkModal';
import { ApkModificationStudioModal } from './components/ApkModificationStudioModal';
import { AstrologerModal } from './components/AstrologerModal';
import { DynamicWidgetModal } from './components/DynamicWidgetModal';
import { FakeCallConfirmModal } from './components/FakeCallConfirmModal';
import { GalleryModal } from './components/GalleryModal';
import { HelpSupportModal } from './components/HelpSupportModal';
import { HUDHeader } from './components/HUDHeader';
import { IncomingCallAssistantModal } from './components/IncomingCallAssistantModal';
import { InstalledAppsDrawer } from './components/InstalledAppsDrawer';
import { JarvisTerminalModal } from './components/JarvisTerminalModal';
import { LiveCaptionsModal } from './components/LiveCaptionsModal';
import { LockScreenStandbyHUD } from './components/LockScreenStandbyHUD';
import { LoginScreen } from './components/LoginScreen';
import { MissionControlDashboard } from './components/MissionControlDashboard';
import { OfflineMusicPlayerModal } from './components/OfflineMusicPlayerModal';
import { OfflineModeModal } from './components/OfflineModeModal';
import { CustomVoiceStudioModal } from './components/CustomVoiceStudioModal';
import {
  PermissionPromptModal,
  PermissionRequestConfig,
} from './components/PermissionPromptModal';
import { PermissionsModal } from './components/PermissionsModal';
import { PhotoEditorModal } from './components/PhotoEditorModal';
import { PrivacyDashboardModal } from './components/PrivacyDashboardModal';
import { ProductivityVaultModal } from './components/ProductivityVaultModal';
import { SelfEvolutionModal } from './components/SelfEvolutionModal';
import { SettingsModal, SettingsTabType } from './components/SettingsModal';
import { SpeakingChatView } from './components/SpeakingChatView';
import { TopSettingsMenu } from './components/TopSettingsMenu';

const SETTINGS_STORAGE_KEY = 'jarvis_settings_v2';

function loadInitialSettings(): JarvisSettings {
  const defaultPerms = permissionManager.getPermissionsMap();
  const base: JarvisSettings = {
    userName: 'Boss',
    wakeWordEnabled: backgroundWakeManager.getSavedEnabledState(),
    wakeWord: 'Jarvis',
    selectedVoiceId: DEFAULT_VOICES[0]?.id || 'jarvis-default',
    selectedSystemVoiceURI: null,
    voiceSpeed: 1.0,
    voicePitch: 1.0,
    voiceVolume: 1.0,
    voiceStyle: 'normal',
    interactionMode: 'text_and_voice',
    hapticFeedback: true,
    soundEffects: true,
    accessibilityServiceEnabled: Boolean(defaultPerms.accessibility_service ?? false),
    preferredLanguage: 'auto',
    customVoices: [],
    permissions: defaultPerms,
    replyInUserVoiceEnabled: false,
    voiceMatchEnabled: false,
    themeMode: themeManager.getMode(),
    autoSpeakEnabled: true,
    autoSpeakExplicitlyDisabled: false,
    autoResearchEnabled: true,
    floatingOrbEnabled: true,
    backgroundLiveListeningEnabled: true,
    callAssistantEnabled: true,
    announceIncomingCalls: true,
    autoSpeakerOnAiAnswer: true,
    companionRelationshipMode: 'friend',
  };

  if (typeof window === 'undefined') return base;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<JarvisSettings>;

    const wasExplicitlyMuted = parsed.autoSpeakExplicitlyDisabled === true;
    const effectiveAutoSpeak = wasExplicitlyMuted ? false : parsed.autoSpeakEnabled !== false;
    const effectiveMode =
      !wasExplicitlyMuted && parsed.interactionMode === 'text_only'
        ? 'text_and_voice'
        : parsed.interactionMode || (effectiveAutoSpeak ? 'text_and_voice' : 'text_only');

    const realAccessibility = permissionManager.hasNativeAccessibilityPermission();
    const fridayDefault = DEFAULT_VOICES.find((v) => v.id === 'friday-cyber');
    let migratedPitch = parsed.voicePitch;
    let migratedRate = parsed.voiceSpeed;
    try {
      const migrationKey = 'jarvis_friday_clean_voice_v3';
      if (!localStorage.getItem(migrationKey)) {
        localStorage.setItem(migrationKey, '1');
        if (parsed.selectedVoiceId === 'friday-cyber') {
          if (migratedPitch === undefined || migratedPitch === 1.06) {
            migratedPitch = fridayDefault?.pitch ?? 1.0;
          }
          if (migratedRate === undefined || migratedRate === 1.02) {
            migratedRate = fridayDefault?.rate ?? 1.0;
          }
        }
      }
    } catch {}

    let allowOfflineVoice = parsed.allowOfflineDeviceVoiceFallback === true;
    try {
      const restoreKey = 'jarvis_restore_original_voice_v1';
      if (!localStorage.getItem(restoreKey)) {
        localStorage.setItem(restoreKey, '1');
        if (localStorage.getItem('jarvis_phone_voice_user_pref_v1') !== 'enabled') {
          allowOfflineVoice = false;
        }
      }
    } catch {}

    return {
      ...base,
      ...parsed,
      ...(migratedPitch !== undefined ? { voicePitch: migratedPitch } : {}),
      ...(migratedRate !== undefined ? { voiceSpeed: migratedRate } : {}),
      floatingOrbEnabled:
        typeof parsed.floatingOrbEnabled === 'boolean'
          ? parsed.floatingOrbEnabled
          : permissionManager.isWakeFloatingOrbEnabled(),
      accessibilityServiceEnabled: realAccessibility,
      autoSpeakEnabled: effectiveAutoSpeak,
      interactionMode: effectiveMode,
      selectedSystemVoiceURI: null,
      allowOfflineDeviceVoiceFallback: allowOfflineVoice,
      permissions: {
        ...defaultPerms,
        ...(parsed.permissions || {}),
        accessibility_service: realAccessibility,
      },
      customVoices: Array.isArray(parsed.customVoices) ? parsed.customVoices : [],
    };
  } catch {
    return base;
  }
}

function openExternalSafely(url: string) {
  if (!url || typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    try {
      link.remove();
    } catch {}
  }, 300);
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | CustomEmailUser | null>(() =>
    authManager.getUser()
  );
  const [settings, setSettings] = useState<JarvisSettings>(() => loadInitialSettings());
  const [isDark, setIsDark] = useState<boolean>(() => themeManager.isDark());

  // Chat & Session State
  const [allMessages, setAllMessages] = useState<ChatMessage[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(() =>
    chatHistoryManager.getCurrentSessionId()
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [inputText, setInputText] = useState<string>('');
  const [attachedPhoto, setAttachedPhoto] = useState<ProcessedImage | null>(null);
  const [isReadingDoc, setIsReadingDoc] = useState<boolean>(false);
  const [useWebGrounding, setUseWebGrounding] = useState<boolean>(
    () => settings.autoResearchEnabled !== false
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Voice & Orb State
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [voiceStatusText, setVoiceStatusText] = useState<string>('Ready for your command');
  const [voiceFullSpeakText, setVoiceFullSpeakText] = useState<string>('');
  const [transcriptText, setTranscriptText] = useState<string>('');
  const [isSpeakingVoice, setIsSpeakingVoice] = useState<boolean>(() => voiceManager.isSpeaking());
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isSpeakingMode, setIsSpeakingMode] = useState<boolean>(false);
  const [activeAction, setActiveAction] = useState<StructuredAction | null>(null);
  const [activeScanningUrl, setActiveScanningUrl] = useState<string | undefined>(undefined);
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

  // Modals & Drawers State
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [settingsModalTab, setSettingsModalTab] = useState<SettingsTabType | null>(null);
  const [isAccountOpen, setIsAccountOpen] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [isAppsOpen, setIsAppsOpen] = useState<boolean>(false);
  const [isPermissionsOpen, setIsPermissionsOpen] = useState<boolean>(false);
  const [permissionPrompt, setPermissionPrompt] = useState<PermissionRequestConfig | null>(null);
  const [pendingConfirmationAction, setPendingConfirmationAction] =
    useState<StructuredAction | null>(null);
  const [inspectedAction, setInspectedAction] = useState<StructuredAction | null>(null);
  const [isFakeCallOpen, setIsFakeCallOpen] = useState<boolean>(false);
  const [fakeCallSeed, setFakeCallSeed] = useState<{
    name?: string;
    number?: string;
    message?: string;
  }>({});
  const [callHudTarget, setCallHudTarget] = useState<{
    isOpen: boolean;
    name?: string;
    number?: string;
  }>({ isOpen: false });
  const [isCallAssistantOpen, setIsCallAssistantOpen] = useState<boolean>(false);
  const [isContactsOpen, setIsContactsOpen] = useState<boolean>(false);
  const [isStandbyOpen, setIsStandbyOpen] = useState<boolean>(false);
  const [isMusicOpen, setIsMusicOpen] = useState<boolean>(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState<boolean>(false);
  const [isPhotoEditorOpen, setIsPhotoEditorOpen] = useState<boolean>(false);
  const [photoEditorTarget, setPhotoEditorTarget] = useState<ProcessedImage | null>(null);
  const [photoEditorPrompt, setPhotoEditorPrompt] = useState<string | undefined>(undefined);
  const [isApkModalOpen, setIsApkModalOpen] = useState<boolean>(false);
  const [isApkStudioOpen, setIsApkStudioOpen] = useState<boolean>(false);
  const [isTerminalOpen, setIsTerminalOpen] = useState<boolean>(false);
  const [astrologerState, setAstrologerState] = useState<{
    isOpen: boolean;
    seed?: StructuredAction['astrologySeed'] | null;
    question?: string | null;
  }>({ isOpen: false, seed: null, question: null });
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isMissionControlOpen, setIsMissionControlOpen] = useState<boolean>(false);
  const [isAutomationsOpen, setIsAutomationsOpen] = useState<boolean>(false);
  const [isVaultOpen, setIsVaultOpen] = useState<boolean>(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState<boolean>(false);
  const [isLiveCaptionsOpen, setIsLiveCaptionsOpen] = useState<boolean>(false);
  const [selfEvolutionModal, setSelfEvolutionModal] = useState<{
    isOpen: boolean;
    tab: 'features' | 'heal';
  }>({ isOpen: false, tab: 'features' });
  const [activeDynamicFeature, setActiveDynamicFeature] =
    useState<DynamicFeatureSpec | null>(null);

  const [regeneratingMsgId, setRegeneratingMsgId] = useState<string | null>(null);
  const [continuingMsgId, setContinuingMsgId] = useState<string | null>(null);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [isChatSearchOpen, setIsChatSearchOpen] = useState<boolean>(false);
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState<boolean>(false);
  const [offlineSnap, setOfflineSnap] = useState<OfflineModeSnapshot>(() =>
    offlineAIManager.getSnapshot()
  );
  const [isOfflineModeOpen, setIsOfflineModeOpen] = useState<boolean>(false);
  const [isVoiceStudioOpen, setIsVoiceStudioOpen] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    () => !offlineAIManager.getSnapshot().effectiveOffline
  );

  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const ocrPhotoInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const attachMenuContainerRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const isSendingRef = useRef<boolean>(false);
  const activeRequestAbortRef = useRef<AbortController | null>(null);
  const supersededControllersRef = useRef<WeakSet<AbortController>>(new WeakSet());
  const isSpeakingModeRef = useRef<boolean>(false);
  isSpeakingModeRef.current = isSpeakingMode;
  const isRecordingRef = useRef<boolean>(false);
  isRecordingRef.current = isRecording;
  const handleSendPromptRef = useRef<
    (
      rawPrompt: string,
      photoOverride?: ProcessedImage | null,
      targetSessionId?: string,
      fromVoice?: boolean
    ) => void
  >(() => {});
  const settingsRef = useRef<JarvisSettings>(settings);
  settingsRef.current = settings;
  const pendingAssistRef = useRef<{ query?: string } | null>(null);
  const currentUserRef = useRef<FirebaseUser | CustomEmailUser | null>(currentUser);
  currentUserRef.current = currentUser;
  const wakeCallbackRef = useRef<(inlineCommand?: string) => void>(() => {});
  const syncedWakeEnabledRef = useRef<boolean | null>(null);
  const tempOutsideWakeStartedRef = useRef<boolean>(false);
  const lastVoiceBannerRef = useRef<string | null>(null);
  const photoToUseForEditorRef = useRef<ProcessedImage | null>(null);

  const openPhotoEditorWith = useCallback((photo: ProcessedImage | null, prompt?: string) => {
    setPhotoEditorTarget(photo);
    setPhotoEditorPrompt(prompt);
    setIsPhotoEditorOpen(true);
  }, []);

  const userMeta = useMemo(() => getUserDisplayName(currentUser), [currentUser]);
  const effectiveUserName = useMemo(() => {
    if (settings.userName && settings.userName !== 'Boss') return settings.userName;
    if (userMeta.name && userMeta.name !== 'Boss') return userMeta.name;
    return 'Boss';
  }, [settings.userName, userMeta.name]);

  // Apply and persist settings to managers
  const applySettings = useCallback((next: JarvisSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {}

    soundEffects.setEnabled(next.soundEffects);
    speechManager.setLanguage(next.preferredLanguage || 'auto');

    voiceManager.setCustomProfiles(next.customVoices || []);
    voiceManager.setVoiceProfile(next.selectedVoiceId || 'jarvis-default');
    voiceManager.setSelectedSystemVoiceURI(null);
    voiceManager.setAllowOfflineDeviceFallback(Boolean(next.allowOfflineDeviceVoiceFallback));
    voiceManager.setVoiceStyle(next.voiceStyle || 'normal');
    voiceManager.updateVoiceParameters({
      pitch: next.voicePitch,
      rate: next.voiceSpeed,
      volume: next.voiceVolume,
      style: next.voiceStyle || 'normal',
    });

    try {
      const profiles = voiceManager.getAllProfiles();
      const activeProfile =
        profiles.find((p) => p.id === (next.selectedVoiceId || 'jarvis-default')) || profiles[0];
      const nativeBridge =
        typeof window !== 'undefined' ? (window as any).JarvisAndroid : null;
      if (nativeBridge && typeof nativeBridge.syncVoicePreferencesJson === 'function') {
        nativeBridge.syncVoicePreferencesJson(
          JSON.stringify({
            voiceId: next.selectedVoiceId || 'jarvis-default',
            gender: activeProfile?.type === 'friday' ? 'female' : 'male',
            systemVoiceURI: '',
            pitch: next.voicePitch ?? activeProfile?.pitch ?? 1.0,
            rate: next.voiceSpeed ?? activeProfile?.rate ?? 1.0,
            allowOfflineFallback: false,
            floatingOrbEnabled: next.floatingOrbEnabled !== false,
            backgroundLiveListeningEnabled: next.backgroundLiveListeningEnabled !== false,
          })
        );
      }
    } catch {}

    if (next.themeMode && next.themeMode !== themeManager.getMode()) {
      themeManager.setThemeMode(next.themeMode);
    }

    backgroundWakeManager.configure({
      wakeWord: next.wakeWord,
      userName: next.userName,
      voiceMatchEnabled: next.voiceMatchEnabled,
      voiceMatchProfile: next.voiceMatchProfile,
    });
    backgroundWakeManager.setFloatingOrbEnabled(next.floatingOrbEnabled !== false);
    permissionManager.setBackgroundLiveListeningEnabled(
      next.backgroundLiveListeningEnabled !== false
    );
    incomingCallAssistantManager.updatePrefs({
      enabled: next.callAssistantEnabled !== false,
      announceCallerAloud: next.announceIncomingCalls !== false,
      autoSpeakerOnAiAnswer: next.autoSpeakerOnAiAnswer !== false,
    });

    if (syncedWakeEnabledRef.current !== next.wakeWordEnabled) {
      syncedWakeEnabledRef.current = next.wakeWordEnabled;
      void backgroundWakeManager
        .setEnabled(Boolean(next.wakeWordEnabled), (cmd?: string) => wakeCallbackRef.current(cmd))
        .then((res) => {
          if (next.wakeWordEnabled && !res.success) {
            syncedWakeEnabledRef.current = false;
            setSettings((prev) => {
              const reverted = { ...prev, wakeWordEnabled: false };
              try {
                localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(reverted));
              } catch {}
              return reverted;
            });
            if (res.error) setStatusNotice(res.error);
          }
        });
    }
  }, []);

  const syncCompanionStateFromResponse = useCallback(
    (persona?: CompanionPersona, relationshipMode?: RelationshipMode) => {
      if (!persona && !relationshipMode) return;
      const cur = settingsRef.current;
      const targetVoiceId =
        persona === 'friday'
          ? 'friday-cyber'
          : persona === 'jarvis'
          ? 'jarvis-default'
          : cur.selectedVoiceId || 'jarvis-default';
      const targetRel: RelationshipMode =
        targetVoiceId === 'friday-cyber'
          ? relationshipMode || cur.companionRelationshipMode || 'friend'
          : 'friend';
      if (
        cur.selectedVoiceId === targetVoiceId &&
        (cur.companionRelationshipMode || 'friend') === targetRel
      ) {
        return;
      }

      const personaSwitched = cur.selectedVoiceId !== targetVoiceId;
      const profiles = voiceManager.getAllProfiles();
      const targetProfile =
        profiles.find((p) => p.id === targetVoiceId) ||
        DEFAULT_VOICES.find((p) => p.id === targetVoiceId) ||
        profiles[0];
      const nextPitch = personaSwitched
        ? targetProfile?.pitch ?? 1.0
        : cur.voicePitch;
      const nextRate = personaSwitched
        ? targetProfile?.rate ?? 1.0
        : cur.voiceSpeed;

      const nextSettings: JarvisSettings = {
        ...cur,
        selectedVoiceId: targetVoiceId,
        companionRelationshipMode: targetRel,
        voicePitch: nextPitch,
        voiceSpeed: nextRate,
      };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
      } catch {}

      voiceManager.setVoiceProfile(targetVoiceId);
      voiceManager.updateVoiceParameters({
        pitch: nextPitch,
        rate: nextRate,
        volume: nextSettings.voiceVolume,
        style: nextSettings.voiceStyle || 'normal',
      });
      try {
        const activeProfile =
          profiles.find((p) => p.id === targetVoiceId) || targetProfile;
        const nativeBridge =
          typeof window !== 'undefined' ? (window as any).JarvisAndroid : null;
        if (nativeBridge && typeof nativeBridge.syncVoicePreferencesJson === 'function') {
          nativeBridge.syncVoicePreferencesJson(
            JSON.stringify({
              voiceId: targetVoiceId,
              gender: activeProfile?.type === 'friday' ? 'female' : 'male',
              systemVoiceURI: '',
              pitch: nextPitch ?? activeProfile?.pitch ?? 1.0,
              rate: nextRate ?? activeProfile?.rate ?? 1.0,
              allowOfflineFallback: false,
            })
          );
        }
      } catch {}
    },
    []
  );

  const handleResetSettings = useCallback(() => {
    const currentPerms = permissionManager.getPermissionsMap();
    const defaults: JarvisSettings = {
      userName: settingsRef.current.userName || 'Boss',
      wakeWordEnabled: false,
      wakeWord: 'Jarvis',
      selectedVoiceId: DEFAULT_VOICES[0]?.id || 'jarvis-default',
      selectedSystemVoiceURI: null,
      voiceSpeed: 1.0,
      voicePitch: 1.0,
      voiceVolume: 1.0,
      voiceStyle: 'normal',
      interactionMode: 'text_and_voice',
      hapticFeedback: true,
      soundEffects: true,
      accessibilityServiceEnabled: Boolean(currentPerms.accessibility_service ?? false),
      preferredLanguage: 'auto',
      customVoices: [],
      permissions: currentPerms,
      replyInUserVoiceEnabled: false,
      voiceMatchEnabled: false,
      themeMode: 'dark',
      autoSpeakEnabled: true,
      autoSpeakExplicitlyDisabled: false,
      autoResearchEnabled: true,
      floatingOrbEnabled: true,
      backgroundLiveListeningEnabled: true,
      callAssistantEnabled: true,
      announceIncomingCalls: true,
      autoSpeakerOnAiAnswer: true,
      companionRelationshipMode: 'friend',
    };
    setUseWebGrounding(true);
    applySettings(defaults);
    setStatusNotice('Settings default preferences par reset ho gayi hain.');
  }, [applySettings]);

  // Sync initial settings on mount + track online/offline network state + startup AI server health check
  useEffect(() => {
    applySettings(settingsRef.current);
    if (typeof window === 'undefined') return;

    syncRemoteOriginToNative();

    let unmounted = false;
    let retryTimer: number | null = null;

    const verifyAiServiceHealth = async (attempt: number = 0) => {
      if (unmounted) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      const probe = await probeServerHealth(undefined, attempt === 0 ? 2800 : 4500);
      if (unmounted) return;
      if (probe.ok) {
        if (probe.aiConfigured === false) {
          voiceManager.markNeuralTtsUnavailable(30_000);
          setStatusNotice(
            'AI Backend connected hai, lekin server par GEMINI_API_KEY configured nahi hai — local commands, Weather aur Wikipedia active hain.'
          );
        } else {
          voiceManager.markNeuralTtsAvailable();
        }
        return;
      }
      if (
        attempt === 0 &&
        (probe.errorType === 'timeout' || probe.errorType === 'server') &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        retryTimer = window.setTimeout(() => {
          void verifyAiServiceHealth(1);
        }, 2000);
        return;
      }
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        const isDefaultApkPreviewBlocked =
          isNativeWebViewContext() &&
          !hasCustomApiOriginOverride() &&
          (probe.errorType === 'auth' ||
            probe.errorType === 'not_found' ||
            Boolean(probe.notFoundOrAuthBlocked));
        if (isDefaultApkPreviewBlocked) {
          voiceManager.markNeuralTtsUnavailable(900_000);
          return;
        }
        setStatusNotice(
          probe.errorType === 'auth'
            ? 'AI Server authentication blocked (401/403 Auth Gate) — Settings → Connected Apps mein Server URL check karein.'
            : probe.errorType === 'not_found' || probe.notFoundOrAuthBlocked
            ? 'Remote AI Server URL abhi inactive/404 hai — local commands, Open-Meteo Weather aur Wikipedia search active hain.'
            : probe.errorType === 'quota'
            ? 'AI Service ki quota/rate limit abhi poori ho gayi hai. Thodi der baad try karein.'
            : probe.errorType === 'timeout'
            ? 'AI Server health check timed out — network slow ya server wake ho raha hai.'
            : 'AI server abhi unreachable lag raha hai — local commands kaam karenge.'
        );
      }
    };

    void verifyAiServiceHealth(0);

    const unsubOffline = offlineAIManager.subscribe((snap) => {
      setOfflineSnap(snap);
      setIsOnline(!snap.effectiveOffline);
    });
    const onOnline = () => {
      syncRemoteOriginToNative();
      void verifyAiServiceHealth(0);
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const unsubTerminalOpen = terminalManager.onOpenRequest(() => {
      setIsTerminalOpen(true);
    });
    return () => {
      unmounted = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unsubOffline();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsubTerminalOpen();
    };
  }, [applySettings]);

  // Dismiss composer attachment menu on outside pointerdown
  useEffect(() => {
    if (!isAttachMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        attachMenuContainerRef.current &&
        !attachMenuContainerRef.current.contains(e.target as Node)
      ) {
        setIsAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [isAttachMenuOpen]);

  // Subscribe to Auth, Theme, ChatHistory, VoiceSpeaking, Permissions, Reminders, WakeStatus
  useEffect(() => {
    const unsubAuth = authManager.subscribe((user) => {
      setCurrentUser(user);
    });
    const unsubTheme = themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
    const unsubChat = chatHistoryManager.subscribe((msgs, sessionId) => {
      setAllMessages(msgs);
      setActiveSessionId(sessionId);
    });
    const unsubVoice = voiceManager.onSpeakingChange((speaking) => {
      setIsSpeakingVoice(speaking);
      setOrbState((prev) => {
        if (speaking) return 'speaking';
        return prev === 'speaking' ? 'idle' : prev;
      });
    });
    const unsubVoiceNotice = voiceManager.onVoiceNotice((notice) => {
      if (notice) {
        lastVoiceBannerRef.current = notice;
        setStatusNotice(notice);
      } else if (lastVoiceBannerRef.current) {
        const prevVoiceNotice = lastVoiceBannerRef.current;
        lastVoiceBannerRef.current = null;
        setStatusNotice((curr) => (curr === prevVoiceNotice ? null : curr));
      }
    });
    const unsubPerms = permissionManager.subscribe((key: AppPermissionKey, granted: boolean) => {
      setSettings((prev) => {
        const updated: JarvisSettings = {
          ...prev,
          accessibilityServiceEnabled:
            key === 'accessibility_service' ? granted : prev.accessibilityServiceEnabled,
          permissions: {
            ...prev.permissions,
            [key]: granted,
          },
        };
        try {
          localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
        } catch {}
        return updated;
      });
    });
    const unsubWake = backgroundWakeManager.subscribeStatus((st) => {
      setWakeStatus(st);
    });
    const unsubReminders = reminderManager.onReminderTriggered((item: ReminderItem) => {
      const alertText = `Reminder: ${item.title}`;
      setStatusNotice(alertText);
      chatHistoryManager.addMessage({
        sender: 'jarvis',
        text: `Boss, aapka reminder aa gaya hai: ${item.title}`,
        displayText: `### ⏰ Reminder Triggered\n\n- **Task:** ${item.title}\n- **Time:** ${new Date(item.triggerAt).toLocaleTimeString()}`,
        status: 'executed',
      });
      const reminderSpoken = `Boss, aapka reminder aa gaya hai: ${item.title}`;
      setVoiceFullSpeakText(reminderSpoken);
      if (settingsRef.current.autoSpeakEnabled !== false) {
        voiceManager.speak(reminderSpoken);
      }
    });

    const unsubCalls = incomingCallAssistantManager.subscribe((_snap, shouldSurface) => {
      if (shouldSurface) {
        setIsCallAssistantOpen(true);
      }
    });
    incomingCallAssistantManager.syncFromNative();

    const onNativeLiveControl = (ev: Event) => {
      const action = String((ev as CustomEvent)?.detail?.action || '').toLowerCase();
      if (action === 'stop') {
        voiceManager.stop();
        speechManager.stopRecording(false);
        audioFocusManager.forceReleaseAll(true);
        setIsRecording(false);
        setAudioLevel(0);
        liveVoiceSessionManager.stopLiveMode('Live Mode band kar diya.');
        setIsSpeakingMode(false);
        setOrbState('idle');
      } else if (action === 'pause') {
        speechManager.stopRecording(false);
        voiceManager.stop();
        setIsRecording(false);
        liveVoiceSessionManager.pauseLiveMode();
        setOrbState('paused');
      } else if (action === 'resume') {
        liveVoiceSessionManager.resumeLiveMode();
        setIsSpeakingMode(true);
        setOrbState('idle');
      } else if (action === 'floating_orb_on' || action === 'floating_orb_off') {
        const orbOn = action === 'floating_orb_on';
        applySettings({
          ...settingsRef.current,
          floatingOrbEnabled: orbOn,
        });
      }
    };

    const onBackgroundSync = (ev: Event) => {
      const list = (ev as CustomEvent)?.detail;
      if (!Array.isArray(list) || list.length === 0) return;
      const sid = chatHistoryManager.getCurrentSessionId();
      list.forEach((item: any) => {
        const u = String(item?.utterance || '').trim();
        const r = String(item?.response || '').trim();
        if (u) {
          chatHistoryManager.addMessage({
            sessionId: sid,
            sender: 'user',
            text: u,
          });
        }
        if (r) {
          chatHistoryManager.addMessage({
            sessionId: sid,
            sender: 'jarvis',
            text: r,
            displayText: r,
            status: 'executed',
          });
        }
        if (item?.lastApp || item?.lastChannel || item?.lastVideoQuery || item?.lastContact) {
          liveVoiceSessionManager.updateContext({
            ...(item.lastApp ? { lastApp: String(item.lastApp) } : {}),
            ...(item.lastChannel ? { lastChannel: String(item.lastChannel) } : {}),
            ...(item.lastVideoQuery ? { lastVideoQuery: String(item.lastVideoQuery) } : {}),
            ...(item.lastContact ? { lastContact: String(item.lastContact) } : {}),
          });
        }
      });
    };

    window.addEventListener('jarvis-live-mode-control', onNativeLiveControl);
    window.addEventListener('jarvis-live-background-sync', onBackgroundSync);

    return () => {
      window.removeEventListener('jarvis-live-mode-control', onNativeLiveControl);
      window.removeEventListener('jarvis-live-background-sync', onBackgroundSync);
      unsubAuth();
      unsubTheme();
      unsubChat();
      unsubVoice();
      unsubVoiceNotice();
      unsubPerms();
      unsubWake();
      unsubReminders();
      unsubCalls();
    };
  }, []);

  // Sync Android installed apps on login and native resume
  useEffect(() => {
    if (!currentUser) return;
    appManager.syncDynamicallyDiscoveredAndroidApps();
    const onResume = () => {
      appManager.syncDynamicallyDiscoveredAndroidApps();
    };
    window.addEventListener('jarvis-native-resume', onResume);
    return () => {
      window.removeEventListener('jarvis-native-resume', onResume);
    };
  }, [currentUser]);

  // Auto-dismiss transient status banner (keep actionable server/voice notices visible longer)
  useEffect(() => {
    if (!statusNotice) return;
    const isActionable = /AI Server|Neural Voice|Auth Gate|404|unreachable|GEMINI_API_KEY|quota|rate limit|credits|billing|AI service/i.test(
      statusNotice
    );
    const t = window.setTimeout(() => setStatusNotice(null), isActionable ? 14000 : 5000);
    return () => clearTimeout(t);
  }, [statusNotice]);

  // Auto-resize multiline composer textarea
  useEffect(() => {
    const el = composerInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [inputText]);

  // Keep bottom composer unobstructed when Android soft keyboard opens
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const onResize = () => {
      const rootEl = document.getElementById('jarvis-app-root');
      if (rootEl) {
        rootEl.style.height = `${vv.height}px`;
      }
    };
    onResize();
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  // Execute a structured action through ActionExecutor & handle UI side-effects
  const handleExecuteAction = useCallback(
    async (action: StructuredAction, fromConfirmation: boolean = false) => {
      if (!action || action.action === 'none') return;

      if (action.action === 'live_mode_control') {
        const ctrl = action.liveControlAction || 'start';
        if (ctrl === 'start') {
          liveVoiceSessionManager.startLiveMode(settingsRef.current.wakeWord || 'Jarvis');
          setIsSpeakingMode(true);
        } else if (ctrl === 'stop') {
          speechManager.stopRecording(false);
          soundEffects.setMicActive(false);
          setIsRecording(false);
          setAudioLevel(0);
          liveVoiceSessionManager.stopLiveMode('Live Mode band kar diya.');
          setIsSpeakingMode(false);
          setOrbState('idle');
        } else if (ctrl === 'pause') {
          speechManager.stopRecording(false);
          setIsRecording(false);
          setAudioLevel(0);
          liveVoiceSessionManager.pauseLiveMode();
          setOrbState('paused');
        } else if (ctrl === 'resume') {
          liveVoiceSessionManager.resumeLiveMode();
          setIsSpeakingMode(true);
        } else if (ctrl === 'return_to_jarvis') {
          liveVoiceSessionManager.bringJarvisToFront();
          setIsSpeakingMode(true);
        } else if (ctrl === 'cancel') {
          liveVoiceSessionManager.clearPendingConfirmation();
          setPendingConfirmationAction(null);
          voiceManager.stop();
          setOrbState('idle');
        } else if (ctrl === 'floating_orb_on' || ctrl === 'floating_orb_off') {
          const orbOn = ctrl === 'floating_orb_on';
          applySettings({
            ...settingsRef.current,
            floatingOrbEnabled: orbOn,
          });
          setStatusNotice(
            orbOn
              ? 'Background Live Orb ON — app minimize hone par floating orb screen par dikhega.'
              : 'Background Live Orb OFF — app ke bahar floating orb band kar diya gaya hai.'
          );
        }
        return;
      }

      if (action.action === 'switch_companion_persona') {
        syncCompanionStateFromResponse(
          action.companionPersona,
          action.relationshipMode
        );
        setActiveAction(action);
        return;
      }

      if (action.alreadyExecuted) {
        setActiveAction(action);
        return;
      }

      // Require confirmation for sensitive outbound actions if flagged or user enabled safeguard
      const confirmSafeguard =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('jarvis_confirm_sensitive_actions') !== 'false'
          : true;
      const isSensitive =
        action.action === 'compose' ||
        action.action === 'follow_and_dm' ||
        action.action === 'dm' ||
        action.action === 'follow';

      if (!fromConfirmation && (action.confirmationRequired || (confirmSafeguard && isSensitive))) {
        setPendingConfirmationAction(action);
        return;
      }

      if (action.action === 'open_account') {
        setIsAccountOpen(true);
        return;
      }

      if (action.action === 'open_call_assistant') {
        setIsCallAssistantOpen(true);
        return;
      }

      if (action.action === 'open_apk_studio') {
        setIsApkStudioOpen(true);
        return;
      }

      if (action.action === 'open_photo_editor') {
        const target = photoToUseForEditorRef.current || null;
        photoToUseForEditorRef.current = null;
        openPhotoEditorWith(target, action.photoEditPrompt || action.text || undefined);
        return;
      }

      if (action.action === 'open_terminal') {
        setIsTerminalOpen(true);
        return;
      }

      if (action.action === 'open_astrologer') {
        setAstrologerState({
          isOpen: true,
          seed: action.astrologySeed || null,
          question: action.astrologySeed?.question || null,
        });
        return;
      }

      if (action.action === 'launch_dynamic_feature') {
        const fid = action.dynamicFeatureId || action.element || action.text || '';
        const feat = dynamicFeatureManager.getById(fid);
        if (feat) {
          setActiveDynamicFeature(feat);
          return;
        }
      }

      if (action.app === 'JARVIS') {
        const scr = (action.screen || '').toLowerCase();
        if (scr.includes('selfevolution')) {
          setSelfEvolutionModal({
            isOpen: true,
            tab: action.element === 'self_heal' ? 'heal' : 'features',
          });
          return;
        }
        if (scr.includes('dynamicfeature')) {
          const feat = dynamicFeatureManager.getById(action.dynamicFeatureId || action.element || '');
          if (feat) {
            setActiveDynamicFeature(feat);
            return;
          }
        }
        if (scr.includes('mission')) {
          setIsMissionControlOpen(true);
          return;
        }
        if (scr.includes('music') || scr.includes('offline')) {
          setIsMusicOpen(true);
          return;
        }
        if (scr.includes('gallery')) {
          setIsGalleryOpen(true);
          return;
        }
        if (scr.includes('callassistant')) {
          setIsCallAssistantOpen(true);
          return;
        }
        if (scr.includes('contact')) {
          setIsContactsOpen(true);
          return;
        }
        if (scr.includes('setting')) {
          setSettingsModalTab('menu');
          return;
        }
        if (scr.includes('permission')) {
          setIsPermissionsOpen(true);
          return;
        }
        if (scr.includes('vault')) {
          setIsVaultOpen(true);
          return;
        }
        if (scr.includes('automation')) {
          setIsAutomationsOpen(true);
          return;
        }
        if (scr.includes('diagnostic')) {
          setIsDiagnosticsOpen(true);
          return;
        }
        if (scr.includes('privacy')) {
          setIsPrivacyOpen(true);
          return;
        }
      }

      if (action.app === 'OfflineMusic') {
        setIsMusicOpen(true);
      }

      setOrbState('executing');
      setActiveAction(action);
      setVoiceStatusText(`Executing ${action.app}...`);
      liveVoiceSessionManager.setPhase('executing', `Executing ${action.app}...`);

      try {
        const result = await actionExecutor.executeAction(action);
        setActiveScanningUrl(result.targetUrl);

        if (result.blockedPermission) {
          setStatusNotice(result.message);
        } else if (result.requiresInstallOffer && result.playStoreWebUrl) {
          setStatusNotice(`${result.appToInstall || action.app} device par installed nahi hai.`);
        } else if (result.message) {
          setStatusNotice(result.message);
        }
      } catch (err: any) {
        setStatusNotice(err?.message || 'Action execute karne mein problem aayi.');
      } finally {
        const nextPhase: OrbState = voiceManager.isSpeaking()
          ? 'speaking'
          : liveVoiceSessionManager.getSnapshot().paused
          ? 'paused'
          : 'idle';
        setOrbState(nextPhase);
        liveVoiceSessionManager.setPhase(nextPhase);
      }
    },
    [syncCompanionStateFromResponse]
  );

  // Listen for Call Permission prompt & Self-Healing repair notices
  useEffect(() => {
    const onCallPermReq = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      setPermissionPrompt({
        featureKey: 'call_phone',
        title: 'Phone Call & Contacts Permission Required',
        reasonHindi:
          'Real phone calls dial karne aur contacts access karne ke liye Call & Contacts permission allow karein.',
        reasonEnglish:
          'Allow Phone Call & Contacts access so JARVIS can safely place calls and match contacts.',
        deniedMessage: detail?.deniedMessage,
        onAllow: async () => {
          setPermissionPrompt(null);
          const bridge = (window as any).JarvisAndroid;
          if (bridge) {
            const permRes = await permissionManager.ensureCallPermission();
            if (permRes.granted) {
              setStatusNotice('Call Permission granted!');
              if (detail?.pendingCallAction) {
                void handleExecuteAction(detail.pendingCallAction, true);
              }
            } else {
              permissionManager.openNativeAppSettings();
            }
          } else {
            permissionManager.setPermission('call_phone', true);
            permissionManager.setPermission('contacts_call', true);
            setStatusNotice('Call & Contacts Permission enabled!');
            if (detail?.pendingCallAction) {
              void handleExecuteAction(detail.pendingCallAction, true);
            }
          }
        },
        onCancel: () => setPermissionPrompt(null),
      });
    };

    const onSelfHeal = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      const firstFix = Array.isArray(detail?.fixesApplied) ? detail.fixesApplied[0] : null;
      if (firstFix) {
        setStatusNotice(`Auto-Fix Shield: ${firstFix}`);
      }
    };

    const onResetLocks = () => {
      isSendingRef.current = false;
      setIsReadingDoc(false);
      setIsRecording(false);
      setOrbState('idle');
    };

    window.addEventListener('jarvis-request-call-permission', onCallPermReq);
    window.addEventListener('jarvis-self-heal-applied', onSelfHeal);
    window.addEventListener('jarvis-reset-runtime-locks', onResetLocks);
    return () => {
      window.removeEventListener('jarvis-request-call-permission', onCallPermReq);
      window.removeEventListener('jarvis-self-heal-applied', onSelfHeal);
      window.removeEventListener('jarvis-reset-runtime-locks', onResetLocks);
    };
  }, [handleExecuteAction]);

  // Main command processing entry point
  const handleSendPrompt = useCallback(
    async (
      rawText: string,
      photoOverride?: ProcessedImage | null,
      targetSessionId?: string,
      fromVoice: boolean = false
    ) => {
      const trimmed = (rawText || '').trim();
      const photoToUse = photoOverride !== undefined ? photoOverride : attachedPhoto;
      if (!trimmed && !photoToUse) return;

      // Prevent duplicate ASR / event-replay firing for the same spoken utterance
      if (fromVoice && !liveVoiceSessionManager.shouldProcessUtterance(trimmed)) {
        return;
      }

      // Immediate barge-in silence / stop command ("stop", "jarvis stop", "chup", "band karo")
      if (!photoToUse && isVoiceBargeInStopCommand(trimmed)) {
        voiceManager.stop();
        speechManager.stopRecording(false);
        audioFocusManager.forceReleaseAll(true);
        setIsRecording(false);
        setAudioLevel(0);
        setInputText('');
        setTranscriptText('');
        setOrbState('idle');
        setVoiceStatusText('Thik hai, chup ho gaya.');
        liveVoiceSessionManager.setLiveTranscript('');
        liveVoiceSessionManager.setPhase(
          liveVoiceSessionManager.getSnapshot().paused ? 'paused' : 'idle',
          'Thik hai, chup ho gaya.'
        );
        return;
      }

      if (isSendingRef.current) {
        // Allow user to interrupt an in-flight response with a new instruction seamlessly
        if (activeRequestAbortRef.current) {
          supersededControllersRef.current.add(activeRequestAbortRef.current);
          activeRequestAbortRef.current.abort();
          activeRequestAbortRef.current = null;
        }
        voiceManager.stop();
        isSendingRef.current = false;
        setRegeneratingMsgId(null);
        setContinuingMsgId(null);
      }

      isSendingRef.current = true;
      if (fromVoice) {
        audioFocusManager.acquireFocus('processing');
      }
      voiceManager.unlockAudio();
      if (!fromVoice) {
        soundEffects.play('click');
      }

      if (targetSessionId && targetSessionId !== chatHistoryManager.getCurrentSessionId()) {
        chatHistoryManager.switchToSession(targetSessionId);
      }

      const finalPrompt = trimmed || 'Is photo ko analyze karo aur price ya details batao.';
      const lower = finalPrompt.toLowerCase();

      // Quick UI modal shortcuts directly from natural text/HUD commands
      if (/\b(?:mission\s*control|control\s*center)\b/i.test(lower)) {
        setIsMissionControlOpen(true);
      } else if (/\b(?:open\s*contacts|jarvis\s*contacts|contacts\s*kholo|कॉल\s*लॉग्स)\b/i.test(lower)) {
        setIsContactsOpen(true);
      } else if (/\b(?:fake\s*call|नकली\s*कॉल)\b/i.test(lower)) {
        setFakeCallSeed({});
        setIsFakeCallOpen(true);
        isSendingRef.current = false;
        setInputText('');
        return;
      }

      photoToUseForEditorRef.current = photoToUse || null;
      chatHistoryManager.addMessage({
        sessionId: chatHistoryManager.getCurrentSessionId(),
        sender: 'user',
        text: finalPrompt,
        imageUrl: photoToUse?.previewUrl,
      });
      if (photoOverride === undefined) {
        setAttachedPhoto(null);
      }
      setInputText('');
      setTranscriptText('');
      const currentPersonaHint: CompanionPersona =
        String(settingsRef.current.selectedVoiceId || '').includes('friday')
          ? 'friday'
          : 'jarvis';
      const currentRelHint: RelationshipMode =
        currentPersonaHint === 'friday'
          ? settingsRef.current.companionRelationshipMode || 'friend'
          : 'friend';
      const preCompanion = aiManager.resolveCompanionContext(
        finalPrompt,
        currentPersonaHint,
        currentRelHint
      );
      if (preCompanion.personaChanged) {
        voiceManager.setVoiceProfile(
          preCompanion.persona === 'friday' ? 'friday-cyber' : 'jarvis-default'
        );
      }
      const thinkingLabel =
        preCompanion.persona === 'friday'
          ? 'Friday soch rahi hai...'
          : 'JARVIS soch raha hai...';
      setOrbState('thinking');
      setVoiceStatusText(thinkingLabel);
      liveVoiceSessionManager.setCurrentCommand(finalPrompt);
      liveVoiceSessionManager.setLiveTranscript('');
      liveVoiceSessionManager.setPhase('thinking', thinkingLabel);

      const reqController = new AbortController();
      activeRequestAbortRef.current = reqController;
      let streamMsgId: string | null = null;
      let lastStreamFlushMs = 0;
      let latestStreamText = '';
      let streamFlushTimer: number | null = null;

      const flushStreamUpdate = (force = false) => {
        if (!latestStreamText || reqController.signal.aborted) return;
        const now = Date.now();
        if (!force && now - lastStreamFlushMs < 65) {
          if (streamFlushTimer === null) {
            streamFlushTimer = window.setTimeout(() => {
              streamFlushTimer = null;
              flushStreamUpdate(true);
            }, 65);
          }
          return;
        }
        lastStreamFlushMs = now;
        if (!streamMsgId) {
          const created = chatHistoryManager.addMessage({
            sessionId: chatHistoryManager.getCurrentSessionId(),
            sender: 'jarvis',
            text: latestStreamText,
            displayText: latestStreamText,
            status: 'pending',
          });
          streamMsgId = created.id;
          setStreamingMsgId(created.id);
        } else {
          chatHistoryManager.updateMessage(
            streamMsgId,
            {
              text: latestStreamText,
              displayText: latestStreamText,
            },
            { skipCloudSync: true }
          );
        }
      };

      const effectivePreMode =
        settingsRef.current.interactionMode ||
        (settingsRef.current.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice');
      const shouldStreamSpeak =
        effectivePreMode !== 'text_only' &&
        settingsRef.current.autoSpeakEnabled !== false &&
        !photoToUse;
      if (shouldStreamSpeak) {
        voiceManager.startStreamingSpeechSession();
      }

      try {
        const historySnapshot = chatHistoryManager.getActiveSessionMessages();
        const aiRes = await aiManager.processCommand(
          finalPrompt,
          historySnapshot,
          effectiveUserName,
          photoToUse
            ? { base64: photoToUse.base64, mimeType: photoToUse.mimeType }
            : null,
          {
            groundingMode: useWebGrounding,
            autoResearch: settingsRef.current.autoResearchEnabled !== false && useWebGrounding,
            signal: reqController.signal,
            persona: preCompanion.persona,
            relationshipMode: preCompanion.relationshipMode,
            onStreamChunk: (partialDisplayText) => {
              latestStreamText = partialDisplayText;
              flushStreamUpdate(false);
              if (shouldStreamSpeak) {
                voiceManager.pushStreamingTextDelta(partialDisplayText);
              }
            },
          }
        );

        if (streamFlushTimer !== null) {
          window.clearTimeout(streamFlushTimer);
          streamFlushTimer = null;
        }

        if (aiRes.sessionTitle) {
          chatHistoryManager.setSessionTitle(
            chatHistoryManager.getCurrentSessionId(),
            aiRes.sessionTitle
          );
        }

        const finalStatus = aiRes.isError
          ? 'cancelled'
          : aiRes.structuredAction && aiRes.structuredAction.action !== 'none'
          ? aiRes.structuredAction.confirmationRequired
            ? 'pending'
            : 'executed'
          : 'executed';

        if (streamMsgId) {
          chatHistoryManager.updateMessage(streamMsgId, {
            text: aiRes.spokenResponse,
            displayText: aiRes.displayText,
            structuredAction: aiRes.structuredAction,
            sourceLinks: aiRes.sourceLinks || aiRes.structuredAction?.sourceLinks,
            researchMeta: aiRes.researchMeta || aiRes.structuredAction?.researchMeta,
            suggestedFollowups: aiRes.suggestedFollowups,
            missingAppOffer: aiRes.structuredAction?.missingAppOffer,
            dynamicFeatureId: aiRes.dynamicFeatureId,
            selfHealSummary: aiRes.selfHealSummary,
            status: finalStatus,
          });
        } else {
          chatHistoryManager.addMessage({
            sessionId: chatHistoryManager.getCurrentSessionId(),
            sender: 'jarvis',
            text: aiRes.spokenResponse,
            displayText: aiRes.displayText,
            structuredAction: aiRes.structuredAction,
            sourceLinks: aiRes.sourceLinks || aiRes.structuredAction?.sourceLinks,
            researchMeta: aiRes.researchMeta || aiRes.structuredAction?.researchMeta,
            suggestedFollowups: aiRes.suggestedFollowups,
            missingAppOffer: aiRes.structuredAction?.missingAppOffer,
            dynamicFeatureId: aiRes.dynamicFeatureId,
            selfHealSummary: aiRes.selfHealSummary,
            status: finalStatus,
          });
        }
        setStreamingMsgId(null);
        const fullSpokenText = resolveFullSpokenText(
          aiRes.spokenResponse,
          aiRes.displayText
        );
        const resolvedPersona =
          aiRes.structuredAction?.companionPersona ||
          (preCompanion.personaChanged ? preCompanion.persona : undefined);
        const resolvedRel =
          aiRes.structuredAction?.relationshipMode ||
          (preCompanion.relationshipChanged ? preCompanion.relationshipMode : undefined);
        if (resolvedPersona || resolvedRel) {
          syncCompanionStateFromResponse(resolvedPersona, resolvedRel);
        }
        setActiveAction(aiRes.structuredAction || null);
        setVoiceStatusText(aiRes.spokenResponse || fullSpokenText);
        setVoiceFullSpeakText(fullSpokenText);

        const act = aiRes.structuredAction;
        if (
          act &&
          (act.app === 'OfflineMusic' ||
            /pause|stop|play|resume/i.test(String(act.action || '')))
        ) {
          audioFocusManager.clearPendingLocalResume();
        }

        const effectiveMode =
          settingsRef.current.interactionMode ||
          (settingsRef.current.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice');
        const willSpeak =
          effectiveMode !== 'text_only' &&
          settingsRef.current.autoSpeakEnabled !== false &&
          Boolean(fullSpokenText);
        if (willSpeak && fullSpokenText) {
          if (effectiveMode === 'voice_only' && !isSpeakingModeRef.current) {
            liveVoiceSessionManager.startLiveMode(settingsRef.current.wakeWord || 'Jarvis');
            setIsSpeakingMode(true);
          }
          if (shouldStreamSpeak) {
            void voiceManager.finishStreamingSpeechSession(aiRes.spokenResponse, aiRes.displayText);
          } else {
            voiceManager.speak(fullSpokenText);
          }
        } else if (shouldStreamSpeak) {
          voiceManager.abortStreamingSpeechSession();
        }

        if (
          aiRes.structuredAction &&
          aiRes.structuredAction.action !== 'none' &&
          aiRes.structuredAction.app !== 'Google Research'
        ) {
          await handleExecuteAction(aiRes.structuredAction);
        }
        photoToUseForEditorRef.current = null;
      } catch (err: any) {
        if (shouldStreamSpeak) {
          voiceManager.abortStreamingSpeechSession();
        }
        if (streamFlushTimer !== null) {
          window.clearTimeout(streamFlushTimer);
          streamFlushTimer = null;
        }
        if (err?.name === 'AbortError' || reqController.signal.aborted) {
          if (!supersededControllersRef.current.has(reqController)) {
            if (streamMsgId && latestStreamText.trim()) {
              chatHistoryManager.updateMessage(streamMsgId, {
                text: latestStreamText.trim(),
                displayText: `${latestStreamText.trim()}\n\n*⏹️ Response rok diya gaya.*`,
                status: 'cancelled',
              });
            } else {
              chatHistoryManager.addMessage({
                sessionId: chatHistoryManager.getCurrentSessionId(),
                sender: 'jarvis',
                text: 'Jawab generation user ne rok diya.',
                displayText: '⏹️ *Jawab rok diya gaya. Aap naya sawaal pooch sakte hain ya Retry par tap karein.*',
                status: 'cancelled',
              });
            }
            setVoiceStatusText('Generation rok diya gaya.');
          }
        } else {
          const classifiedType = String(err?.classifiedError?.type || '');
          const errMsg =
            err?.classifiedError?.userMessageHi ||
            err?.message ||
            'Yaar, abhi jawab dene mein thodi dikkat aa gayi. Ek baar dubara try kar lein?';
          const skipAutoHeal =
            ['auth', 'quota', 'not_found', 'offline', 'timeout', 'bad_request'].includes(classifiedType) ||
            /404|401|403|429|Auth Gate|quota|unreachable|Timeout|Internet connection band|GEMINI_API_KEY/i.test(
              errMsg
            );
          if (!skipAutoHeal) {
            void selfHealingManager.reportAndAutoFix('AppSendPrompt', err, finalPrompt);
          }
          if (streamMsgId) {
            chatHistoryManager.updateMessage(streamMsgId, {
              text: errMsg,
              displayText: latestStreamText.trim()
                ? `${latestStreamText.trim()}\n\n> ⚠️ ${errMsg}`
                : `### ⚠️ Command Notice\n\n${errMsg}`,
              status: 'cancelled',
            });
          } else {
            chatHistoryManager.addMessage({
              sessionId: chatHistoryManager.getCurrentSessionId(),
              sender: 'jarvis',
              text: errMsg,
              displayText: `### ⚠️ Command Notice\n\n${errMsg}`,
              status: 'cancelled',
            });
          }
          setVoiceStatusText(errMsg);
          const effectiveMode =
            settingsRef.current.interactionMode ||
            (settingsRef.current.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice');
          if (
            effectiveMode !== 'text_only' &&
            (fromVoice || settingsRef.current.autoSpeakEnabled !== false)
          ) {
            setVoiceFullSpeakText(errMsg);
            voiceManager.speak(errMsg);
          }
        }
      } finally {
        if (streamFlushTimer !== null) {
          window.clearTimeout(streamFlushTimer);
          streamFlushTimer = null;
        }
        const isStillCurrent = activeRequestAbortRef.current === reqController;
        if (isStillCurrent) {
          activeRequestAbortRef.current = null;
          isSendingRef.current = false;
          setStreamingMsgId(null);
        }
        if (fromVoice) {
          audioFocusManager.releaseFocus(
            'processing',
            settingsRef.current.autoSpeakEnabled === false
          );
        }
        if (isStillCurrent) {
          const finalPhase: OrbState = voiceManager.isSpeaking()
            ? 'speaking'
            : liveVoiceSessionManager.getSnapshot().paused
            ? 'paused'
            : 'idle';
          setOrbState((prev) =>
            voiceManager.isSpeaking()
              ? 'speaking'
              : liveVoiceSessionManager.getSnapshot().paused
              ? 'paused'
              : prev === 'thinking'
              ? 'idle'
              : prev
          );
          liveVoiceSessionManager.setPhase(finalPhase);
        }
      }
    },
    [attachedPhoto, effectiveUserName, handleExecuteAction, syncCompanionStateFromResponse, useWebGrounding]
  );

  handleSendPromptRef.current = handleSendPrompt;

  const openLiveVoiceMode = useCallback(() => {
    voiceManager.unlockAudio();
    liveVoiceSessionManager.startLiveMode(settingsRef.current.wakeWord || 'Jarvis');
    setIsSpeakingMode(true);
  }, []);

  // Stop in-flight AI response generation cleanly
  const handleStopGeneration = useCallback(() => {
    soundEffects.play('click');
    if (activeRequestAbortRef.current) {
      activeRequestAbortRef.current.abort();
      activeRequestAbortRef.current = null;
    }
    voiceManager.stop();
    isSendingRef.current = false;
    setRegeneratingMsgId(null);
    setContinuingMsgId(null);
    setStreamingMsgId(null);
    setOrbState('idle');
    setVoiceStatusText('Jawab rok diya gaya.');
  }, []);

  // Regenerate or retry an existing JARVIS response using its preceding user prompt
  const handleRegenerateMessage = useCallback(
    async (jarvisMsgId: string) => {
      if (isSendingRef.current) return;
      const activeMsgs = chatHistoryManager.getActiveSessionMessages();
      const targetIdx = activeMsgs.findIndex((m) => m.id === jarvisMsgId);
      if (targetIdx < 0) return;

      let promptMsg: ChatMessage | undefined;
      for (let i = targetIdx - 1; i >= 0; i--) {
        if (activeMsgs[i].sender === 'user') {
          promptMsg = activeMsgs[i];
          break;
        }
      }
      if (!promptMsg) return;

      const reqController = new AbortController();
      activeRequestAbortRef.current = reqController;
      isSendingRef.current = true;
      setRegeneratingMsgId(jarvisMsgId);
      setOrbState('thinking');
      setVoiceStatusText('Dubara jawab taiyar kar raha hoon...');

      let lastRegenFlushMs = 0;
      let latestRegenText = '';
      let regenFlushTimer: number | null = null;

      try {
        const contextHistory = activeMsgs.slice(0, targetIdx);
        const aiRes = await aiManager.processCommand(
          promptMsg.text || promptMsg.displayText || '',
          contextHistory,
          effectiveUserName,
          null,
          {
            groundingMode: useWebGrounding,
            autoResearch: settingsRef.current.autoResearchEnabled !== false && useWebGrounding,
            signal: reqController.signal,
            persona: String(settingsRef.current.selectedVoiceId || '').includes('friday')
              ? 'friday'
              : 'jarvis',
            relationshipMode: String(settingsRef.current.selectedVoiceId || '').includes('friday')
              ? settingsRef.current.companionRelationshipMode || 'friend'
              : 'friend',
            onStreamChunk: (partialDisplayText) => {
              latestRegenText = partialDisplayText;
              const flushNow = () => {
                if (reqController.signal.aborted || !latestRegenText) return;
                lastRegenFlushMs = Date.now();
                setStreamingMsgId(jarvisMsgId);
                chatHistoryManager.updateMessage(
                  jarvisMsgId,
                  { text: latestRegenText, displayText: latestRegenText },
                  { skipCloudSync: true }
                );
              };
              if (Date.now() - lastRegenFlushMs >= 65) {
                flushNow();
              } else if (regenFlushTimer === null) {
                regenFlushTimer = window.setTimeout(() => {
                  regenFlushTimer = null;
                  flushNow();
                }, 65);
              }
            },
          }
        );

        if (regenFlushTimer !== null) {
          window.clearTimeout(regenFlushTimer);
          regenFlushTimer = null;
        }

        chatHistoryManager.updateMessage(jarvisMsgId, {
          text: aiRes.spokenResponse,
          displayText: aiRes.displayText,
          structuredAction: aiRes.structuredAction,
          sourceLinks: aiRes.sourceLinks || aiRes.structuredAction?.sourceLinks,
          researchMeta: aiRes.researchMeta || aiRes.structuredAction?.researchMeta,
          suggestedFollowups: aiRes.suggestedFollowups,
          missingAppOffer: aiRes.structuredAction?.missingAppOffer,
          dynamicFeatureId: aiRes.dynamicFeatureId,
          selfHealSummary: aiRes.selfHealSummary,
          status: aiRes.isError ? 'cancelled' : 'executed',
        });
        setStreamingMsgId(null);
        const fullSpokenText = resolveFullSpokenText(
          aiRes.spokenResponse,
          aiRes.displayText
        );
        setVoiceStatusText(aiRes.spokenResponse || fullSpokenText);
        setVoiceFullSpeakText(fullSpokenText);
        if (settingsRef.current.autoSpeakEnabled !== false && fullSpokenText) {
          voiceManager.speak(fullSpokenText);
        }
      } catch (err: any) {
        if (regenFlushTimer !== null) {
          window.clearTimeout(regenFlushTimer);
          regenFlushTimer = null;
        }
        if (err?.name !== 'AbortError' && !reqController.signal.aborted) {
          setStatusNotice(err?.message || 'Regenerate karne mein problem aayi.');
        }
      } finally {
        if (regenFlushTimer !== null) {
          window.clearTimeout(regenFlushTimer);
          regenFlushTimer = null;
        }
        if (activeRequestAbortRef.current === reqController) {
          activeRequestAbortRef.current = null;
        }
        isSendingRef.current = false;
        setRegeneratingMsgId(null);
        setStreamingMsgId(null);
        setOrbState((prev) =>
          voiceManager.isSpeaking() ? 'speaking' : prev === 'thinking' ? 'idle' : prev
        );
      }
    },
    [effectiveUserName, useWebGrounding]
  );

  // Seamlessly continue a cut-off or partial JARVIS response without repeating
  const handleContinueMessage = useCallback(
    async (jarvisMsgId: string) => {
      if (isSendingRef.current) return;
      const activeMsgs = chatHistoryManager.getActiveSessionMessages();
      const targetMsg = activeMsgs.find((m) => m.id === jarvisMsgId);
      if (!targetMsg || targetMsg.sender !== 'jarvis') return;

      const existingDisplay = String(targetMsg.displayText || targetMsg.text || '').trim();
      const existingSpoken = String(targetMsg.text || targetMsg.displayText || '').trim();
      if (!existingDisplay) return;

      const reqController = new AbortController();
      activeRequestAbortRef.current = reqController;
      isSendingRef.current = true;
      setContinuingMsgId(jarvisMsgId);
      setOrbState('thinking');
      setVoiceStatusText('Jawab aage continue kar raha hoon...');

      try {
        const trailingExcerpt = existingDisplay.slice(-600);
        const continuePrompt = `Apna pichla jawab bina repeat kiye yahin se aage continue aur complete karo. Pichle jawab ka aakhri hissa yeh tha:\n\n"${trailingExcerpt}"`;
        const aiRes = await aiManager.processCommand(
          continuePrompt,
          activeMsgs,
          effectiveUserName,
          null,
          {
            groundingMode: false,
            autoResearch: false,
            signal: reqController.signal,
            persona: String(settingsRef.current.selectedVoiceId || '').includes('friday')
              ? 'friday'
              : 'jarvis',
            relationshipMode: String(settingsRef.current.selectedVoiceId || '').includes('friday')
              ? settingsRef.current.companionRelationshipMode || 'friend'
              : 'friend',
          }
        );

        const addDisplay = String(aiRes.displayText || aiRes.spokenResponse || '').trim();
        const addSpoken = String(aiRes.spokenResponse || aiRes.displayText || '').trim();
        if (addDisplay && !aiRes.isError) {
          const mergedDisplay = `${existingDisplay}\n\n${addDisplay}`;
          const mergedSpoken = `${existingSpoken} ${addSpoken}`.trim();
          chatHistoryManager.updateMessage(jarvisMsgId, {
            displayText: mergedDisplay,
            text: mergedSpoken,
            status: 'executed',
          });
          setVoiceStatusText(addSpoken);
          setVoiceFullSpeakText(addSpoken);
          if (settingsRef.current.autoSpeakEnabled !== false && addSpoken) {
            voiceManager.speak(addSpoken);
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError' && !reqController.signal.aborted) {
          setStatusNotice(err?.message || 'Jawab aage continue karne mein problem aayi.');
        }
      } finally {
        const isStillCurrent = activeRequestAbortRef.current === reqController;
        if (isStillCurrent) {
          activeRequestAbortRef.current = null;
          isSendingRef.current = false;
          setContinuingMsgId(null);
          setOrbState((prev) =>
            voiceManager.isSpeaking() ? 'speaking' : prev === 'thinking' ? 'idle' : prev
          );
        }
      }
    },
    [effectiveUserName]
  );

  // Edit an existing user prompt, truncate replies after it, and regenerate cleanly
  const handleEditAndResendMessage = useCallback(
    async (userMsgId: string, editedText: string) => {
      const cleaned = String(editedText || '').trim();
      if (!cleaned) return;

      if (activeRequestAbortRef.current) {
        supersededControllersRef.current.add(activeRequestAbortRef.current);
        activeRequestAbortRef.current.abort();
        activeRequestAbortRef.current = null;
      }
      voiceManager.stop();

      const sessionId = chatHistoryManager.getCurrentSessionId();
      const updatedUserMsg = chatHistoryManager.truncateSessionAfterMessage(
        sessionId,
        userMsgId,
        cleaned
      );
      if (!updatedUserMsg) return;

      const reqController = new AbortController();
      activeRequestAbortRef.current = reqController;
      isSendingRef.current = true;
      setOrbState('thinking');
      setVoiceStatusText('Edited message par naya jawab bana raha hoon...');

      try {
        const historySnapshot = chatHistoryManager.getActiveSessionMessages();
        const aiRes = await aiManager.processCommand(
          cleaned,
          historySnapshot,
          effectiveUserName,
          null,
          {
            groundingMode: useWebGrounding,
            autoResearch: settingsRef.current.autoResearchEnabled !== false && useWebGrounding,
            signal: reqController.signal,
            persona: String(settingsRef.current.selectedVoiceId || '').includes('friday')
              ? 'friday'
              : 'jarvis',
            relationshipMode: String(settingsRef.current.selectedVoiceId || '').includes('friday')
              ? settingsRef.current.companionRelationshipMode || 'friend'
              : 'friend',
          }
        );

        chatHistoryManager.addMessage({
          sessionId,
          sender: 'jarvis',
          text: aiRes.spokenResponse,
          displayText: aiRes.displayText,
          structuredAction: aiRes.structuredAction,
          sourceLinks: aiRes.sourceLinks || aiRes.structuredAction?.sourceLinks,
          researchMeta: aiRes.researchMeta || aiRes.structuredAction?.researchMeta,
          suggestedFollowups: aiRes.suggestedFollowups,
          missingAppOffer: aiRes.structuredAction?.missingAppOffer,
          dynamicFeatureId: aiRes.dynamicFeatureId,
          selfHealSummary: aiRes.selfHealSummary,
          status: aiRes.isError ? 'cancelled' : 'executed',
        });

        const fullSpokenText = resolveFullSpokenText(
          aiRes.spokenResponse,
          aiRes.displayText
        );
        setActiveAction(aiRes.structuredAction || null);
        setVoiceStatusText(aiRes.spokenResponse || fullSpokenText);
        setVoiceFullSpeakText(fullSpokenText);
        if (settingsRef.current.autoSpeakEnabled !== false && fullSpokenText) {
          voiceManager.speak(fullSpokenText);
        }
        if (
          aiRes.structuredAction &&
          aiRes.structuredAction.action !== 'none' &&
          aiRes.structuredAction.app !== 'Google Research'
        ) {
          await handleExecuteAction(aiRes.structuredAction);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError' && !reqController.signal.aborted) {
          const errMsg = err?.message || 'Edited prompt par jawab banane mein problem aayi.';
          chatHistoryManager.addMessage({
            sessionId,
            sender: 'jarvis',
            text: errMsg,
            displayText: `### ⚠️ Command Notice\n\n${errMsg}`,
            status: 'cancelled',
          });
        }
      } finally {
        if (activeRequestAbortRef.current === reqController) {
          activeRequestAbortRef.current = null;
          isSendingRef.current = false;
          setOrbState((prev) =>
            voiceManager.isSpeaking() ? 'speaking' : prev === 'thinking' ? 'idle' : prev
          );
        }
      }
    },
    [effectiveUserName, handleExecuteAction, useWebGrounding]
  );

  // Voice recording toggle (both Home composer and SpeakingChatView) — stable identity so Live Voice timers never cancel mid-turn
  const handleToggleListening = useCallback(async () => {
    if (isRecordingRef.current || speechManager.isListening()) {
      // Manual Mic OFF always cancels cleanly & silently without committing phantom/noise buffers
      speechManager.stopRecording(false);
      soundEffects.setMicActive(false);
      setIsRecording(false);
      setAudioLevel(0);
      setTranscriptText('');
      setOrbState('idle');
      return;
    }

    soundEffects.setMicActive(true);
    voiceManager.unlockAudio();
    voiceManager.stop();

    const permResult = await permissionManager.ensureMicrophonePermission();
    if (!permResult.granted) {
      soundEffects.setMicActive(false);
      setPermissionPrompt({
        featureKey: 'microphone',
        title: 'Microphone Permission Required',
        reasonHindi:
          'JARVIS ko aapki Hindi aur Hinglish aawaz sunne ke liye Microphone permission chahiye.',
        reasonEnglish: 'Allow Microphone access to issue voice commands to JARVIS.',
        deniedMessage: permResult.message || 'Microphone permission denied.',
        onAllow: () => {
          setPermissionPrompt(null);
          permissionManager.openNativeAppSettings();
        },
        onCancel: () => setPermissionPrompt(null),
      });
      return;
    }

    setOrbState('listening');
    setVoiceStatusText('Sun raha hoon Boss...');
    setTranscriptText('');
    setIsRecording(true);
    liveVoiceSessionManager.setLiveTranscript('');
    liveVoiceSessionManager.setPhase('listening', 'Sun raha hoon Boss...');

    speechManager.startRecording({
      autoCompleteOnSilence: true,
      silenceDurationMs: 2200,
      onTranscriptChange: (text) => {
        setTranscriptText(text);
        liveVoiceSessionManager.setLiveTranscript(text);
        if (!isSpeakingModeRef.current) {
          setInputText(text);
        }
      },
      onAudioLevel: (lvl) => {
        setAudioLevel(lvl);
      },
      onStateChange: (recording) => {
        setIsRecording(recording);
        if (!recording) {
          setAudioLevel(0);
        }
      },
      onBargeInStop: () => {
        voiceManager.stop();
        audioFocusManager.forceReleaseAll(true);
        setIsRecording(false);
        setAudioLevel(0);
        setTranscriptText('');
        setInputText('');
        setOrbState('idle');
        setVoiceStatusText('Thik hai, chup ho gaya.');
      },
      onComplete: (finalTranscript) => {
        setIsRecording(false);
        setAudioLevel(0);
        const cleaned = (finalTranscript || '').trim();
        if (cleaned) {
          handleSendPromptRef.current(cleaned, undefined, undefined, true);
        } else {
          setOrbState('idle');
          setVoiceStatusText('Koi aawaz nahi sunayi di. Dubara bolein.');
        }
      },
      onError: (err) => {
        setIsRecording(false);
        setAudioLevel(0);
        setOrbState('idle');
        setVoiceStatusText(err || 'Mic error');
        setStatusNotice(err);
      },
    });
  }, []);

  // Register background wake-word callback & keep Wake / Live Voice continuous outside app
  useEffect(() => {
    const onWakeTrigger = (inlineCommand?: string) => {
      if (inlineCommand && inlineCommand.trim()) {
        handleSendPromptRef.current(inlineCommand.trim(), undefined, undefined, true);
      } else if (!isSpeakingModeRef.current) {
        // SpeakingChatView auto-starts microphone cleanly once on mount — no double-toggle
        openLiveVoiceMode();
      } else if (!speechManager.isListening() && !voiceManager.isSpeaking()) {
        handleToggleListening();
      }
    };
    wakeCallbackRef.current = onWakeTrigger;
    backgroundWakeManager.setOnWakeCallback(onWakeTrigger);
  }, [handleToggleListening, openLiveVoiceMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let resumeMicTimer: ReturnType<typeof setTimeout> | null = null;

    const handleVisibility = () => {
      const isAndroid = Boolean((window as any).JarvisAndroid);
      if (document.visibilityState === 'hidden') {
        if (resumeMicTimer) {
          clearTimeout(resumeMicTimer);
          resumeMicTimer = null;
        }
        if (isAndroid) {
          if (speechManager.isListening()) {
            speechManager.stopRecording(false);
            setIsRecording(false);
            setAudioLevel(0);
            setOrbState((prev) => (prev === 'speaking' ? 'speaking' : 'idle'));
          }
          // Keep background wake / Live Mode service + Floating Orb running only when permitted by user toggle
          const bgLiveAllowed = settingsRef.current.backgroundLiveListeningEnabled !== false;
          const liveWantBg =
            bgLiveAllowed &&
            (liveVoiceSessionManager.getSnapshot().active ||
              (isSpeakingModeRef.current && permissionManager.hasNativeMicrophonePermission()));
          if (settingsRef.current.wakeWordEnabled || liveWantBg) {
            permissionManager.setWakeFloatingOrbEnabled(
              settingsRef.current.floatingOrbEnabled !== false
            );
            const started = permissionManager.startWakeForegroundService(
              settingsRef.current.wakeWord || 'Jarvis'
            );
            if (started) {
              permissionManager.resumeWakeForegroundService();
              if (!settingsRef.current.wakeWordEnabled) {
                tempOutsideWakeStartedRef.current = true;
              }
            }
          } else if (!bgLiveAllowed && (liveVoiceSessionManager.getSnapshot().active || isSpeakingModeRef.current)) {
            liveVoiceSessionManager.pauseLiveMode(
              'Background live listening OFF hai — JARVIS par wapas aakar Resume karein.'
            );
            if (!settingsRef.current.wakeWordEnabled) {
              permissionManager.stopWakeForegroundService();
            }
          }
        }
      } else if (document.visibilityState === 'visible') {
        if (tempOutsideWakeStartedRef.current) {
          tempOutsideWakeStartedRef.current = false;
          if (!settingsRef.current.wakeWordEnabled && !liveVoiceSessionManager.getSnapshot().active) {
            permissionManager.stopWakeForegroundService();
          }
        }
        if (
          isSpeakingModeRef.current &&
          !liveVoiceSessionManager.getSnapshot().paused &&
          !speechManager.isListening() &&
          !voiceManager.isSpeaking() &&
          !isSendingRef.current
        ) {
          resumeMicTimer = setTimeout(() => {
            if (
              isSpeakingModeRef.current &&
              !liveVoiceSessionManager.getSnapshot().paused &&
              !speechManager.isListening() &&
              !voiceManager.isSpeaking() &&
              !isSendingRef.current &&
              document.visibilityState === 'visible'
            ) {
              handleToggleListening();
            }
          }, 480);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (resumeMicTimer) clearTimeout(resumeMicTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [handleToggleListening]);

  // Handle Android Default Digital Assistant (ASSIST / VOICE_COMMAND / VoiceInteractionSession) launches
  const activateAssistPayload = useCallback(
    (payload?: { query?: string; source?: string }) => {
      if (typeof window !== 'undefined') {
        (window as any).__JARVIS_ASSIST_ACK__ = true;
        delete (window as any).__JARVIS_PENDING_ASSIST_LAUNCH__;
      }
      const query = typeof payload?.query === 'string' ? payload.query.trim() : '';
      if (!currentUserRef.current) {
        pendingAssistRef.current = { query };
        return;
      }

      voiceManager.unlockAudio();
      if (query) {
        handleSendPromptRef.current(query, undefined, undefined, true);
      } else if (!isSpeakingModeRef.current) {
        openLiveVoiceMode();
      } else if (!speechManager.isListening() && !voiceManager.isSpeaking()) {
        handleToggleListening();
      }
    },
    [handleToggleListening, openLiveVoiceMode]
  );

  useEffect(() => {
    const onNativeAssist = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      activateAssistPayload(detail);
    };
    window.addEventListener('jarvis-native-assist', onNativeAssist);

    const queued = (window as any).__JARVIS_PENDING_ASSIST_LAUNCH__;
    if (queued) {
      activateAssistPayload(queued);
    }

    return () => {
      window.removeEventListener('jarvis-native-assist', onNativeAssist);
    };
  }, [activateAssistPayload]);

  useEffect(() => {
    if (currentUser && pendingAssistRef.current) {
      const queued = pendingAssistRef.current;
      pendingAssistRef.current = null;
      activateAssistPayload(queued);
    }
  }, [currentUser, activateAssistPayload]);

  // Handle missing Play Store app offer actions in ChatView
  const handleInstallAppOffer = useCallback((offer: MissingAppOffer) => {
    soundEffects.play('confirm');
    const currentMsgs = chatHistoryManager.getActiveSessionMessages();
    const target = [...currentMsgs]
      .reverse()
      .find((m) => m.missingAppOffer?.appName === offer.appName);
    if (target) {
      chatHistoryManager.updateMessage(target.id, {
        missingAppOffer: { ...offer, status: 'installing' },
      });
    }
    const targetUrl =
      typeof window !== 'undefined' && (window as any).JarvisAndroid
        ? offer.playStoreUrl
        : offer.playStoreWebUrl;
    openExternalSafely(targetUrl || offer.playStoreWebUrl);
  }, []);

  const handleCancelAppOffer = useCallback((offer: MissingAppOffer) => {
    soundEffects.play('click');
    const currentMsgs = chatHistoryManager.getActiveSessionMessages();
    const target = [...currentMsgs]
      .reverse()
      .find((m) => m.missingAppOffer?.appName === offer.appName);
    if (target) {
      chatHistoryManager.updateMessage(target.id, {
        missingAppOffer: { ...offer, status: 'cancelled' },
      });
    }
  }, []);

  // File handlers for image and document upload
  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await processImageFile(file);
      setAttachedPhoto(processed);
      soundEffects.play('confirm');
    } catch (err: any) {
      setStatusNotice(err?.message || 'Photo load karne mein problem aayi.');
    }
  };

  const handleExtractOcrFromImage = useCallback(
    async (source: Blob | File | string, fileName: string = 'photo.jpg') => {
      setIsReadingDoc(true);
      setStatusNotice(`Photo "${fileName}" se text (OCR) nikala ja raha hai...`);
      try {
        const res = await documentReaderManager.extractImageOcrText(source, fileName);
        const snippet = res.text.slice(0, 6000);
        setInputText(`Photo "${res.fileName}" mein likhe is text ko samjhao / summarize karo:\n\n${snippet}`);
        setStatusNotice(`Photo OCR complete (${res.characters} chars extracted). Send karein!`);
        soundEffects.play('confirm');
        composerInputRef.current?.focus();
      } catch (err: any) {
        setStatusNotice(err?.message || 'Photo se text nahi padha ja saka.');
      } finally {
        setIsReadingDoc(false);
      }
    },
    []
  );

  const handleOcrPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleExtractOcrFromImage(file, file.name);
  };

  const handleDocumentSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsReadingDoc(true);
    setStatusNotice(`Document "${file.name}" padha ja raha hai...`);
    try {
      const res = await documentReaderManager.readFile(file);
      const snippet = res.text.slice(0, 6000);
      const docPrompt = `Document "${res.fileName}" ka summary aur main points Hindi/Hinglish mein batao:\n\n${snippet}`;
      setInputText(docPrompt);
      if (res.warnings.length > 0) {
        setStatusNotice(res.warnings[0]);
      } else {
        setStatusNotice(`"${res.fileName}" padh liya gaya (${res.characters} chars). Send karein.`);
      }
      soundEffects.play('confirm');
    } catch (err: any) {
      setStatusNotice(err?.message || 'Document read nahi ho saka.');
    } finally {
      setIsReadingDoc(false);
    }
  };

  // Active session messages filtered by search query if active
  const sessionMessages = useMemo(() => {
    if (searchQuery.trim()) {
      return chatHistoryManager.searchMessages(searchQuery.trim());
    }
    return allMessages.filter(
      (m) => (m.sessionId || activeSessionId) === activeSessionId
    );
  }, [allMessages, activeSessionId, searchQuery]);

  const currentVoiceProfile = useMemo(() => {
    const allProfiles = [...DEFAULT_VOICES, ...(settings.customVoices || [])];
    return (
      allProfiles.find((v) => v.id === settings.selectedVoiceId) ||
      voiceManager.getCurrentProfile()
    );
  }, [settings.customVoices, settings.selectedVoiceId]);

  // If user is not authenticated yet, show LoginScreen
  if (!currentUser) {
    return (
      <LoginScreen
        isDark={isDark}
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          appManager.syncDynamicallyDiscoveredAndroidApps();
        }}
      />
    );
  }

  const hasComposerContent = Boolean(inputText.trim() || attachedPhoto);

  return (
    <div
      id="jarvis-app-root"
      className={`min-h-0 h-[100dvh] w-full flex flex-col relative overflow-hidden transition-colors ${
        isDark
          ? 'bg-[radial-gradient(circle_at_50%_24%,#0d2248_0%,#050d20_45%,#030712_100%)] text-slate-100'
          : 'bg-[radial-gradient(circle_at_50%_18%,#e2eeff_0%,#f4f7fc_55%,#f8fafc_100%)] text-slate-900'
      }`}
    >
      {/* Subtle Ambient Blue Glow Layer */}
      <div
        className="pointer-events-none absolute inset-0 jarvis-ambient-canvas opacity-80"
        aria-hidden="true"
      />

      {/* Top Navigation Bar */}
      <div className="relative z-20 flex flex-col shrink-0">
        <HUDHeader
          isDark={isDark}
          isOnline={isOnline}
          connectionState={offlineSnap.connectionState}
          isModelLoading={offlineSnap.isModelLoading}
          onOpenOfflineMode={() => setIsOfflineModeOpen(true)}
          hasMessages={sessionMessages.length > 0}
          isSearchOpen={isChatSearchOpen}
          onToggleSearch={() => {
            setIsChatSearchOpen((prev) => {
              const next = !prev;
              if (!next) setSearchQuery('');
              return next;
            });
          }}
          onOpenMenu={() => setIsMenuOpen(true)}
          onOpenSettings={() => setSettingsModalTab('menu')}
          onNewChat={() => {
            chatHistoryManager.startNewSession();
            setSearchQuery('');
            setIsChatSearchOpen(false);
            composerInputRef.current?.focus();
          }}
          onOpenTerminal={() => setIsTerminalOpen(true)}
          onOpenHistory={() => setIsHistoryOpen(true)}
          onOpenApps={() => setIsAppsOpen(true)}
          onOpenMissionControl={() => setIsMissionControlOpen(true)}
          onOpenLiveVoice={openLiveVoiceMode}
          autoSpeakEnabled={
            (settings.interactionMode || (settings.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice')) !==
            'text_only'
          }
          isSpeakingVoice={isSpeakingVoice}
          onToggleAutoSpeak={() => {
            const currentSpeak =
              (settings.interactionMode ||
                (settings.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice')) !== 'text_only';
            const nextSpeak = !currentSpeak;
            if (!nextSpeak) voiceManager.stop();
            applySettings({
              ...settings,
              interactionMode: nextSpeak ? 'text_and_voice' : 'text_only',
              autoSpeakEnabled: nextSpeak,
              autoSpeakExplicitlyDisabled: !nextSpeak,
            });
          }}
          onStopSpeaking={() => voiceManager.stop()}
          onClearHistory={() => {
            chatHistoryManager.clearHistory();
            setSearchQuery('');
            setIsChatSearchOpen(false);
            setStatusNotice('Conversation history cleared.');
          }}
          voiceName={currentVoiceProfile?.name || 'Jarvis'}
          accessibilityActive={Boolean(settings.accessibilityServiceEnabled)}
        />

        {/* Offline Banner when internet is disconnected or Offline Mode is forced */}
        {!isOnline && (
          <button
            type="button"
            onClick={() => setIsOfflineModeOpen(true)}
            className={`w-full px-4 py-1.5 flex items-center justify-between gap-2 text-xs border-b text-left cursor-pointer transition-colors ${
              isDark
                ? 'bg-amber-950/50 hover:bg-amber-950/70 border-amber-500/25 text-amber-200'
                : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {offlineSnap.preference === 'offline'
                  ? 'Manual Offline Mode active — on-device commands, notes & local memory ready.'
                  : 'Internet band hai — Offline AI engine active (no cloud calls).'}
              </span>
            </span>
            <span className="shrink-0 underline underline-offset-2 text-[11px] font-medium">
              Manage
            </span>
          </button>
        )}

        {/* Actionable Notice Banner (with direct Server Setup & Phone Voice opt-in when relevant) */}
        {statusNotice && (
          <div
            className={`px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b animate-fade-in backdrop-blur-md ${
              isDark
                ? 'bg-[#0a162d]/90 border-sky-400/15 text-slate-200'
                : 'bg-blue-50/90 border-blue-200 text-slate-800'
            }`}
          >
            <span className="flex-1 min-w-[180px] font-medium leading-snug">{statusNotice}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {/AI Server|Remote AI Backend|Server URL|Authentication|Neural Voice|Auth Gate|auth-gate|404|unreachable|GEMINI_API_KEY|quota|rate limit|credits|billing|AI service/i.test(
                statusNotice
              ) && (
                <>
                  {!settings.allowOfflineDeviceVoiceFallback && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('confirm');
                        try {
                          localStorage.setItem('jarvis_phone_voice_user_pref_v1', 'enabled');
                        } catch {}
                        voiceManager.unlockAudio();
                        applySettings({
                          ...settingsRef.current,
                          allowOfflineDeviceVoiceFallback: true,
                          autoSpeakEnabled: true,
                          interactionMode:
                            settingsRef.current.interactionMode === 'text_only'
                              ? 'text_and_voice'
                              : settingsRef.current.interactionMode || 'text_and_voice',
                        });
                        setStatusNotice(null);
                        void voiceManager.speak(
                          'Phone Voice Backup ON ho gaya hai. Ab har jawab automatic bolkar sunaya jayega.'
                        );
                      }}
                      className="min-h-[28px] px-2.5 rounded-lg liquid-send-btn text-white font-medium cursor-pointer"
                    >
                      Use Phone Voice
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setStatusNotice(null);
                      setSettingsModalTab('connected_apps');
                    }}
                    className={`min-h-[28px] px-2.5 rounded-lg border font-medium cursor-pointer ${
                      isDark
                        ? 'border-sky-400/25 text-sky-200 hover:bg-sky-400/10'
                        : 'border-blue-200 text-blue-700 hover:bg-blue-100'
                    }`}
                  >
                    Server Setup
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className={`p-1 rounded-lg cursor-pointer ${
                  isDark ? 'text-slate-400 hover:bg-white/10' : 'text-slate-500 hover:bg-blue-100'
                }`}
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Workspace: 3D Blue Liquid Orb Home OR Chat Stream */}
      <main className="flex-1 flex flex-col min-h-0 relative z-10">
        {sessionMessages.length === 0 && !searchQuery.trim() ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-6 flex flex-col items-center justify-center">
            <div className="my-auto max-w-lg w-full mx-auto flex flex-col items-center text-center gap-4 sm:gap-5">
              {/* Greeting */}
              <div className="space-y-1">
                <h2
                  className={`text-xl sm:text-[26px] font-semibold tracking-tight ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  Namaste, {effectiveUserName}
                </h2>
                <p
                  className={`text-xs sm:text-sm ${
                    isDark ? 'text-sky-200/65' : 'text-slate-500'
                  }`}
                >
                  {isOnline
                    ? 'Kaise madad kar sakta hoon aaj?'
                    : 'Offline Mode — local commands aur tools ready hain'}
                </p>
              </div>

              {/* Centerpiece 3D Blue Liquid AI Orb connected to REAL assistant state */}
              <AIOrb
                variant="home"
                state={
                  offlineSnap.connectionState === 'switching'
                    ? 'switching'
                    : offlineSnap.isModelLoading
                    ? 'model_loading'
                    : orbState
                }
                audioLevel={audioLevel}
                isOffline={!isOnline}
                onClick={() => {
                  soundEffects.play('click');
                  openLiveVoiceMode();
                }}
              />

              {/* Compact Quick Suggestions */}
              <div className="w-full max-w-md space-y-2.5 pt-1">
                <div className="w-full grid grid-cols-2 gap-2 text-left">
                  {[
                    { label: 'Aaj ki taaza khabar', prompt: 'Aaj ki top news aur weather batao' },
                    { label: '5 min reminder lagao', prompt: '5 minute baad paani peene ka reminder lagao' },
                    { label: 'Jaipur Metro route', prompt: 'Jaipur Metro route aur ticket ki jankari do' },
                    { label: 'Python code help', prompt: 'Ek clean Python script example dikhao' },
                  ].map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendPrompt(item.prompt)}
                      className={`min-h-[46px] px-3.5 py-2.5 rounded-2xl border text-xs sm:text-[13px] font-medium transition-all cursor-pointer ${
                        isDark
                          ? 'liquid-glass-interactive text-slate-200'
                          : 'bg-white/85 hover:bg-blue-50 border-blue-100 text-slate-800 shadow-sm'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Subtle Terminal Shortcut */}
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setIsTerminalOpen(true);
                  }}
                  className={`w-full min-h-[46px] px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                    isDark
                      ? 'bg-[#08152f]/75 hover:bg-[#0d2147]/85 border-sky-400/20 text-sky-200'
                      : 'bg-blue-50/90 hover:bg-blue-100/80 border-blue-200 text-blue-900'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isDark ? 'bg-sky-500/18 text-cyan-300' : 'bg-blue-600 text-white'
                      }`}
                    >
                      <Terminal className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[13px] font-semibold block truncate">
                        Open Terminal
                      </span>
                      <span
                        className={`text-[11px] block truncate ${
                          isDark ? 'text-sky-300/65' : 'text-blue-700/80'
                        }`}
                      >
                        Real commands, workspace &amp; diagnostics
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-mono shrink-0 ${
                      isDark ? 'text-cyan-300' : 'text-blue-700'
                    }`}
                  >
                    &gt;_
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <ChatView
            messages={sessionMessages}
            isThinking={orbState === 'thinking'}
            regeneratingMsgId={regeneratingMsgId}
            continuingMsgId={continuingMsgId}
            streamingMsgId={streamingMsgId}
            onSelectFollowup={(text) => handleSendPrompt(text)}
            onExecuteAction={(action) => handleExecuteAction(action)}
            onInspectAction={(action) => setInspectedAction(action)}
            onInstallApp={handleInstallAppOffer}
            onCancelInstallApp={handleCancelAppOffer}
            onLaunchDynamicFeature={(fid) => {
              const feat = dynamicFeatureManager.getById(fid);
              if (feat) {
                setActiveDynamicFeature(feat);
              } else {
                setSelfEvolutionModal({ isOpen: true, tab: 'features' });
              }
            }}
            onOpenSelfEvolution={(tab) =>
              setSelfEvolutionModal({ isOpen: true, tab })
            }
            onOpenAstrologer={(seed) =>
              setAstrologerState({
                isOpen: true,
                seed: seed || null,
                question: seed?.question || null,
              })
            }
            onRegenerateMessage={handleRegenerateMessage}
            onContinueMessage={handleContinueMessage}
            onRetryMessage={handleRegenerateMessage}
            onEditAndResendMessage={handleEditAndResendMessage}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            isSearchOpen={isChatSearchOpen}
            onCloseSearch={() => setIsChatSearchOpen(false)}
          />
        )}
      </main>

      {/* Bottom Voice & Text Interaction Dock */}
      <footer className="relative z-20 px-3 sm:px-6 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] pt-1.5 shrink-0">
        <div className="max-w-3xl mx-auto flex flex-col gap-2">
          {/* Listening Feedback / Attached Photo / Transcript Preview */}
          {(attachedPhoto || isRecording || (isSpeakingVoice && voiceFullSpeakText)) && (
            <div className="flex items-center gap-2 flex-wrap px-1">
              {isRecording && (
                <div
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium backdrop-blur-md ${
                    isDark
                      ? 'bg-cyan-500/12 border-cyan-400/35 text-cyan-200'
                      : 'bg-blue-50 border-blue-200 text-blue-700'
                  }`}
                >
                  <span className="flex items-center gap-0.5 h-3.5" aria-hidden="true">
                    {[0.4, 0.85, 1, 0.65].map((m, i) => (
                      <span
                        key={i}
                        className="w-0.5 rounded-full bg-cyan-400 transition-transform duration-100"
                        style={{
                          height: '100%',
                          transform: `scaleY(${Math.max(0.28, Math.min(1, 0.3 + audioLevel * 1.4 * m))})`,
                        }}
                      />
                    ))}
                  </span>
                  <span className="truncate max-w-[230px]">
                    {transcriptText || 'Listening... speak now'}
                  </span>
                </div>
              )}

              {!isRecording && isSpeakingVoice && voiceFullSpeakText && (
                <div
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs backdrop-blur-md ${
                    isDark
                      ? 'bg-sky-500/12 border-sky-400/30 text-sky-200'
                      : 'bg-blue-50 border-blue-200 text-blue-700'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                  <span>JARVIS bol raha hai...</span>
                  <button
                    type="button"
                    onClick={() => voiceManager.stop()}
                    className="ml-1 text-[11px] underline cursor-pointer opacity-80 hover:opacity-100"
                  >
                    Stop
                  </button>
                </div>
              )}

              {attachedPhoto && (
                <div
                  className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs backdrop-blur-md ${
                    isDark
                      ? 'bg-[#0a162d]/90 border-sky-400/20 text-slate-200'
                      : 'bg-white border-blue-200 text-slate-800'
                  }`}
                >
                  <img
                    src={attachedPhoto.previewUrl}
                    alt={attachedPhoto.name}
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                  <span className="max-w-[140px] truncate">{attachedPhoto.name}</span>
                  <button
                    type="button"
                    disabled={isReadingDoc}
                    onClick={() =>
                      handleExtractOcrFromImage(attachedPhoto.previewUrl, attachedPhoto.name)
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                      isDark
                        ? 'border-sky-400/30 bg-sky-500/12 text-sky-300 hover:bg-sky-500/20'
                        : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                    }`}
                    title="Extract Hindi/English text from this photo (OCR)"
                  >
                    <ScanText className="w-3 h-3" />
                    <span>{isReadingDoc ? 'Reading...' : 'Read Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openPhotoEditorWith(attachedPhoto, undefined)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      isDark
                        ? 'border-cyan-400/30 bg-cyan-500/12 text-cyan-300 hover:bg-cyan-500/20'
                        : 'border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100'
                    }`}
                    title="Crop, filters, brightness, draw & text edit (Offline)"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttachedPhoto(null)}
                    className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                    title="Remove Photo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Futuristic Dark Glass One-Hand Composer */}
          <div
            className={`relative rounded-[28px] border px-2 py-1.5 flex items-end gap-1.5 transition-all liquid-glass-input ${
              isDark
                ? 'focus-within:border-sky-400/45 focus-within:shadow-[0_0_24px_rgba(37,99,235,0.22)]'
                : 'focus-within:border-blue-400'
            }`}
          >
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <input
              ref={ocrPhotoInputRef}
              type="file"
              accept="image/*"
              onChange={handleOcrPhotoSelect}
              className="hidden"
            />
            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,.json,.docx,.jpg,.jpeg,.png,.webp"
              onChange={handleDocumentSelect}
              className="hidden"
            />

            {/* Quick + Attachment Menu */}
            <div ref={attachMenuContainerRef} className="relative shrink-0 mb-0.5">
              <button
                type="button"
                onClick={() => setIsAttachMenuOpen((prev) => !prev)}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isAttachMenuOpen
                    ? isDark
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-blue-100 text-blue-700'
                    : isDark
                    ? 'text-slate-300 hover:text-sky-200 hover:bg-sky-400/10'
                    : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50'
                }`}
                title="Camera, Photo, OCR & Document"
                aria-label="Attach Camera, Photo or Document"
              >
                <Plus className={`w-5 h-5 transition-transform ${isAttachMenuOpen ? 'rotate-45' : ''}`} />
              </button>

              {isAttachMenuOpen && (
                <div
                  className={`absolute bottom-13 left-0 w-58 rounded-2xl border p-1.5 shadow-2xl z-40 animate-fade-in liquid-glass-elevated ${
                    isDark ? 'text-slate-100' : 'text-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setIsAttachMenuOpen(false);
                      cameraInputRef.current?.click();
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left ${
                      isDark ? 'hover:bg-sky-400/10' : 'hover:bg-blue-50'
                    }`}
                  >
                    <Camera className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Camera se Photo Lo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAttachMenuOpen(false);
                      photoInputRef.current?.click();
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left ${
                      isDark ? 'hover:bg-sky-400/10' : 'hover:bg-blue-50'
                    }`}
                  >
                    <ImagePlus className="w-4 h-4 text-sky-400 shrink-0" />
                    <span>Photo Attach Karein</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAttachMenuOpen(false);
                      openPhotoEditorWith(attachedPhoto, undefined);
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left ${
                      isDark ? 'hover:bg-sky-400/10' : 'hover:bg-blue-50'
                    }`}
                  >
                    <Wand2 className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>Photo Edit Karein</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAttachMenuOpen(false);
                      ocrPhotoInputRef.current?.click();
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left ${
                      isDark ? 'hover:bg-sky-400/10' : 'hover:bg-blue-50'
                    }`}
                  >
                    <ScanText className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Photo Text Read (OCR)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAttachMenuOpen(false);
                      docInputRef.current?.click();
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 cursor-pointer text-left ${
                      isDark ? 'hover:bg-sky-400/10' : 'hover:bg-blue-50'
                    }`}
                  >
                    <FileText className="w-4 h-4 text-indigo-400 shrink-0" />
                    <span>PDF / Document Padhein</span>
                  </button>
                </div>
              )}
            </div>

            <textarea
              ref={composerInputRef}
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendPrompt(inputText);
                }
              }}
              placeholder="Message JARVIS..."
              aria-label="Message JARVIS"
              className={`flex-1 min-w-0 bg-transparent px-1.5 py-2.5 text-[15px] leading-[1.45] resize-none max-h-[136px] overflow-y-auto focus:outline-none ${
                isDark
                  ? 'text-slate-100 placeholder-slate-400/75'
                  : 'text-slate-900 placeholder-slate-400'
              }`}
            />

            {/* Replay Last Response Quick Button when idle & reply exists */}
            {!hasComposerContent && !isRecording && voiceFullSpeakText && (
              <button
                type="button"
                onClick={() => {
                  voiceManager.unlockAudio();
                  if (isSpeakingVoice) {
                    voiceManager.stop();
                  } else {
                    soundEffects.play('click');
                    voiceManager.resetNeuralTtsState();
                    void voiceManager.speak(voiceFullSpeakText);
                  }
                }}
                className={`w-10 h-10 mb-0.5 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                  isSpeakingVoice
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : isDark
                    ? 'text-slate-300 hover:text-sky-300 hover:bg-sky-400/10'
                    : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50'
                }`}
                title={isSpeakingVoice ? 'Stop Speaking' : 'Replay Last Response'}
                aria-label={isSpeakingVoice ? 'Stop Speaking' : 'Replay Last Response'}
              >
                {isSpeakingVoice ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Volume2 className="w-[18px] h-[18px]" />
                )}
              </button>
            )}

            {/* Animated Primary Microphone Button */}
            <button
              type="button"
              onClick={handleToggleListening}
              className={`w-11 h-11 mb-0.5 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 border ${
                isRecording
                  ? 'bg-gradient-to-br from-cyan-500 to-blue-600 border-cyan-300/60 text-white shadow-[0_0_20px_rgba(34,211,238,0.45)] animate-liquid-record'
                  : isDark
                  ? 'bg-sky-500/12 border-sky-400/25 text-sky-300 hover:bg-sky-500/22 hover:text-white'
                  : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
              }`}
              title={isRecording ? 'Stop Recording' : 'Voice Dictation'}
              aria-label={isRecording ? 'Stop Recording' : 'Voice Dictation'}
            >
              {isRecording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {orbState === 'thinking' ? (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className={`w-10 h-10 mb-0.5 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 border ${
                    isDark
                      ? 'bg-rose-500/18 text-rose-300 hover:bg-rose-500/28 border-rose-400/35'
                      : 'bg-rose-50 text-rose-600 hover:bg-rose-100 border-rose-200'
                  }`}
                  title="Stop generating"
                  aria-label="Stop generating"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
                {hasComposerContent && (
                  <button
                    type="button"
                    onClick={() => handleSendPrompt(inputText)}
                    className="w-10 h-10 mb-0.5 rounded-full flex items-center justify-center cursor-pointer shrink-0 liquid-send-btn active:scale-95"
                    title="Interrupt and send new instruction"
                    aria-label="Interrupt and send new instruction"
                  >
                    <ArrowUp className="w-5 h-5" />
                  </button>
                )}
              </div>
            ) : hasComposerContent ? (
              <button
                type="button"
                onClick={() => handleSendPrompt(inputText)}
                className="w-10 h-10 mb-0.5 rounded-full flex items-center justify-center cursor-pointer shrink-0 liquid-send-btn active:scale-95"
                title="Send Message"
                aria-label="Send Message"
              >
                <ArrowUp className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={openLiveVoiceMode}
                className="w-10 h-10 mb-0.5 rounded-full flex items-center justify-center cursor-pointer shrink-0 liquid-send-btn active:scale-95"
                title="Start Continuous Live Voice Mode"
                aria-label="Start Continuous Live Voice Mode"
              >
                <AudioLines className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Live Speaking Voice Overlay */}
      {isSpeakingMode && (
        <SpeakingChatView
          orbState={
            offlineSnap.connectionState === 'switching'
              ? 'switching'
              : offlineSnap.isModelLoading
              ? 'model_loading'
              : orbState
          }
          audioLevel={audioLevel}
          statusText={voiceStatusText}
          speakText={voiceFullSpeakText}
          transcriptText={transcriptText}
          isOffline={!isOnline}
          activeAction={activeAction}
          activeScanningUrl={activeScanningUrl}
          onToggleListening={handleToggleListening}
          onClose={() => {
            if (isRecording || speechManager.isListening()) {
              speechManager.stopRecording(false);
              setIsRecording(false);
            }
            voiceManager.stop();
            liveVoiceSessionManager.stopLiveMode('Live Voice Mode stopped.');
            setOrbState('idle');
            setIsSpeakingMode(false);
          }}
          onSendTextPrompt={(text, photo, fromVoice = false) =>
            handleSendPrompt(text, photo, undefined, fromVoice)
          }
          onExecuteAction={(action) => handleExecuteAction(action)}
          onInspectAction={(action) => setInspectedAction(action)}
          onRequestPermissions={() => setIsPermissionsOpen(true)}
          onOpenGallery={() => setIsGalleryOpen(true)}
          attachedPhoto={attachedPhoto}
          onAttachPhoto={setAttachedPhoto}
          wakeWordEnabled={Boolean(settings.wakeWordEnabled || wakeStatus.listening)}
          backgroundLiveListeningEnabled={settings.backgroundLiveListeningEnabled !== false}
          onToggleBackgroundLiveListening={() => {
            const nextVal = settings.backgroundLiveListeningEnabled === false;
            applySettings({
              ...settings,
              backgroundLiveListeningEnabled: nextVal,
            });
            setStatusNotice(
              nextVal
                ? 'Background Live Listening ON — app minimize hone par bhi JARVIS sunta rahega.'
                : 'Background Live Listening OFF — app minimize hote hi background mic band ho jayega.'
            );
          }}
          floatingOrbEnabled={settings.floatingOrbEnabled !== false}
          onToggleFloatingOrb={() => {
            const nextVal = settings.floatingOrbEnabled === false;
            applySettings({
              ...settings,
              floatingOrbEnabled: nextVal,
            });
            setStatusNotice(
              nextVal
                ? 'Background Live Orb ON — app minimize hone par floating orb screen par dikhega.'
                : 'Background Live Orb OFF — app ke bahar floating orb band kar diya gaya hai.'
            );
          }}
        />
      )}

      {/* Navigation Drawer & Modals */}
      <TopSettingsMenu
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        onOpenSettings={(tab = 'menu') => setSettingsModalTab(tab)}
        onOpenChatHistory={() => setIsHistoryOpen(true)}
        onOpenInstalledApps={() => setIsAppsOpen(true)}
        onOpenPermissions={() => setIsPermissionsOpen(true)}
        onOpenApkModal={() => setIsApkModalOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onOpenAccount={() => setIsAccountOpen(true)}
        onOpenStandbyHUD={() => setIsStandbyOpen(true)}
        onOpenCallHUD={() => setCallHudTarget({ isOpen: true })}
        onOpenCallAssistant={() => setIsCallAssistantOpen(true)}
        onOpenMusicPlayer={() => setIsMusicOpen(true)}
        onOpenGallery={() => setIsGalleryOpen(true)}
        onOpenMissionControl={() => setIsMissionControlOpen(true)}
        onOpenAutomations={() => setIsAutomationsOpen(true)}
        onOpenVault={() => setIsVaultOpen(true)}
        onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
        onOpenPrivacy={() => setIsPrivacyOpen(true)}
        onOpenLiveCaptions={() => setIsLiveCaptionsOpen(true)}
        onOpenSelfEvolution={(tab = 'features') =>
          setSelfEvolutionModal({ isOpen: true, tab })
        }
        onOpenApkStudio={() => setIsApkStudioOpen(true)}
        onOpenTerminal={() => setIsTerminalOpen(true)}
        onOpenAstrologer={() => setAstrologerState({ isOpen: true, seed: null, question: null })}
        onAttachPhoto={() => photoInputRef.current?.click()}
        onOpenPhotoEditor={() => openPhotoEditorWith(attachedPhoto, undefined)}
        onUploadDocument={() => docInputRef.current?.click()}
        currentUser={currentUser}
        userName={effectiveUserName}
        wakeWordEnabled={Boolean(settings.wakeWordEnabled || wakeStatus.listening)}
        historyCount={allMessages.length}
        autoSpeakEnabled={
          (settings.interactionMode || (settings.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice')) !==
          'text_only'
        }
        onToggleAutoSpeak={() => {
          const currentSpeak =
            (settings.interactionMode ||
              (settings.autoSpeakEnabled === false ? 'text_only' : 'text_and_voice')) !== 'text_only';
          const nextSpeak = !currentSpeak;
          if (!nextSpeak) voiceManager.stop();
          applySettings({
            ...settings,
            interactionMode: nextSpeak ? 'text_and_voice' : 'text_only',
            autoSpeakEnabled: nextSpeak,
            autoSpeakExplicitlyDisabled: !nextSpeak,
          });
        }}
        backgroundLiveListeningEnabled={settings.backgroundLiveListeningEnabled !== false}
        onToggleBackgroundLiveListening={() => {
          const nextVal = settings.backgroundLiveListeningEnabled === false;
          applySettings({
            ...settings,
            backgroundLiveListeningEnabled: nextVal,
          });
          setStatusNotice(
            nextVal
              ? 'Background Live Listening ON — app minimize hone par bhi JARVIS sunta rahega.'
              : 'Background Live Listening OFF — app minimize hote hi background mic band ho jayega.'
          );
        }}
        floatingOrbEnabled={settings.floatingOrbEnabled !== false}
        onToggleFloatingOrb={() => {
          const nextVal = settings.floatingOrbEnabled === false;
          applySettings({
            ...settings,
            floatingOrbEnabled: nextVal,
          });
          setStatusNotice(
            nextVal
              ? 'Background Live Orb ON — app minimize hone par floating orb screen par dikhega.'
              : 'Background Live Orb OFF — app ke bahar floating orb band kar diya gaya hai.'
          );
        }}
        autoResearchEnabled={useWebGrounding}
        onToggleAutoResearch={() => {
          const nextRes = !useWebGrounding;
          setUseWebGrounding(nextRes);
          applySettings({
            ...settings,
            autoResearchEnabled: nextRes,
          });
        }}
      />

      {settingsModalTab && (
        <SettingsModal
          settings={settings}
          initialTab={settingsModalTab}
          onUpdateSettings={(next) => applySettings(next)}
          onClose={() => setSettingsModalTab(null)}
          actions={{
            autoResearchEnabled: useWebGrounding,
            onToggleAutoResearch: () => {
              const nextRes = !useWebGrounding;
              setUseWebGrounding(nextRes);
              applySettings({
                ...settings,
                autoResearchEnabled: nextRes,
              });
            },
            onClearChatHistory: () => {
              chatHistoryManager.clearHistory();
              setSearchQuery('');
              setStatusNotice('Conversation history cleared.');
            },
            onResetSettings: handleResetSettings,
            onOpenInstalledApps: () => setIsAppsOpen(true),
            onOpenPermissions: () => setIsPermissionsOpen(true),
            onOpenApkModal: () => setIsApkModalOpen(true),
            onOpenHelp: () => setIsHelpOpen(true),
            onOpenAccount: () => setIsAccountOpen(true),
            onOpenStandbyHUD: () => setIsStandbyOpen(true),
            onOpenCallHUD: () => setCallHudTarget({ isOpen: true }),
            onOpenCallAssistant: () => setIsCallAssistantOpen(true),
            onOpenMusicPlayer: () => setIsMusicOpen(true),
            onOpenGallery: () => setIsGalleryOpen(true),
            onOpenMissionControl: () => setIsMissionControlOpen(true),
            onOpenAutomations: () => setIsAutomationsOpen(true),
            onOpenVault: () => setIsVaultOpen(true),
            onOpenDiagnostics: () => setIsDiagnosticsOpen(true),
            onOpenPrivacy: () => setIsPrivacyOpen(true),
            onOpenLiveCaptions: () => setIsLiveCaptionsOpen(true),
            onOpenSelfEvolution: (tab = 'features') =>
              setSelfEvolutionModal({ isOpen: true, tab }),
            onOpenApkStudio: () => setIsApkStudioOpen(true),
            onOpenOfflineMode: () => setIsOfflineModeOpen(true),
            onOpenVoiceStudio: () => setIsVoiceStudioOpen(true),
          }}
        />
      )}

      <AccountModal
        isOpen={isAccountOpen}
        onClose={() => setIsAccountOpen(false)}
        currentUser={currentUser}
        onUserChanged={(user) => setCurrentUser(user)}
      />

      <ChatHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        userName={effectiveUserName}
        onSendPrompt={(text, photo, sid) => handleSendPrompt(text, photo, sid)}
        onOpenSession={(sid) => {
          chatHistoryManager.switchToSession(sid);
          setActiveSessionId(sid);
        }}
      />

      <InstalledAppsDrawer
        isOpen={isAppsOpen}
        onClose={() => setIsAppsOpen(false)}
        onSelectCommand={(cmd) => {
          setIsAppsOpen(false);
          handleSendPrompt(cmd);
        }}
        onOpenApkModal={() => {
          setIsAppsOpen(false);
          setIsApkModalOpen(true);
        }}
      />

      <PermissionsModal
        isOpen={isPermissionsOpen}
        onClose={() => setIsPermissionsOpen(false)}
        onPermissionChange={() => {
          setSettings((prev) => ({
            ...prev,
            permissions: permissionManager.getPermissionsMap(),
          }));
        }}
      />

      <PermissionPromptModal config={permissionPrompt} isDark={isDark} />

      <ConfirmationModal
        action={pendingConfirmationAction}
        onConfirm={() => {
          const act = pendingConfirmationAction;
          setPendingConfirmationAction(null);
          if (act) {
            handleExecuteAction(act, true);
          }
        }}
        onCancel={() => {
          setPendingConfirmationAction(null);
          setStatusNotice('Action cancelled by user.');
        }}
      />

      <CommandHUDModal
        action={inspectedAction}
        onClose={() => setInspectedAction(null)}
        onExecute={(action) => {
          setInspectedAction(null);
          handleExecuteAction(action, true);
        }}
      />

      <FakeCallConfirmModal
        isOpen={isFakeCallOpen}
        onClose={() => setIsFakeCallOpen(false)}
        initialName={fakeCallSeed.name}
        initialNumber={fakeCallSeed.number}
        initialMessage={fakeCallSeed.message}
        onConfirmStart={(target) => {
          setIsFakeCallOpen(false);
          setCallHudTarget({
            isOpen: true,
            name: target.name,
            number: target.number,
          });
          if (target.spokenMessage) {
            voiceManager.speak(target.spokenMessage);
          }
        }}
      />

      <CallHUDModal
        isOpen={callHudTarget.isOpen}
        onClose={() => setCallHudTarget({ isOpen: false })}
        targetContactName={callHudTarget.name}
        targetPhoneNumber={callHudTarget.number}
      />

      <IncomingCallAssistantModal
        isOpen={isCallAssistantOpen}
        onClose={() => setIsCallAssistantOpen(false)}
        userName={effectiveUserName}
      />

      <ContactsModal
        isOpen={isContactsOpen}
        onClose={() => setIsContactsOpen(false)}
        onDirectCall={(contact: Contact) => {
          setIsContactsOpen(false);
          setCallHudTarget({
            isOpen: true,
            name: contact.name,
            number: contact.phoneNumber,
          });
        }}
      />

      <LockScreenStandbyHUD
        isOpen={isStandbyOpen}
        onUnlock={() => setIsStandbyOpen(false)}
        onCallRequested={() => {
          setIsStandbyOpen(false);
          setCallHudTarget({ isOpen: true });
        }}
        onMusicRequested={() => {
          setIsStandbyOpen(false);
          setIsMusicOpen(true);
        }}
        onVoiceCommand={(cmd) => {
          setIsStandbyOpen(false);
          handleSendPrompt(cmd);
        }}
      />

      <OfflineMusicPlayerModal
        isOpen={isMusicOpen}
        onClose={() => setIsMusicOpen(false)}
      />

      <GalleryModal
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
        onSelectPhotoForPrice={(photo, promptText) => {
          setIsGalleryOpen(false);
          handleSendPrompt(
            promptText || 'Is product ki current price aur online links search karo.',
            photo
          );
        }}
        onAttachPhotoToChat={(photo) => {
          setAttachedPhoto(photo);
          setIsGalleryOpen(false);
        }}
        onExtractTextFromPhoto={(photo) => {
          void handleExtractOcrFromImage(photo.previewUrl, photo.name);
        }}
        onEditPhoto={(photo) => openPhotoEditorWith(photo, undefined)}
      />

      <PhotoEditorModal
        isOpen={isPhotoEditorOpen}
        onClose={() => setIsPhotoEditorOpen(false)}
        initialImage={photoEditorTarget}
        initialPrompt={photoEditorPrompt}
        onApplyToChat={(edited) => {
          setAttachedPhoto(edited);
          setStatusNotice('Edited photo chat mein attach ho gaya! Save ya send kar sakte hain.');
        }}
        onOpenGallery={() => setIsGalleryOpen(true)}
      />

      <DownloadApkModal
        isOpen={isApkModalOpen}
        onClose={() => setIsApkModalOpen(false)}
      />

      <ApkModificationStudioModal
        isOpen={isApkStudioOpen}
        onClose={() => setIsApkStudioOpen(false)}
      />

      <JarvisTerminalModal
        isOpen={isTerminalOpen}
        onClose={() => setIsTerminalOpen(false)}
        onPreviewFeature={(feat) => {
          setActiveDynamicFeature(feat);
        }}
      />

      <AstrologerModal
        isOpen={astrologerState.isOpen}
        onClose={() => setAstrologerState({ isOpen: false, seed: null, question: null })}
        defaultUserName={effectiveUserName}
        initialSeedBirth={astrologerState.seed || null}
        initialQuestion={astrologerState.question || null}
      />

      <HelpSupportModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        userName={effectiveUserName}
      />

      {isMissionControlOpen && (
        <MissionControlDashboard
          userName={effectiveUserName}
          onClose={() => setIsMissionControlOpen(false)}
          onExecuteVoiceCommand={(cmd) => {
            setIsMissionControlOpen(false);
            handleSendPrompt(cmd);
          }}
          onOpenAutomations={() => {
            setIsMissionControlOpen(false);
            setIsAutomationsOpen(true);
          }}
          onOpenVault={() => {
            setIsMissionControlOpen(false);
            setIsVaultOpen(true);
          }}
          onOpenDiagnostics={() => {
            setIsMissionControlOpen(false);
            setIsDiagnosticsOpen(true);
          }}
          onOpenPrivacy={() => {
            setIsMissionControlOpen(false);
            setIsPrivacyOpen(true);
          }}
          onOpenSelfEvolution={(tab = 'features') => {
            setIsMissionControlOpen(false);
            setSelfEvolutionModal({ isOpen: true, tab });
          }}
        />
      )}

      {isAutomationsOpen && (
        <AutomationBuilderModal
          onClose={() => setIsAutomationsOpen(false)}
          onSpeak={(text) => voiceManager.speak(text)}
        />
      )}

      {isVaultOpen && (
        <ProductivityVaultModal
          onClose={() => setIsVaultOpen(false)}
          onSpeak={(text) => voiceManager.speak(text)}
        />
      )}

      {isDiagnosticsOpen && (
        <DiagnosticModal onClose={() => setIsDiagnosticsOpen(false)} />
      )}

      {isPrivacyOpen && (
        <PrivacyDashboardModal onClose={() => setIsPrivacyOpen(false)} />
      )}

      {isLiveCaptionsOpen && (
        <LiveCaptionsModal
          onClose={() => setIsLiveCaptionsOpen(false)}
          onSendToChat={(text) => {
            setIsLiveCaptionsOpen(false);
            handleSendPrompt(text);
          }}
        />
      )}

      <SelfEvolutionModal
        isOpen={selfEvolutionModal.isOpen}
        initialTab={selfEvolutionModal.tab}
        onClose={() => setSelfEvolutionModal((prev) => ({ ...prev, isOpen: false }))}
        onLaunchFeature={(feat) => {
          setSelfEvolutionModal((prev) => ({ ...prev, isOpen: false }));
          setActiveDynamicFeature(feat);
        }}
        onRunWorkflow={(promptText) => handleSendPrompt(promptText)}
        userName={effectiveUserName}
      />

      <DynamicWidgetModal
        feature={activeDynamicFeature}
        onClose={() => setActiveDynamicFeature(null)}
        onRunWorkflow={(promptText) => handleSendPrompt(promptText)}
      />

      <OfflineModeModal
        isOpen={isOfflineModeOpen}
        onClose={() => setIsOfflineModeOpen(false)}
        onNotify={(msg) => setStatusNotice(msg)}
      />

      <CustomVoiceStudioModal
        isOpen={isVoiceStudioOpen}
        onClose={() => setIsVoiceStudioOpen(false)}
        settings={settings}
        onUpdateSettings={(next) => applySettings(next)}
      />
    </div>
  );
}
