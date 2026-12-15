import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  Camera,
  FileText,
  Globe,
  History,
  Images,
  Loader2,
  Menu,
  Mic,
  MicOff,
  Phone,
  Plus,
  Radio,
  Send,
  Share2,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';

import {
  AppPermissionKey,
  ChatMessage,
  JarvisSettings,
  MissingAppOffer,
  OrbState,
  StructuredAction,
} from './types/jarvis';
import { actionExecutor } from './modules/ActionExecutor';
import { aiManager } from './modules/AIManager';
import { appManager } from './modules/AppManager';
import { authManager, CustomEmailUser, getUserDisplayName } from './modules/AuthManager';
import { backgroundWakeManager } from './modules/BackgroundWakeManager';
import { Contact } from './modules/CallManager';
import { chatHistoryManager } from './modules/ChatHistoryManager';
import { documentReaderManager } from './modules/DocumentReaderManager';
import { permissionManager } from './modules/PermissionManager';
import { reminderManager, ReminderItem } from './modules/ReminderManager';
import { nativeFileTransferManager } from './modules/NativeFileTransferManager';
import { weatherManager } from './modules/WeatherManager';
import { soundEffects } from './modules/SoundEffects';
import { speechManager } from './modules/SpeechManager';
import { themeManager } from './modules/ThemeManager';
import { DEFAULT_VOICES, voiceManager } from './modules/VoiceManager';
import { ProcessedImage, processImageFile } from './utils/imageUtils';
import { LiquidAmbientBackground } from './utils/liquidGlass';

import { AccountModal } from './components/AccountModal';
import { AIFaceHero } from './components/AIFaceHero';
import { AutomationBuilderModal } from './components/AutomationBuilderModal';
import { CallHUDModal } from './components/CallHUDModal';
import { ChatHistoryModal } from './components/ChatHistoryModal';
import { ChatView } from './components/ChatView';
import { CommandHUDModal } from './components/CommandHUDModal';
import { ConfirmationModal } from './components/ConfirmationModal';
import { ContactsModal } from './components/ContactsModal';
import { DiagnosticModal } from './components/DiagnosticModal';
import { DownloadApkModal } from './components/DownloadApkModal';
import { FakeCallConfirmModal } from './components/FakeCallConfirmModal';
import { GalleryModal } from './components/GalleryModal';
import { HelpSupportModal } from './components/HelpSupportModal';
import { HUDHeader } from './components/HUDHeader';
import { InstalledAppsDrawer } from './components/InstalledAppsDrawer';
import { LiveCaptionsModal } from './components/LiveCaptionsModal';
import { LockScreenStandbyHUD } from './components/LockScreenStandbyHUD';
import { LoginScreen } from './components/LoginScreen';
import { MissionControlDashboard } from './components/MissionControlDashboard';
import { OfflineMusicPlayerModal } from './components/OfflineMusicPlayerModal';
import {
  PermissionPromptModal,
  PermissionRequestConfig,
} from './components/PermissionPromptModal';
import { PermissionsModal } from './components/PermissionsModal';
import { PrivacyDashboardModal } from './components/PrivacyDashboardModal';
import { ProductivityVaultModal } from './components/ProductivityVaultModal';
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
    hapticFeedback: true,
    soundEffects: true,
    accessibilityServiceEnabled: defaultPerms.accessibility_service ?? true,
    preferredLanguage: 'auto',
    customVoices: [],
    permissions: defaultPerms,
    replyInUserVoiceEnabled: false,
    voiceMatchEnabled: false,
    themeMode: themeManager.getMode(),
    autoSpeakEnabled: true,
    autoSpeakExplicitlyDisabled: false,
  };

  if (typeof window === 'undefined') return base;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<JarvisSettings>;
    return {
      ...base,
      ...parsed,
      permissions: {
        ...defaultPerms,
        ...(parsed.permissions || {}),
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

const QUICK_CHIPS = ['Image edit', 'Generate prompt', 'Deep research', 'Rewrite'];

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
  const [useWebGrounding, setUseWebGrounding] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Voice & Orb State
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [voiceStatusText, setVoiceStatusText] = useState<string>('Ready for your command');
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
  const [isContactsOpen, setIsContactsOpen] = useState<boolean>(false);
  const [isStandbyOpen, setIsStandbyOpen] = useState<boolean>(false);
  const [isMusicOpen, setIsMusicOpen] = useState<boolean>(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState<boolean>(false);
  const [isApkModalOpen, setIsApkModalOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isMissionControlOpen, setIsMissionControlOpen] = useState<boolean>(false);
  const [isAutomationsOpen, setIsAutomationsOpen] = useState<boolean>(false);
  const [isVaultOpen, setIsVaultOpen] = useState<boolean>(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState<boolean>(false);
  const [isLiveCaptionsOpen, setIsLiveCaptionsOpen] = useState<boolean>(false);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const isSendingRef = useRef<boolean>(false);
  const settingsRef = useRef<JarvisSettings>(settings);
  settingsRef.current = settings;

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
    voiceManager.setSelectedSystemVoiceURI(next.selectedSystemVoiceURI ?? null);
    voiceManager.updateVoiceParameters({
      pitch: next.voicePitch,
      rate: next.voiceSpeed,
      volume: next.voiceVolume,
    });

    if (next.themeMode && next.themeMode !== themeManager.getMode()) {
      themeManager.setThemeMode(next.themeMode);
    }

    backgroundWakeManager.configure({
      wakeWord: next.wakeWord,
      userName: next.userName,
      voiceMatchEnabled: next.voiceMatchEnabled,
      voiceMatchProfile: next.voiceMatchProfile,
    });
  }, []);

  // Sync initial settings on mount
  useEffect(() => {
    applySettings(settingsRef.current);
  }, [applySettings]);

  // Receive files explicitly shared to JARVIS from Android's system share sheet.
  useEffect(() => {
    const handleIncomingFiles = () => {
      const files = nativeFileTransferManager.getIncomingFiles();
      if (!files.length) return;
      const summary = files.map((file) => `${file.name} (${file.size >= 0 ? `${(file.size / 1024).toFixed(1)} KB` : 'size unknown'})`).join(', ');
      setStatusNotice(`File received: ${summary}`);
      chatHistoryManager.addMessage({
        sender: 'jarvis',
        text: `Boss, Android se ${files.length} file receive hui: ${summary}.`,
        displayText: `### 📁 File received\n\n${files.map((file) => `- **${file.name}** · ${file.mimeType} · ${file.size >= 0 ? `${(file.size / 1024).toFixed(1)} KB` : 'size unknown'}`).join('\n')}\n\nJARVIS ab supported file ko read karke chat mein use karne ki koshish karega. 8 MB se badi file ka content is native bridge se read nahi hota.`,
        status: 'executed',
      });
      // A user explicitly shared these files with JARVIS, so read supported files now.
      // Process sequentially so multi-share does not race and overwrite the prepared prompt.
      void (async () => {
        const documentParts: string[] = [];
        let imageAttached = false;
        for (const shared of files) {
          if (shared.size > 8 * 1024 * 1024) {
            setStatusNotice(`${shared.name}: 8 MB se badi file hai; content read nahi kiya ja sakta.`);
            continue;
          }
          const file = nativeFileTransferManager.readIncomingFile(shared.index, shared.name, shared.mimeType);
          if (!file) {
            setStatusNotice(`${shared.name}: file content read nahi ho saka.`);
            continue;
          }
          if (shared.mimeType.startsWith('image/')) {
            if (imageAttached) continue;
            try {
              const processed = await processImageFile(file);
              setAttachedPhoto(processed);
              imageAttached = true;
              setStatusNotice(`${shared.name} image attach ho gayi. Ab batao iske saath kya karna hai.`);
            } catch {
              setStatusNotice(`${shared.name}: image process nahi ho saki.`);
            }
            continue;
          }
          try {
            const result = await documentReaderManager.readFile(file);
            documentParts.push(`### ${result.fileName}\n${result.text.slice(0, 6000)}`);
          } catch {
            setStatusNotice(`${shared.name} receive hui, lekin iska format abhi read nahi ho saka.`);
          }
        }
        if (documentParts.length) {
          setInputText(`In received documents ka summary, important points aur zaroori details Hindi mein samjhao:\n\n${documentParts.join('\n\n')}`);
          setStatusNotice(`${documentParts.length} document(s) read ho gaye. Summary ke liye Send dabao.`);
        }
      })();
    };
    const handleShareStarted = () => setStatusNotice('File selected. Android share menu opened.');
    const handleShareFailed = () => setStatusNotice('Could not open Android file sharing. Please try again.');
    const handleShareCancelled = () => setStatusNotice('File selection cancelled.');
    window.addEventListener('jarvis-incoming-files', handleIncomingFiles);
    window.addEventListener('jarvis-file-share-started', handleShareStarted);
    window.addEventListener('jarvis-file-share-failed', handleShareFailed);
    window.addEventListener('jarvis-file-share-cancelled', handleShareCancelled);
    // Android may deliver the intent before React mounts.
    handleIncomingFiles();
    return () => {
      window.removeEventListener('jarvis-incoming-files', handleIncomingFiles);
      window.removeEventListener('jarvis-file-share-started', handleShareStarted);
      window.removeEventListener('jarvis-file-share-failed', handleShareFailed);
      window.removeEventListener('jarvis-file-share-cancelled', handleShareCancelled);
    };
  }, []);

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
      if (settingsRef.current.autoSpeakEnabled !== false) {
        voiceManager.speak(`Boss, reminder hai: ${item.title}`);
      }
    });

    return () => {
      unsubAuth();
      unsubTheme();
      unsubChat();
      unsubVoice();
      unsubPerms();
      unsubWake();
      unsubReminders();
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

  // Auto-dismiss transient status banner
  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 5000);
    return () => clearTimeout(t);
  }, [statusNotice]);

  // Execute a structured action through ActionExecutor & handle UI side-effects
  const handleExecuteAction = useCallback(
    async (action: StructuredAction, fromConfirmation: boolean = false) => {
      if (!action || action.action === 'none') return;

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

      if (action.app === 'JARVIS') {
        const scr = (action.screen || '').toLowerCase();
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
        setOrbState(voiceManager.isSpeaking() ? 'speaking' : 'idle');
      }
    },
    []
  );

  // Main command processing entry point
  const handleSendPrompt = useCallback(
    async (
      rawText: string,
      photoOverride?: ProcessedImage | null,
      targetSessionId?: string
    ) => {
      const trimmed = (rawText || '').trim();
      const photoToUse = photoOverride !== undefined ? photoOverride : attachedPhoto;
      if (!trimmed && !photoToUse) return;
      if (isSendingRef.current) return;

      isSendingRef.current = true;
      voiceManager.unlockAudio();
      soundEffects.play('click');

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
      setOrbState('thinking');
      setVoiceStatusText('JARVIS soch raha hai...');

      try {
        const historySnapshot = chatHistoryManager.getActiveSessionMessages();
        let promptForAI = finalPrompt;
        if (/(?:\b(?:weather|mausam|temperature|barish|baarish|rain|forecast)\b|मौसम|तापमान|बारिश)/i.test(finalPrompt)) {
          try {
            setStatusNotice('Live weather ke liye device location permission maangi ja rahi hai...');
            const liveWeather = await weatherManager.getCurrentWeatherContext();
            promptForAI = `${finalPrompt}\n\n${liveWeather}`;
          } catch (weatherError: any) {
            const reason = weatherError?.message || 'Live weather data nahi mil saka.';
            promptForAI = `${finalPrompt}\n\nLIVE WEATHER LOOKUP FAILED: ${reason}. Do not invent current temperature, rain, or forecast. Tell the user location permission or weather service is unavailable and ask them to retry.`;
          }
        }
        const aiRes = await aiManager.processCommand(
          promptForAI,
          historySnapshot,
          effectiveUserName,
          photoToUse
            ? { base64: photoToUse.base64, mimeType: photoToUse.mimeType }
            : null,
          { groundingMode: useWebGrounding }
        );

        if (aiRes.sessionTitle) {
          chatHistoryManager.setSessionTitle(
            chatHistoryManager.getCurrentSessionId(),
            aiRes.sessionTitle
          );
        }

        chatHistoryManager.addMessage({
          sessionId: chatHistoryManager.getCurrentSessionId(),
          sender: 'jarvis',
          text: aiRes.spokenResponse,
          displayText: aiRes.displayText,
          structuredAction: aiRes.structuredAction,
          sourceLinks: aiRes.sourceLinks || aiRes.structuredAction?.sourceLinks,
          suggestedFollowups: aiRes.suggestedFollowups,
          missingAppOffer: aiRes.structuredAction?.missingAppOffer,
          status:
            aiRes.structuredAction && aiRes.structuredAction.action !== 'none'
              ? aiRes.structuredAction.confirmationRequired
                ? 'pending'
                : 'executed'
              : 'executed',
        });
        setActiveAction(aiRes.structuredAction || null);
        setVoiceStatusText(aiRes.spokenResponse);

        if (settingsRef.current.autoSpeakEnabled !== false && aiRes.spokenResponse) {
          voiceManager.speak(aiRes.spokenResponse);
        }

        if (aiRes.structuredAction && aiRes.structuredAction.action !== 'none') {
          await handleExecuteAction(aiRes.structuredAction);
        }
      } catch (err: any) {
        const errMsg =
          err?.message ||
          'Boss, abhi response generate karne mein problem aayi hai. Kripya dubara try karein.';
        chatHistoryManager.addMessage({
          sessionId: chatHistoryManager.getCurrentSessionId(),
          sender: 'jarvis',
          text: errMsg,
          displayText: `### ⚠️ Command Notice\n\n${errMsg}`,
          status: 'cancelled',
        });
        setVoiceStatusText(errMsg);
      } finally {
        isSendingRef.current = false;
        setOrbState((prev) =>
          voiceManager.isSpeaking() ? 'speaking' : prev === 'thinking' ? 'idle' : prev
        );
      }
    },
    [attachedPhoto, effectiveUserName, handleExecuteAction, useWebGrounding]
  );

  // Voice recording toggle (both Home composer and SpeakingChatView)
  const handleToggleListening = useCallback(async () => {
    if (isRecording || speechManager.isListening()) {
      speechManager.stopRecording(true);
      setIsRecording(false);
      setAudioLevel(0);
      setOrbState('idle');
      return;
    }

    voiceManager.unlockAudio();
    voiceManager.stop();

    const permResult = await permissionManager.ensureMicrophonePermission();
    if (!permResult.granted) {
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

    speechManager.startRecording({
      autoCompleteOnSilence: true,
      silenceDurationMs: 2200,
      onTranscriptChange: (text) => {
        setTranscriptText(text);
        if (!isSpeakingMode) {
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
      onComplete: (finalTranscript) => {
        setIsRecording(false);
        setAudioLevel(0);
        const cleaned = (finalTranscript || '').trim();
        if (cleaned) {
          handleSendPrompt(cleaned);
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
  }, [handleSendPrompt, isRecording, isSpeakingMode]);

  // Register background wake-word callback
  useEffect(() => {
    backgroundWakeManager.setOnWakeCallback((inlineCommand?: string) => {
      soundEffects.play('activate');
      if (inlineCommand && inlineCommand.trim()) {
        handleSendPrompt(inlineCommand.trim());
      } else {
        setIsSpeakingMode(true);
        handleToggleListening();
      }
    });
  }, [handleSendPrompt, handleToggleListening]);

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

  return (
    <div
      className={`min-h-screen h-[100dvh] w-full flex flex-col relative overflow-hidden transition-colors duration-300 ${
        isDark ? 'bg-[#030712] text-slate-100' : 'bg-[#f8fafc] text-slate-900'
      }`}
    >
      <LiquidAmbientBackground isDark={isDark} variant="default" />

      {/* Top Navigation Bar */}
      <div className="relative z-20 flex flex-col">
        <HUDHeader
          onOpenApps={() => setIsAppsOpen(true)}
          onClearHistory={() => {
            soundEffects.play('click');
            chatHistoryManager.clearHistory();
            setSearchQuery('');
            setStatusNotice('Conversation history cleared.');
          }}
          voiceName={currentVoiceProfile?.name || 'Jarvis'}
          accessibilityActive={Boolean(settings.accessibilityServiceEnabled)}
        />

        {/* Quick Control Strip */}
        <div
          className={`px-3 sm:px-4 py-2 flex items-center justify-between gap-2 border-b backdrop-blur-md ${
            isDark
              ? 'bg-slate-950/60 border-white/10 text-slate-200'
              : 'bg-white/75 border-slate-200/80 text-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                soundEffects.play('click');
                setIsMenuOpen(true);
              }}
              className={`p-2 rounded-xl border transition-all cursor-pointer ${
                isDark
                  ? 'bg-slate-900/80 border-white/10 hover:border-cyan-400/50 text-cyan-300'
                  : 'bg-white border-slate-200 hover:border-sky-400 text-sky-700'
              }`}
              title="Open JARVIS Menu"
              aria-label="Open JARVIS Menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                soundEffects.play('click');
                chatHistoryManager.startNewSession();
                setSearchQuery('');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                isDark
                  ? 'bg-slate-900/80 border-white/10 hover:border-cyan-400/50 text-slate-200'
                  : 'bg-white border-slate-200 hover:border-sky-400 text-slate-700'
              }`}
              title="New Chat"
            >
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden xs:inline">New Chat</span>
            </button>

            <button
              onClick={() => {
                soundEffects.play('click');
                setIsHistoryOpen(true);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                isDark
                  ? 'bg-slate-900/80 border-white/10 hover:border-cyan-400/50 text-slate-300'
                  : 'bg-white border-slate-200 hover:border-sky-400 text-slate-700'
              }`}
              title="Chat History"
            >
              <History className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">History</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Auto-Speak toggle */}
            <button
              onClick={() => {
                const nextSpeak = settings.autoSpeakEnabled === false;
                if (!nextSpeak) voiceManager.stop();
                applySettings({
                  ...settings,
                  autoSpeakEnabled: nextSpeak,
                  autoSpeakExplicitlyDisabled: !nextSpeak,
                });
                soundEffects.play('click');
              }}
              className={`p-2 rounded-xl border transition-all cursor-pointer ${
                settings.autoSpeakEnabled !== false
                  ? isDark
                    ? 'bg-cyan-950/60 border-cyan-500/40 text-cyan-300'
                    : 'bg-sky-50 border-sky-300 text-sky-700'
                  : isDark
                    ? 'bg-slate-900/70 border-white/10 text-slate-500'
                    : 'bg-slate-100 border-slate-200 text-slate-400'
              }`}
              title={settings.autoSpeakEnabled !== false ? 'Voice Reply ON' : 'Voice Reply Muted'}
            >
              {isSpeakingVoice ? (
                <Volume2 className="w-4 h-4 animate-pulse" />
              ) : settings.autoSpeakEnabled !== false ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>

            {isSpeakingVoice && (
              <button
                onClick={() => {
                  voiceManager.stop();
                  soundEffects.play('click');
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-medium cursor-pointer"
                title="Stop Speaking"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            )}

            <button
              onClick={() => {
                soundEffects.play('click');
                setIsMissionControlOpen(true);
              }}
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                isDark
                  ? 'bg-cyan-500/10 border-cyan-400/30 text-cyan-300 hover:bg-cyan-500/20'
                  : 'bg-sky-50 border-sky-300 text-sky-700 hover:bg-sky-100'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Mission Control</span>
            </button>

            <button
              onClick={() => {
                soundEffects.play('activate');
                voiceManager.unlockAudio();
                setIsSpeakingMode(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-semibold shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Live Voice</span>
            </button>
          </div>
        </div>

        {/* Optional Status Notice Banner */}
        {(statusNotice || wakeStatus.listening) && (
          <div className="px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] bg-cyan-950/60 border-b border-cyan-500/20 text-cyan-200">
            <span className="truncate">
              {statusNotice || `Wake word "${settings.wakeWord}" active — bol kar call karein`}
            </span>
            {statusNotice && (
              <button
                onClick={() => setStatusNotice(null)}
                className="text-cyan-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Workspace: Hero Landing OR Conversation Stream */}
      <main className="flex-1 flex flex-col min-h-0 relative z-10">
        {sessionMessages.length === 0 && !searchQuery.trim() ? (
          <div className="jarvis-home-screen flex-1 overflow-y-auto px-4 pt-3 pb-5 flex flex-col items-center text-center">
            <div className="max-w-xl w-full flex flex-col items-center gap-3">
              <AIFaceHero
                state={orbState}
                audioLevel={audioLevel}
                onClick={() => {
                  soundEffects.play('activate');
                  voiceManager.unlockAudio();
                  setIsSpeakingMode(true);
                }}
              />

              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                  <Sparkles className="w-3 h-3" />
                  <span>JARVIS • YOUR AI ASSISTANT</span>
                </div>
                <h2
                  className={`text-2xl sm:text-3xl font-bold tracking-tight ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  Hello, I’m JARVIS
                </h2>
                <p
                  className={`text-sm max-w-md mx-auto ${
                    isDark ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  How can I help you today?
                  Hindi, Hinglish ya English — bas poochho.
                </p>
              </div>

              {/* Reference-style AI tool shortcuts */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    onClick={() => {
                      if (chip === 'Image edit') {
                        setIsGalleryOpen(true);
                      } else if (chip === 'Deep research') {
                        setUseWebGrounding(true);
                        setInputText('Deep research: ');
                      } else if (chip === 'Rewrite') {
                        setInputText('Rewrite this in a clear, polished way: ');
                      } else {
                        setInputText('Help me create a detailed prompt for: ');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                      isDark
                        ? 'liquid-glass-interactive border-white/10 text-slate-200 hover:border-cyan-400/50 hover:text-cyan-300'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-sky-400 hover:text-sky-700 shadow-sm'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <div className="w-full mt-3 text-left">
                <div className="flex items-center justify-between mb-3 px-1">
                  <h3 className="text-sm font-semibold text-slate-100">Discover AI tools</h3>
                  <span className="text-[10px] tracking-wide text-cyan-200/60">EXPLORE</span>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <button type="button" onClick={() => setIsGalleryOpen(true)} className="jarvis-tool-tile">
                    <span className="jarvis-tool-art art-image"><Images className="w-7 h-7" /></span>
                    <span className="jarvis-tool-title">Image Studio</span><span className="jarvis-tool-subtitle">Create & edit</span>
                  </button>
                  <button type="button" onClick={() => handleSendPrompt('Help me solve this homework step by step.')} className="jarvis-tool-tile">
                    <span className="jarvis-tool-art art-study"><Sparkles className="w-7 h-7" /></span>
                    <span className="jarvis-tool-title">Study Helper</span><span className="jarvis-tool-subtitle">Learn anything</span>
                  </button>
                  <button type="button" onClick={() => { setUseWebGrounding(true); handleSendPrompt('Deep research: find and compare reliable sources about '); }} className="jarvis-tool-tile">
                    <span className="jarvis-tool-art art-research"><Globe className="w-7 h-7" /></span>
                    <span className="jarvis-tool-title">Deep Research</span><span className="jarvis-tool-subtitle">Explore the web</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <ChatView
            messages={sessionMessages}
            onSelectFollowup={(text) => handleSendPrompt(text)}
            onExecuteAction={(action) => handleExecuteAction(action)}
            onInspectAction={(action) => setInspectedAction(action)}
            onInstallApp={handleInstallAppOffer}
            onCancelInstallApp={handleCancelAppOffer}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
          />
        )}
      </main>

      {/* Bottom Composer Bar */}
      <footer
        className={`jarvis-composer-footer relative z-20 px-3 sm:px-4 pt-3 pb-2 border-t backdrop-blur-xl ${
          isDark
            ? 'bg-slate-950/85 border-white/10'
            : 'bg-white/90 border-slate-200'
        }`}
      >
        <div className="max-w-4xl mx-auto flex flex-col gap-2">
          {/* Attached Photo / Transcript Preview */}
          {(attachedPhoto || (isRecording && transcriptText)) && (
            <div className="flex items-center gap-2 flex-wrap">
              {attachedPhoto && (
                <div className="relative inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-cyan-950/60 border border-cyan-500/40 text-xs text-cyan-200">
                  <img
                    src={attachedPhoto.previewUrl}
                    alt={attachedPhoto.name}
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                  <span className="max-w-[160px] truncate">{attachedPhoto.name}</span>
                  <button
                    onClick={() => setAttachedPhoto(null)}
                    className="p-0.5 rounded-full hover:bg-white/10 cursor-pointer"
                    title="Remove Photo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {isRecording && transcriptText && (
                <div className="px-3 py-1 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-200 truncate max-w-full">
                  🎙️ {transcriptText}
                </div>
              )}
            </div>
          )}

          {/* Input Row */}
          <div
            className={`jarvis-composer flex items-center gap-1.5 sm:gap-2 p-2 rounded-[22px] border ${
              isDark ? 'liquid-glass-input border-white/15' : 'bg-slate-50 border-slate-300'
            }`}
          >
            {/* Photo Upload */}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-cyan-300 hover:bg-white/5'
                  : 'text-slate-500 hover:text-sky-600 hover:bg-slate-200/70'
              }`}
              title="Attach Photo"
            >
              <Camera className="w-4 h-4" />
            </button>

            {/* Document / PDF OCR Reader */}
            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,.json,.docx"
              onChange={handleDocumentSelect}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              disabled={isReadingDoc}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-cyan-300 hover:bg-white/5'
                  : 'text-slate-500 hover:text-sky-600 hover:bg-slate-200/70'
              }`}
              title="Read PDF / Document (OCR)"
            >
              {isReadingDoc ? (
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
            </button>

            {/* Share a file with another app using Android's system picker */}
            <button
              type="button"
              onClick={() => {
                const opened = nativeFileTransferManager.pickFileAndShare();
                if (!opened) setStatusNotice('Android file sharing is available in the installed JARVIS app.');
              }}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-cyan-300 hover:bg-white/5'
                  : 'text-slate-500 hover:text-sky-600 hover:bg-slate-200/70'
              }`}
              title="Choose one or more files and share them"
              aria-label="Share files"
            >
              <Share2 className="w-4 h-4" />
            </button>

            {/* Gallery Quick Button */}
            <button
              type="button"
              onClick={() => setIsGalleryOpen(true)}
              className={`hidden sm:flex p-2 rounded-xl transition-colors cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-cyan-300 hover:bg-white/5'
                  : 'text-slate-500 hover:text-sky-600 hover:bg-slate-200/70'
              }`}
              title="Visual Gallery"
            >
              <Images className="w-4 h-4" />
            </button>

            {/* Web Grounding Toggle */}
            <button
              type="button"
              onClick={() => {
                setUseWebGrounding((v) => !v);
                soundEffects.play('click');
              }}
              className={`hidden sm:flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-medium border transition-all cursor-pointer ${
                useWebGrounding
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                  : isDark
                    ? 'border-transparent text-slate-400 hover:text-slate-200'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
              title="Toggle Live Google Search Grounding"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Web</span>
            </button>

            {/* Contacts Quick Button */}
            <button
              type="button"
              onClick={() => setIsContactsOpen(true)}
              className={`hidden sm:flex p-2 rounded-xl transition-colors cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-cyan-300 hover:bg-white/5'
                  : 'text-slate-500 hover:text-sky-600 hover:bg-slate-200/70'
              }`}
              title="Contacts & Quick Call"
            >
              <Phone className="w-4 h-4" />
            </button>

            {/* Main Text Input */}
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendPrompt(inputText);
                }
              }}
              placeholder="Ask me anything..."
              className={`flex-1 min-w-0 bg-transparent px-2 py-2 text-sm focus:outline-none ${
                isDark
                  ? 'text-white placeholder-slate-500'
                  : 'text-slate-900 placeholder-slate-400'
              }`}
            />

            {/* Mic Toggle */}
            <button
              type="button"
              onClick={handleToggleListening}
              className={`p-2.5 rounded-xl transition-all cursor-pointer ${
                isRecording
                  ? 'bg-rose-600 text-white animate-liquid-record shadow-lg shadow-rose-500/30'
                  : isDark
                    ? 'bg-slate-800/90 text-cyan-300 hover:bg-slate-700'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
              title={isRecording ? 'Stop Recording' : 'Speak Voice Command'}
            >
              {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            {/* Send Button */}
            <button
              type="button"
              onClick={() => handleSendPrompt(inputText)}
              disabled={orbState === 'thinking' || (!inputText.trim() && !attachedPhoto)}
              className="p-2.5 rounded-xl liquid-send-btn bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-40 text-white transition-all cursor-pointer"
              title="Send Command"
            >
              {orbState === 'thinking' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
          <nav className="jarvis-bottom-nav" aria-label="Main navigation">
            <button type="button" className="active" onClick={() => { chatHistoryManager.startNewSession(); setSearchQuery(''); }}><Sparkles className="w-4 h-4" /><span>Home</span></button>
            <button type="button" onClick={() => setIsHistoryOpen(true)}><History className="w-4 h-4" /><span>Chat</span></button>
            <button type="button" onClick={() => setIsGalleryOpen(true)}><Images className="w-4 h-4" /><span>Explore</span></button>
          </nav>
        </div>
      </footer>

      {/* Live Speaking Voice Overlay */}
      {isSpeakingMode && (
        <SpeakingChatView
          orbState={orbState}
          audioLevel={audioLevel}
          statusText={voiceStatusText}
          transcriptText={transcriptText}
          activeAction={activeAction}
          activeScanningUrl={activeScanningUrl}
          onToggleListening={handleToggleListening}
          onClose={() => {
            if (isRecording) {
              speechManager.stopRecording(false);
              setIsRecording(false);
            }
            setIsSpeakingMode(false);
          }}
          onSendTextPrompt={(text, photo) => handleSendPrompt(text, photo)}
          onExecuteAction={(action) => handleExecuteAction(action)}
          onInspectAction={(action) => setInspectedAction(action)}
          onRequestPermissions={() => setIsPermissionsOpen(true)}
          onOpenGallery={() => setIsGalleryOpen(true)}
          attachedPhoto={attachedPhoto}
          onAttachPhoto={setAttachedPhoto}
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
        onOpenMusicPlayer={() => setIsMusicOpen(true)}
        onOpenGallery={() => setIsGalleryOpen(true)}
        onOpenMissionControl={() => setIsMissionControlOpen(true)}
        onOpenAutomations={() => setIsAutomationsOpen(true)}
        onOpenVault={() => setIsVaultOpen(true)}
        onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
        onOpenPrivacy={() => setIsPrivacyOpen(true)}
        onOpenLiveCaptions={() => setIsLiveCaptionsOpen(true)}
        currentUser={currentUser}
        userName={effectiveUserName}
        wakeWordEnabled={settings.wakeWordEnabled}
        historyCount={allMessages.length}
        autoSpeakEnabled={settings.autoSpeakEnabled !== false}
        onToggleAutoSpeak={() => {
          const nextSpeak = settings.autoSpeakEnabled === false;
          if (!nextSpeak) voiceManager.stop();
          applySettings({
            ...settings,
            autoSpeakEnabled: nextSpeak,
            autoSpeakExplicitlyDisabled: !nextSpeak,
          });
        }}
      />

      {settingsModalTab && (
        <SettingsModal
          settings={settings}
          initialTab={settingsModalTab}
          onUpdateSettings={(next) => applySettings(next)}
          onClose={() => setSettingsModalTab(null)}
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
      />

      <DownloadApkModal
        isOpen={isApkModalOpen}
        onClose={() => setIsApkModalOpen(false)}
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
    </div>
  );
}
