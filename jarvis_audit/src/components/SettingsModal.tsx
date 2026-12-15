import React, { useState, useEffect } from 'react';
import { JarvisSettings, VoiceProfile, ClonedVoiceData, VoiceMatchProfile, AppPermissionKey } from '../types/jarvis';
import { voiceManager, DetailedSystemVoice } from '../modules/VoiceManager';
import { voiceCloneManager } from '../modules/VoiceCloneManager';
import { voiceMatchManager, VerificationResult } from '../modules/VoiceMatchManager';
import { permissionManager } from '../modules/PermissionManager';
import { backgroundWakeManager } from '../modules/BackgroundWakeManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager, ThemeMode } from '../modules/ThemeManager';
import {
  X,
  Volume2,
  Sliders,
  Plus,
  Play,
  Trash2,
  User,
  ShieldCheck,
  Languages,
  Check,
  Radio,
  Mic,
  Square,
  RotateCcw,
  Sparkles,
  VolumeX,
  AudioLines,
  Flame,
  CheckCircle2,
  Zap,
  Shield,
  Fingerprint,
  Activity,
  AlertTriangle,
  PlayCircle,
  Lock,
  ExternalLink,
  MessageSquare,
  UserPlus,
  Layers,
  Sun,
  Moon,
  Monitor,
  Phone,
  Mail,
  Brain,
  Bell,
  Clock,
} from 'lucide-react';
import { authManager } from '../modules/AuthManager';
import { personalMemoryManager, PersonalMemoryItem } from '../modules/PersonalMemoryManager';
import { reminderManager, ReminderItem } from '../modules/ReminderManager';

export type SettingsTabType = 'menu' | 'permissions' | 'wakeup' | 'voice' | 'accessibility' | 'user' | 'memory';

interface SettingsModalProps {
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: JarvisSettings) => void;
  onClose: () => void;
  initialTab?: SettingsTabType;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onClose,
  initialTab = 'menu',
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabType>(initialTab);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [themeMode, setThemeMode] = useState<ThemeMode>(themeManager.getMode());
  const [permissionsList, setPermissionsList] = useState(permissionManager.getAll());
  const [showAddVoice, setShowAddVoice] = useState(false);
  const [newVoiceName, setNewVoiceName] = useState('');
  const [newVoicePitch, setNewVoicePitch] = useState(1.0);
  const [newVoiceRate, setNewVoiceRate] = useState(1.0);
  const [newVoiceType, setNewVoiceType] = useState<'custom' | 'mohit' | 'jarvis'>('custom');
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewingSystemURI, setPreviewingSystemURI] = useState<string | null>(null);
  const [systemVoicesList, setSystemVoicesList] = useState<SpeechSynthesisVoice[]>([]);
  const [detailedVoicesList, setDetailedVoicesList] = useState<DetailedSystemVoice[]>([]);
  const [voiceLangFilter, setVoiceLangFilter] = useState<'all' | 'india' | 'english'>('all');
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

  useEffect(() => {
    return themeManager.subscribe((resolved, mode) => {
      setIsDark(resolved === 'dark');
      setThemeMode(mode);
    });
  }, []);

  useEffect(() => {
    const refreshVoices = () => {
      setSystemVoicesList(voiceManager.getAvailableSystemVoices());
      setDetailedVoicesList(voiceManager.getDetailedSystemVoices());
    };
    refreshVoices();
    voiceManager.ensureVoicesLoaded(400).then(refreshVoices);
    const unsubscribe = voiceManager.onVoicesReady(refreshVoices);
    return unsubscribe;
  }, []);

  useEffect(() => {
    return backgroundWakeManager.subscribeStatus((st) => {
      setWakeStatus(st);
    });
  }, []);

  // Personal Memory & Reminder State
  const [memories, setMemories] = useState<PersonalMemoryItem[]>(personalMemoryManager.getMemories());
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(personalMemoryManager.isMemoryEnabled());
  const [newMemoryText, setNewMemoryText] = useState('');
  const [reminders, setReminders] = useState<ReminderItem[]>(reminderManager.getAllReminders());
  const [newReminderTitle, setNewReminderTitle] = useState('');
  const [newReminderMinutes, setNewReminderMinutes] = useState<number>(10);

  useEffect(() => {
    const unsubMem = personalMemoryManager.subscribe(() => {
      setMemories(personalMemoryManager.getMemories());
      setMemoryEnabled(personalMemoryManager.isMemoryEnabled());
    });
    const unsubRem = reminderManager.subscribe((items) => {
      setReminders([...items]);
    });
    return () => {
      unsubMem();
      unsubRem();
    };
  }, []);

  // Automatically purge any legacy synthetic/oscillator sample so user only ever hears their real recorded voice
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

  // Voice Cloning State
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingAudioLevel, setRecordingAudioLevel] = useState(0);
  const [isPlayingOriginal, setIsPlayingOriginal] = useState(false);
  const [isTestingClonedVoice, setIsTestingClonedVoice] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Voice Match Training & Live Testing State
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

  // Recording Timer
  useEffect(() => {
    let interval: any;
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

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      voiceCloneManager.stopAudio();
    };
  }, []);

  const allVoices = voiceManager.getAllProfiles();

  const handleSelectVoice = (voiceId: string) => {
    soundEffects.play('click');
    voiceManager.unlockAudio();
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
    voiceManager.updateVoiceParameters({
      pitch: nextPitch,
      rate: nextRate,
      volume: settings.voiceVolume,
    });

    onUpdateSettings({
      ...settings,
      selectedVoiceId: voiceId,
      replyInUserVoiceEnabled: voiceId === 'cloned-user-voice',
      voicePitch: nextPitch,
      voiceSpeed: nextRate,
    });

    if (targetVoice) {
      voiceManager.previewVoice(targetVoice);
    }
  };

  const handlePreviewVoice = async (voice: VoiceProfile) => {
    setPreviewingId(voice.id);
    soundEffects.play('click');
    await voiceManager.previewVoice(voice);
    setPreviewingId(null);
  };

  const handleSaveCustomVoice = () => {
    if (!newVoiceName.trim()) return;
    const added = voiceManager.addCustomVoice({
      name: newVoiceName.trim(),
      description: 'User-configured custom synthetic voice persona',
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

  // Permission List Handlers (Requirement: Allow User to Turn Permissions ON/OFF in Settings)
  const handleTogglePermission = async (key: AppPermissionKey, currentVal: boolean) => {
    const nextVal = !currentVal;
    if (nextVal) {
      try {
        if (key === 'contacts_call') {
          await permissionManager.ensureContactsPermission();
          await permissionManager.ensureCallPermission();
        } else if (key === 'sms_read') {
          await permissionManager.ensureSmsPermission();
        } else if (key === 'gmail_access') {
          await authManager.authorizeGmailOAuth();
        }
      } catch (err) {
        console.warn(`Permission/OAuth prompt notice for ${key}:`, err);
      }
    }
    permissionManager.setPermission(key, nextVal);
    const updated = permissionManager.getAll();
    setPermissionsList(updated);
    onUpdateSettings({
      ...settings,
      permissions: permissionManager.getPermissionsMap(),
      accessibilityServiceEnabled:
        key === 'accessibility_service' ? nextVal : settings.accessibilityServiceEnabled,
    });
  };

  const handleGrantAllPermissions = () => {
    permissionsList.forEach((p) => {
      permissionManager.setPermission(p.key, true);
    });
    const updated = permissionManager.getAll();
    setPermissionsList(updated);
    soundEffects.play('complete');
    onUpdateSettings({
      ...settings,
      permissions: permissionManager.getPermissionsMap(),
      accessibilityServiceEnabled: true,
    });
  };

  // Voice Cloning Studio Handlers
  const handleStartVoiceRecording = async () => {
    try {
      setCloneError(null);
      soundEffects.play('click');
      await voiceCloneManager.startRecording((level) => {
        setRecordingAudioLevel(level);
      });
      setIsRecordingSample(true);
    } catch (err: any) {
      console.warn('Recording start notice:', err);
      setCloneError(err.message || 'Microphone access denied. Please grant microphone permission.');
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

      // Test speak the newly absorbed cloned voice
      await voiceManager.speak(
        `Namaste ${settings.userName}! Maine aapki awaaz ko absorb kar liya hai. Ab main aapke sabhi sawaalon ke jawab aapki hi voice me doonga!`,
        { voiceId: profile.id, pitch: profile.pitch, rate: profile.rate }
      );
    } catch (err: any) {
      console.warn('Voice absorption notice:', err);
      setCloneError(err.message || 'Voice absorption failed. Please try again.');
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
        sampleText: file.name || 'Phone voice recording',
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
        `Namaste ${settings.userName}! Maine aapki real voice recording ko absorb kar liya hai.`,
        { voiceId: profile.id, pitch: profile.pitch, rate: profile.rate }
      );
    } catch (err: any) {
      console.warn('Voice file upload notice:', err);
      setCloneError(err.message || 'Audio file process nahi ho payi. Kripya doosri recording select karein.');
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
        voiceManager.speak(`Awaaz Clone Mode enabled, ${settings.userName}. Ab se har jawab aapki voice me aayega.`, {
          voiceId: 'cloned-user-voice',
        });
      } else {
        setCloneError('Pehle niche di gayi sentence bol kar apni awaaz ka sample record karein.');
      }
    } else {
      onUpdateSettings({
        ...settings,
        replyInUserVoiceEnabled: false,
        selectedVoiceId: 'jarvis-default',
      });
      voiceManager.speak(`Switched back to standard JARVIS voice persona, Sir.`, {
        voiceId: 'jarvis-default',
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
      `Haan ${settings.userName}, main bilkul aapki awaaz me bol raha hoon. Aap mujhse koi bhi sawaal puchiye!`,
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
    const updatedProfile = voiceCloneManager.createClonedVoiceProfile(settings.userName, updatedClone);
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
    const updatedProfile = voiceCloneManager.createClonedVoiceProfile(settings.userName, updatedClone);
    voiceManager.registerClonedVoice(updatedProfile);
    voiceManager.updateVoiceParameters({ rate: cleanRate });
    onUpdateSettings({
      ...settings,
      clonedVoice: updatedClone,
      voiceSpeed: cleanRate,
    });
  };

  // Voice Match Handlers
  const handleStartVoiceMatchSetup = async () => {
    try {
      setVoiceMatchError(null);
      setIsTrainingVoiceMatch(true);
      setTrainingPass(1);
      setTrainingPassSamples([]);
      soundEffects.play('click');
    } catch (err: any) {
      setVoiceMatchError(err.message || 'Microphone error');
    }
  };

  const handleStartPassRecording = async () => {
    try {
      setVoiceMatchError(null);
      soundEffects.play('listening');
      const recorder = await voiceMatchManager.recordTrainingPass((level) => {
        setTrainingAudioLevel(level);
      });
      setRecorderStopper(() => recorder.stop);
      setIsRecordingPass(true);
    } catch (err: any) {
      setVoiceMatchError(err.message || 'Microphone access denied. Please grant mic permission.');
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
        // Completed 2 training passes
        const profile = voiceMatchManager.createProfile(updatedSamples, settings.wakeWord || 'Hey Jarvis');
        onUpdateSettings({
          ...settings,
          wakeWordEnabled: true,
          voiceMatchEnabled: true,
          voiceMatchProfile: profile,
        });
        setIsTrainingVoiceMatch(false);
        soundEffects.play('complete');
        await voiceManager.speak(
          `Voice pitch profile saved, ${settings.userName}. Yeh experimental pitch comparison hai, secure speaker identity verification nahi.`
        );
      } else {
        setTrainingPass((prev) => prev + 1);
        soundEffects.play('click');
      }
    } catch (err: any) {
      setVoiceMatchError(err.message || 'Pass recording failed');
      setIsRecordingPass(false);
    }
  };

  const handleTestLiveVoiceMatch = async () => {
    try {
      setVoiceMatchError(null);
      soundEffects.play('listening');
      setIsTestingVoiceMatchLive(true);
      setVoiceMatchTestResult(null);

      await voiceMatchManager.startLiveAcousticMonitor();

      setTimeout(() => {
        const result = voiceMatchManager.verifySpeaker(settings.voiceMatchProfile);
        voiceMatchManager.stopLiveAcousticMonitor();
        setVoiceMatchTestResult(result);
        setIsTestingVoiceMatchLive(false);

        if (result.verified) {
          soundEffects.play('activate');
        } else {
          soundEffects.play('warning');
        }
      }, 3500);
    } catch (err: any) {
      voiceMatchManager.stopLiveAcousticMonitor();
      setVoiceMatchError(err.message || 'Live test failed');
      setIsTestingVoiceMatchLive(false);
    }
  };

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-cyan-400' : 'text-blue-600';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/90' : 'bg-slate-900/20'
      } backdrop-blur-md`}
    >
      <div
        className={`w-full max-w-2xl liquid-glass-elevated rounded-3xl flex flex-col overflow-hidden max-h-[92vh] relative ${
          isDark ? 'text-white border-white/12 bg-black' : 'text-slate-900 border-white/80'
        }`}
      >
        {/* Ambient Light Orbs Inside the Translucent Settings Modal (Light mode only) */}
        {!isDark && (
          <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
            <div
              className="absolute -top-24 -left-16 w-72 h-72 rounded-full blur-3xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(56, 189, 248, 0.38) 0%, rgba(59, 130, 246, 0.2) 55%, transparent 78%)',
              }}
            />
            <div
              className="absolute -bottom-24 -right-16 w-80 h-80 rounded-full blur-3xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(99, 102, 241, 0.25) 0%, rgba(14, 165, 233, 0.18) 60%, transparent 80%)',
              }}
            />
          </div>
        )}

        {/* Header (shrink-0 prevents squishing) */}
        <div
          className={`relative z-10 px-5 py-4 border-b liquid-glass-subtle flex items-center justify-between shrink-0 ${
            isDark ? 'border-white/12 bg-black' : 'border-white/70'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.25)] shrink-0">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <span className={`font-bold text-base tracking-wide block ${textPrimary}`}>
                J.A.R.V.I.S. Settings
              </span>
              <span className={`text-xs block ${accentText}`}>
                Select any setting category below to customize
              </span>
            </div>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer shrink-0 ${
              isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Always-Visible Category Pills Bar */}
        <div
          className={`relative z-10 px-4 py-3 border-b liquid-glass-subtle shrink-0 ${
            isDark ? 'border-white/10' : 'border-white/70'
          }`}
        >
          <div className="grid grid-cols-3 sm:grid-cols-7 gap-1.5">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('menu');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'menu'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">All Options</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('voice');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'voice'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">1. Voice</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('wakeup');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'wakeup'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">2. Wake Word</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('permissions');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'permissions'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">3. Permissions</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('accessibility');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'accessibility'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">4. Automation</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('user');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'user'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <User className="w-3.5 h-3.5 text-pink-400 shrink-0" />
              <span className="truncate">5. Profile</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('memory');
              }}
              className={`py-2 px-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'memory'
                  ? 'liquid-send-btn text-white'
                  : `liquid-circle-btn ${isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`
              }`}
            >
              <Brain className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span className="truncate">6. Memory</span>
            </button>
          </div>
        </div>

        {/* Tab Content */}
        <div className="relative z-10 p-5 overflow-y-auto space-y-5 flex-1 text-xs">
          {/* Back to All Settings button when inside a sub-category */}
          {activeTab !== 'menu' && (
            <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('menu');
                }}
                className={`px-3 py-1.5 rounded-xl liquid-circle-btn font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-all ${accentText}`}
              >
                <span>← Sabhi Settings Dekhein (All Settings)</span>
              </button>
              <span className={`text-[11px] font-medium ${textMuted}`}>
                {activeTab === 'voice' && '1. Voice & Awaaz Settings'}
                {activeTab === 'wakeup' && '2. Wake Word & Voice Match'}
                {activeTab === 'permissions' && '3. App Permissions (ON / OFF)'}
                {activeTab === 'accessibility' && '4. Accessibility & Automation'}
                {activeTab === 'user' && '5. Profile, Language & Theme'}
                {activeTab === 'memory' && '6. Memory, Reminders & Offline/Online'}
              </span>
            </div>
          )}

          {/* SEPARATED SETTINGS DIRECTORY OVERVIEW */}
          {activeTab === 'menu' && (
            <div className="space-y-3 font-sans">
              <p className={`text-xs px-1 ${textSecondary}`}>
                Har setting ko alag-alag section me baant diya gaya hai. Jis setting me badlav karna ho us card par tap karein:
              </p>

              {/* Card 1: Voice & Awaaz Settings */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('voice');
                }}
                className="w-full p-4 rounded-2xl liquid-glass hover:border-cyan-400/60 text-left flex items-center justify-between gap-3 group cursor-pointer transition-all"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center shrink-0 mt-0.5">
                    <Volume2 className="w-5 h-5 text-cyan-400" />
                  </div>
                  <div>
                    <h3 className={`text-sm font-bold transition-colors ${textPrimary}`}>
                      1. Voice & Awaaz Settings (Human Voice & Clone)
                    </h3>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      JARVIS ki human voice select karein, bolne ki speed/pitch set karein, ya apni khud ki awaaz record karke clone karein.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl liquid-send-btn text-white font-semibold text-xs shrink-0">
                  Open →
                </span>
              </button>

              {/* Card 2: Wake Word & Voice Match */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('wakeup');
                }}
                className="w-full p-4 rounded-2xl liquid-glass hover:border-amber-400/60 text-left flex items-center justify-between gap-3 group cursor-pointer transition-all"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0 mt-0.5">
                    <Zap className="w-5 h-5 text-amber-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className={`text-sm font-bold transition-colors ${textPrimary}`}>
                        2. Background Wake Word & Voice Pitch Test
                      </h3>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${settings.wakeWordEnabled ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'liquid-glass-subtle text-slate-400'}`}>
                        {settings.wakeWordEnabled ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      Background wake word ON/OFF karein aur custom phrase set karein. Android APK mein native speech recognition service use hoti hai; phone ki battery policy aur installed language pack reliability ko affect kar sakte hain. Pitch test sirf experimental hai, identity lock nahi.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl liquid-send-btn text-white font-semibold text-xs shrink-0">
                  Open →
                </span>
              </button>

              {/* Card 3: App Permissions (ON / OFF) */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('permissions');
                }}
                className="w-full p-4 rounded-2xl liquid-glass hover:border-emerald-400/60 text-left flex items-center justify-between gap-3 group cursor-pointer transition-all"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0 mt-0.5">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className={`text-sm font-bold transition-colors ${textPrimary}`}>
                        3. App Permissions (ON / OFF Toggles)
                      </h3>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        {permissionsList.filter((p) => p.granted).length}/{permissionsList.length} Active
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      Microphone, YouTube, WhatsApp, Instagram aur App Launch permissions ko ON ya OFF karein.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl liquid-send-btn text-white font-semibold text-xs shrink-0">
                  Open →
                </span>
              </button>

              {/* Card 4: Android Accessibility & Automation */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('accessibility');
                }}
                className="w-full p-4 rounded-2xl liquid-glass hover:border-indigo-400/60 text-left flex items-center justify-between gap-3 group cursor-pointer transition-all"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center shrink-0 mt-0.5">
                    <Activity className="w-5 h-5 text-indigo-400" />
                  </div>
                  <div>
                    <h3 className={`text-sm font-bold transition-colors ${textPrimary}`}>
                      4. Android Accessibility & Screen Automation
                    </h3>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      Android Accessibility bridge aur automatic app actions (YouTube play, WhatsApp message) configure karein.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl liquid-send-btn text-white font-semibold text-xs shrink-0">
                  Open →
                </span>
              </button>

              {/* Card 5: User Profile, Language, Theme & Sound */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('user');
                }}
                className="w-full p-4 rounded-2xl liquid-glass hover:border-pink-400/60 text-left flex items-center justify-between gap-3 group cursor-pointer transition-all"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-pink-500/20 border border-pink-400/35 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-5 h-5 text-pink-400" />
                  </div>
                  <div>
                    <h3 className={`text-sm font-bold transition-colors ${textPrimary}`}>
                      5. Profile Name, Language (Hindi/English) & Theme
                    </h3>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      Apna naam ({settings.userName}), voice recognition language (Hindi/English), theme mode aur sound effects change karein.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl liquid-send-btn text-white font-semibold text-xs shrink-0">
                  Open →
                </span>
              </button>

              {/* Card 6: Personal Memory, Reminders & Offline/Online Behavior */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab('memory');
                }}
                className="w-full p-4 rounded-2xl liquid-glass hover:border-purple-400/60 text-left flex items-center justify-between gap-3 group cursor-pointer transition-all"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-purple-500/20 border border-purple-400/35 flex items-center justify-center shrink-0 mt-0.5">
                    <Brain className="w-5 h-5 text-purple-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className={`text-sm font-bold transition-colors ${textPrimary}`}>
                        6. Personal Memory, Reminders & Offline Status
                      </h3>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/30">
                        {memories.length} Memories · {reminders.filter((r) => r.status === 'scheduled').length} Reminders
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textSecondary}`}>
                      Saved personal memories view/delete karein, Android Alarm reminders manage karein, aur Offline vs Online features dekhein.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl liquid-send-btn text-white font-semibold text-xs shrink-0">
                  Open →
                </span>
              </button>
            </div>
          )}
          {activeTab === 'permissions' && (
            <div className="space-y-4 font-sans">
              {/* Header Card with Grant All Option */}
              <div className="p-4 rounded-2xl liquid-glass-glow border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                    <h3 className={`font-bold text-sm ${textPrimary}`}>System & Automation Permissions</h3>
                  </div>
                  <p className={`text-[11px] mt-1 max-w-md ${textSecondary}`}>
                    Yahan se aap JARVIS ki har permission ko apni marzi se <strong className="text-emerald-400">ON ya OFF</strong> kar sakte hain. Subsystems sirf unhi apps ko open ya automate karenge jinki permission allowed hogi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGrantAllPermissions}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all cursor-pointer shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Allow All Permissions</span>
                </button>
              </div>

              {/* Permissions Toggle List */}
              <div className="space-y-3">
                {permissionsList.map((perm) => (
                  <div
                    key={perm.key}
                    className={`p-4 rounded-2xl liquid-glass transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      perm.granted
                        ? 'border-cyan-400/40'
                        : 'opacity-80'
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          perm.granted
                            ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-400'
                            : 'liquid-glass-subtle text-slate-400'
                        }`}
                      >
                        {perm.key === 'microphone' && <Mic className="w-4 h-4 text-cyan-400" />}
                        {perm.key === 'accessibility_service' && <ShieldCheck className="w-4 h-4 text-indigo-400" />}
                        {perm.key === 'open_apps' && <ExternalLink className="w-4 h-4 text-blue-400" />}
                        {perm.key === 'youtube_play' && <PlayCircle className="w-4 h-4 text-red-400" />}
                        {perm.key === 'whatsapp_messaging' && <MessageSquare className="w-4 h-4 text-emerald-400" />}
                        {perm.key === 'instagram_follow_msg' && <UserPlus className="w-4 h-4 text-pink-400" />}
                        {perm.key === 'music_storage' && <PlayCircle className="w-4 h-4 text-purple-400" />}
                        {perm.key === 'overlay_display' && <Layers className="w-4 h-4 text-amber-400" />}
                        {perm.key === 'contacts_call' && <Phone className="w-4 h-4 text-emerald-400" />}
                        {perm.key === 'gmail_access' && <Mail className="w-4 h-4 text-rose-400" />}
                        {perm.key === 'sms_read' && <MessageSquare className="w-4 h-4 text-sky-400" />}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`font-bold text-xs sm:text-sm ${textPrimary}`}>
                            {perm.title}
                          </span>
                          <span
                            className={`text-[9px] font-mono px-2 py-0.5 rounded-full font-bold uppercase ${
                              perm.granted
                                ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-400'
                                : 'bg-rose-500/20 border border-rose-500/40 text-rose-400'
                            }`}
                          >
                            {perm.granted ? 'ALLOWED (ON)' : 'DISABLED (OFF)'}
                          </span>
                        </div>
                        <p className={`text-[11px] leading-snug ${textSecondary}`}>
                          {perm.description}
                        </p>
                        {perm.requiredFor && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {perm.requiredFor.map((req, rIdx) => (
                              <span
                                key={rIdx}
                                className={`text-[10px] font-mono px-2 py-0.5 rounded-lg liquid-glass-subtle ${textMuted}`}
                              >
                                {req}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Switch Toggle */}
                    <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={perm.granted}
                          onChange={() => handleTogglePermission(perm.key, perm.granted)}
                        />
                        <div className="w-12 h-6 bg-slate-700/60 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500 shadow-inner"></div>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {activeTab === 'voice' && (
            <div className="space-y-6">
              {/* Voice Cloning Studio Section (Apni Voice Me Jawab Sunein) */}
              <div className="p-4 sm:p-5 rounded-3xl liquid-glass-glow relative overflow-hidden">
                {/* Background glow effect */}
                <div className="absolute top-0 right-0 w-48 h-48 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />

                {/* Header with Switch */}
                <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b ${isDark ? 'border-white/12' : 'border-slate-300/60'}`}>
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shrink-0">
                      <Sparkles className="w-5 h-5 animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-bold text-sm tracking-wide ${textPrimary}`}>
                          Awaaz Clone Mode (Voice Mirror)
                        </span>
                        <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-400 uppercase">
                          Neural Voice Absorption
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${textSecondary}`}>
                        Apni awaaz me bolein—JARVIS use absorb karke aapke har sawaal ka jawab <strong className={accentText}>aapki hi voice</strong> me dega.
                      </p>
                    </div>
                  </div>

                  {/* Toggle Switch */}
                  <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                    <span className={`text-[11px] font-semibold ${textSecondary}`}>
                      {settings.replyInUserVoiceEnabled ? (
                        <span className={`${accentText} flex items-center gap-1`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                          Reply in My Voice: ON
                        </span>
                      ) : (
                        <span className={textMuted}>Reply in My Voice: OFF</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleCloneMode(!settings.replyInUserVoiceEnabled)}
                      className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                        settings.replyInUserVoiceEnabled ? 'bg-cyan-500 shadow-[0_0_10px_rgba(6,182,212,0.5)]' : 'bg-slate-700/60 border border-white/15'
                      }`}
                      aria-label="Toggle Reply in User Voice"
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          settings.replyInUserVoiceEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Error Banner */}
                {cloneError && (
                  <div className="mt-3 p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-300 text-xs flex items-center justify-between">
                    <span>{cloneError}</span>
                    <button
                      onClick={() => setCloneError(null)}
                      className="text-rose-400 hover:text-white ml-2 text-xs font-bold"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Body: State 1 - Analyzing */}
                {isAnalyzing ? (
                  <div className="py-6 flex flex-col items-center justify-center space-y-2">
                    <div className="w-10 h-10 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                    <p className={`text-xs font-mono ${accentText}`}>
                      Awaaz absorb aur analyze ho rahi hai... (Extracting pitch & frequency spectrum)
                    </p>
                  </div>
                ) : isRecordingSample ? (
                  /* Body: State 2 - Recording in Progress */
                  <div className="mt-4 p-4 rounded-2xl liquid-glass-subtle border border-rose-500/50 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
                        <span className="text-xs font-bold text-rose-400 font-mono tracking-wider">
                          RECORDING SAMPLE... 00:0{recordingSeconds}s
                        </span>
                      </div>
                      <span className={`text-[10px] font-mono ${textMuted}`}>Mic active</span>
                    </div>

                    {/* Sentence to speak */}
                    <div className="p-3 rounded-xl liquid-glass text-center">
                      <p className={`text-xs font-medium italic ${textPrimary}`}>
                        "JARVIS, meri awaaz ko absorb karo aur mere sabhi sawaalon ke jawab meri hi voice me do."
                      </p>
                      <p className={`text-[10px] mt-1 ${textMuted}`}>
                        (Ya boliye: "Hello JARVIS, calibrate my voice frequencies to answer in my voice.")
                      </p>
                    </div>

                    {/* Live Waveform Indicator */}
                    <div className="flex items-center justify-center gap-1.5 h-10 py-1">
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => {
                        const height = Math.max(
                          15,
                          Math.min(100, Math.sin(i * 0.5 + recordingSeconds) * 40 + recordingAudioLevel * 120 + 30)
                        );
                        return (
                          <div
                            key={i}
                            className="w-1.5 rounded-full bg-gradient-to-t from-cyan-500 to-sky-300 transition-all duration-75"
                            style={{ height: `${height}%` }}
                          />
                        );
                      })}
                    </div>

                    {/* Stop & Absorb Button */}
                    <button
                      onClick={handleStopAndAbsorbVoice}
                      className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-transform hover:scale-[1.01]"
                    >
                      <Square className="w-4 h-4 fill-white" />
                      <span>Stop & Absorb Voice (Awaaz Absorb Karein)</span>
                    </button>
                  </div>
                ) : settings.clonedVoice ? (
                  /* Body: State 3 - Cloned Voice Ready */
                  <div className="mt-4 space-y-3">
                    <div className="p-3.5 rounded-2xl liquid-glass-subtle border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                        <div>
                          <span className="text-xs font-bold text-emerald-400 font-mono block">
                            Awaaz Profile Calibrated & Active
                          </span>
                          <span className={`text-[10px] block font-mono ${textMuted}`}>
                            Base Pitch: {settings.clonedVoice.pitchHz || 125} Hz · Modulation: {settings.clonedVoice.calibratedPitch}x · Speed: {settings.clonedVoice.calibratedRate}x
                          </span>
                        </div>
                      </div>

                      {/* Quick Play & Test Actions */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Play Original Sample */}
                        <button
                          onClick={isPlayingOriginal ? handleStopOriginalSample : handlePlayOriginalSample}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl liquid-circle-btn text-xs font-mono cursor-pointer ${textPrimary}`}
                          title="Aapne jo voice record ki thi use sunein"
                        >
                          {isPlayingOriginal ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                              <span>Stop Audio</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5 text-cyan-400 fill-cyan-400" />
                              <span>Original Audio Suno</span>
                            </>
                          )}
                        </button>

                        {/* Test Cloned Output Voice */}
                        <button
                          onClick={handleTestClonedVoice}
                          disabled={isTestingClonedVoice}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-mono transition-all cursor-pointer"
                          title="JARVIS aapki voice me bolkar dikhayega"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>{isTestingClonedVoice ? 'Testing Voice...' : 'Cloned Voice Me Jawab Suno'}</span>
                        </button>

                        {/* Re-record Button */}
                        <button
                          onClick={handleStartVoiceRecording}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl liquid-circle-btn text-xs cursor-pointer ${textSecondary}`}
                          title="Dobara apni voice record karein"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Re-record</span>
                        </button>

                        {/* Upload / Native Phone Voice Recorder */}
                        <label
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl liquid-circle-btn text-xs cursor-pointer ${accentText}`}
                          title="Phone Voice Recorder ya Audio File se apni voice dalein"
                        >
                          <input
                            type="file"
                            accept="audio/*,video/*"
                            capture
                            onChange={handleVoiceFileUpload}
                            className="sr-only"
                          />
                          <AudioLines className="w-3 h-3" />
                          <span>Phone Recorder / File</span>
                        </label>

                        {/* Delete Sample Button */}
                        <button
                          onClick={handleDeleteClonedSample}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 text-xs transition-colors cursor-pointer border border-rose-500/40"
                          title="Recorded sample delete karein"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>

                    {/* Fine-Tuning Pitch & Speed Sliders */}
                    <div className="p-3.5 rounded-2xl liquid-glass-subtle grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                          <span>Awaaz Pitch (Heavy / Sharp):</span>
                          <span className={`font-mono font-bold ${accentText}`}>
                            {settings.clonedVoice.calibratedPitch}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.6"
                          max="1.5"
                          step="0.02"
                          value={settings.clonedVoice.calibratedPitch}
                          onChange={(e) => handleUpdatePitchTweak(parseFloat(e.target.value))}
                          className="w-full accent-cyan-400 cursor-pointer"
                        />
                      </div>
                      <div>
                        <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                          <span>Bolne Ki Speed (Rate):</span>
                          <span className={`font-mono font-bold ${accentText}`}>
                            {settings.clonedVoice.calibratedRate}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.7"
                          max="1.4"
                          step="0.02"
                          value={settings.clonedVoice.calibratedRate}
                          onChange={(e) => handleUpdateRateTweak(parseFloat(e.target.value))}
                          className="w-full accent-cyan-400 cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Body: State 4 - No voice sample recorded yet */
                  <div className="mt-4 p-4 rounded-2xl liquid-glass-subtle border border-dashed border-cyan-400/50 space-y-3">
                    <div>
                      <span className={`text-xs font-bold block mb-1 ${accentText}`}>
                        Step 1: Apni Awaaz Ka 5-Second Sample Record Karein
                      </span>
                      <p className={`text-[11px] ${textSecondary}`}>
                        Niche diye gaye button par click karke ye sentence mic me boliye taaki JARVIS aapki voice frequency ko capture aur absorb kar sake:
                      </p>
                    </div>

                    <div className={`p-3 rounded-xl liquid-glass text-xs italic ${textPrimary}`}>
                      "JARVIS, meri awaaz ko absorb karo aur mere sabhi sawaalon ke jawab meri hi awaaz me do."
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        onClick={handleStartVoiceRecording}
                        className="w-full py-2.5 px-3 rounded-xl liquid-send-btn text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <Mic className="w-4 h-4 shrink-0" />
                        <span>Live Mic Se Record Karein</span>
                      </button>

                      <label className={`w-full py-2.5 px-3 rounded-xl liquid-circle-btn font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all ${accentText}`}>
                        <input
                          type="file"
                          accept="audio/*,video/*"
                          capture
                          onChange={handleVoiceFileUpload}
                          className="sr-only"
                        />
                        <AudioLines className="w-4 h-4 shrink-0 text-cyan-400" />
                        <span>Phone Voice Recorder / Audio File</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Voice Profiles List */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className={`text-sm font-bold uppercase tracking-wider ${textPrimary}`}>
                      Voice Persona Catalog
                    </h3>
                    <p className={`text-[11px] ${textMuted}`}>
                      Modular neural voice engine powered by VoiceManager class
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      soundEffects.play('click');
                      setShowAddVoice(!showAddVoice);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl liquid-circle-btn cursor-pointer text-xs font-semibold ${accentText}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Custom Voice</span>
                  </button>
                </div>

                {/* Add Custom Voice Drawer */}
                {showAddVoice && (
                  <div className="mb-4 p-4 rounded-2xl liquid-glass space-y-3">
                    <span className={`font-bold text-xs uppercase block ${accentText}`}>
                      Create New Custom Voice Persona
                    </span>
                    <div className="space-y-1">
                      <label className={`text-[11px] ${textMuted}`}>Voice Persona Name:</label>
                      <input
                        type="text"
                        placeholder="e.g. Commander Alpha, Friday Tactical"
                        value={newVoiceName}
                        onChange={(e) => setNewVoiceName(e.target.value)}
                        className={`w-full liquid-glass-subtle rounded-xl p-2.5 text-xs focus:outline-none focus:border-cyan-400 ${textPrimary}`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                          <span>Pitch Modulation:</span>
                          <span className={accentText}>{newVoicePitch}x</span>
                        </div>
                        <input
                          type="range"
                          min="0.5"
                          max="1.5"
                          step="0.05"
                          value={newVoicePitch}
                          onChange={(e) => setNewVoicePitch(parseFloat(e.target.value))}
                          className="w-full accent-cyan-400"
                        />
                      </div>
                      <div>
                        <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                          <span>Speed / Rate:</span>
                          <span className={accentText}>{newVoiceRate}x</span>
                        </div>
                        <input
                          type="range"
                          min="0.6"
                          max="1.6"
                          step="0.05"
                          value={newVoiceRate}
                          onChange={(e) => setNewVoiceRate(parseFloat(e.target.value))}
                          className="w-full accent-cyan-400"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        onClick={() => setShowAddVoice(false)}
                        className={`px-3 py-1.5 rounded-xl liquid-circle-btn ${textSecondary}`}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSaveCustomVoice}
                        className="px-4 py-1.5 rounded-xl liquid-send-btn text-white font-bold"
                      >
                        Save Voice Profile
                      </button>
                    </div>
                  </div>
                )}

                {/* Profiles Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {allVoices.map((voice) => {
                    const isSelected = settings.selectedVoiceId === voice.id;
                    const isPreviewing = previewingId === voice.id;

                    return (
                      <div
                        key={voice.id}
                        onClick={() => handleSelectVoice(voice.id)}
                        className={`p-3.5 rounded-2xl transition-all cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? 'liquid-glass-glow border-cyan-400/70'
                            : 'liquid-glass hover:border-cyan-400/40'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className={`font-bold flex items-center gap-1.5 ${textPrimary}`}>
                              {voice.name}
                              {voice.id === 'jarvis-default' && (
                                <span className="text-[9px] bg-cyan-500/20 border border-cyan-400/50 text-cyan-400 px-1.5 py-0.5 rounded-full">
                                  NATURAL MALE
                                </span>
                              )}
                              {voice.id === 'friday-cyber' && (
                                <span className="text-[9px] bg-pink-500/20 border border-pink-400/50 text-pink-400 px-1.5 py-0.5 rounded-full">
                                  NATURAL FEMALE
                                </span>
                              )}
                            </span>
                            {isSelected && (
                              <Check className="w-4 h-4 text-cyan-400" />
                            )}
                          </div>
                          <p className={`text-[11px] mt-1 line-clamp-2 ${textSecondary}`}>
                            {voice.description}
                          </p>
                        </div>

                        <div className={`mt-3 pt-2 border-t flex items-center justify-between ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                          <span className={`text-[10px] font-mono ${textMuted}`}>
                            Pitch: {voice.pitch} · Rate: {voice.rate}
                          </span>
                          <div className="flex items-center gap-1">
                            {voice.isCustom && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteVoice(voice.id);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-rose-400"
                                title="Delete Custom Voice"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePreviewVoice(voice);
                              }}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg liquid-circle-btn text-[10px] ${accentText}`}
                            >
                              <Play className="w-2.5 h-2.5 fill-current" />
                              <span>{isPreviewing ? 'Testing...' : 'Voice Preview'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Real-time Voice Modulation Sliders */}
              <div className="liquid-glass rounded-3xl p-4 space-y-4">
                <span className={`font-bold text-xs uppercase tracking-wider block ${textPrimary}`}>
                  Fine Tuning Controls
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                      <span>Voice Speed:</span>
                      <span className={`font-mono ${accentText}`}>{settings.voiceSpeed}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="1.8"
                      step="0.05"
                      value={settings.voiceSpeed}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        voiceManager.updateVoiceParameters({ rate: val });
                        onUpdateSettings({ ...settings, voiceSpeed: val });
                      }}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                      <span>Pitch:</span>
                      <span className={`font-mono ${accentText}`}>{settings.voicePitch}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="1.8"
                      step="0.05"
                      value={settings.voicePitch}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        voiceManager.updateVoiceParameters({ pitch: val });
                        onUpdateSettings({ ...settings, voicePitch: val });
                      }}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className={`flex justify-between text-[11px] mb-1 ${textMuted}`}>
                      <span>Volume:</span>
                      <span className={`font-mono ${accentText}`}>{Math.round(settings.voiceVolume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.voiceVolume}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        voiceManager.updateVoiceParameters({ volume: val });
                        onUpdateSettings({ ...settings, voiceVolume: val });
                      }}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Auto-Speak Responses Toggle (Default: ON) */}
                <div className={`mt-3 pt-3 border-t flex items-center justify-between gap-3 ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                  <div className="space-y-0.5 min-w-0">
                    <span className={`text-[11px] font-semibold block ${textPrimary}`}>
                      Auto-Speak AI Responses (Automatic Voice)
                    </span>
                    <span className={`text-[10px] block leading-tight ${textMuted}`}>
                      {settings.autoSpeakEnabled
                        ? 'ON (Active): Har naya jawab text ke sath automatically voice me bola jayega.'
                        : 'OFF (Muted): Jawab sirf text me aayega. Sunne ke liye Speak button dabayein.'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      const nextVal = !settings.autoSpeakEnabled;
                      onUpdateSettings({
                        ...settings,
                        autoSpeakEnabled: nextVal,
                        autoSpeakExplicitlyDisabled: !nextVal,
                      });
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold text-[11px] transition-all cursor-pointer shrink-0 ${
                      settings.autoSpeakEnabled
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/50 shadow-sm'
                        : isDark
                        ? 'bg-slate-800 border border-slate-700 text-slate-400'
                        : 'bg-slate-200 border border-slate-300 text-slate-600'
                    }`}
                  >
                    {settings.autoSpeakEnabled ? 'ON (Auto-Speak)' : 'OFF (Manual)'}
                  </button>
                </div>

                {/* Default Natural Voices (Jarvis Male & Friday Female) */}
                <div className={`mt-4 pt-3 border-t space-y-2.5 ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${textPrimary}`}>
                      <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Default Natural Voice Chunein (Jarvis Male / Friday Female)</span>
                    </span>
                    <span className={`text-[10px] font-mono ${accentText}`}>
                      100% Natural Voices
                    </span>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        voiceManager.unlockAudio();
                        voiceManager.setSelectedSystemVoiceURI(null);
                        voiceManager.setVoiceProfile('jarvis-default');
                        voiceManager.updateVoiceParameters({
                          pitch: 1.0,
                          rate: 1.0,
                          volume: settings.voiceVolume,
                        });
                        onUpdateSettings({
                          ...settings,
                          selectedVoiceId: 'jarvis-default',
                          selectedSystemVoiceURI: null,
                          replyInUserVoiceEnabled: false,
                          voicePitch: 1.0,
                          voiceSpeed: 1.0,
                        });
                        voiceManager.speak(
                          'Haan Boss, mera naam Jarvis hai. Main aapki natural male voice me bilkul ready hoon.',
                          { voiceId: 'jarvis-default', pitch: 1.0, rate: 1.0 }
                        );
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-xl text-left text-xs flex items-center justify-between transition-all cursor-pointer ${
                        settings.selectedVoiceId === 'jarvis-default' && !settings.selectedSystemVoiceURI
                          ? 'liquid-glass-glow border-cyan-400 font-semibold'
                          : `liquid-glass-subtle ${textSecondary}`
                      }`}
                    >
                      <span>👨 Jarvis — Default Natural Male Voice</span>
                      {settings.selectedVoiceId === 'jarvis-default' && !settings.selectedSystemVoiceURI && (
                        <Check className="w-4 h-4 text-cyan-400 shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        voiceManager.unlockAudio();
                        voiceManager.setSelectedSystemVoiceURI(null);
                        voiceManager.setVoiceProfile('friday-cyber');
                        voiceManager.updateVoiceParameters({
                          pitch: 1.0,
                          rate: 1.0,
                          volume: settings.voiceVolume,
                        });
                        onUpdateSettings({
                          ...settings,
                          selectedVoiceId: 'friday-cyber',
                          selectedSystemVoiceURI: null,
                          replyInUserVoiceEnabled: false,
                          voicePitch: 1.0,
                          voiceSpeed: 1.0,
                        });
                        voiceManager.speak(
                          'Haan Boss, mera naam Friday hai. Main aapki natural female voice me aapki madad ke liye taiyar hoon.',
                          { voiceId: 'friday-cyber', pitch: 1.0, rate: 1.0 }
                        );
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-xl text-left text-xs flex items-center justify-between transition-all cursor-pointer ${
                        settings.selectedVoiceId === 'friday-cyber' && !settings.selectedSystemVoiceURI
                          ? 'liquid-glass-glow border-pink-400 font-semibold'
                          : `liquid-glass-subtle ${textSecondary}`
                      }`}
                    >
                      <span>👩 Friday — Default Natural Female Voice</span>
                      {settings.selectedVoiceId === 'friday-cyber' && !settings.selectedSystemVoiceURI && (
                        <Check className="w-4 h-4 text-pink-400 shrink-0" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Available Device / Browser / Android Native TTS Voices */}
                <div className={`mt-5 pt-4 border-t space-y-3 ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className={`text-xs font-bold flex items-center gap-1.5 ${textPrimary}`}>
                        <Languages className="w-4 h-4 text-cyan-400" />
                        <span>Available System & Android TTS Voices ({detailedVoicesList.length})</span>
                      </span>
                      <p className={`text-[11px] mt-0.5 ${textSecondary}`}>
                        Hindi, English और Hinglish के लिए उपलब्ध voices को Preview करें और Select करें:
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        voiceManager.ensureVoicesLoaded(500).then(() => {
                          setSystemVoicesList(voiceManager.getAvailableSystemVoices());
                          setDetailedVoicesList(voiceManager.getDetailedSystemVoices());
                        });
                      }}
                      className={`px-2.5 py-1.5 rounded-xl liquid-circle-btn text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${accentText}`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Refresh Voices</span>
                    </button>
                  </div>

                  {/* Filter Pills */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {[
                      { key: 'all', label: `All Voices (${detailedVoicesList.length})` },
                      {
                        key: 'india',
                        label: `Hindi / India (${
                          detailedVoicesList.filter(
                            (v) => v.lang.toLowerCase().startsWith('hi') || v.lang.includes('IN')
                          ).length
                        })`,
                      },
                      {
                        key: 'english',
                        label: `English (${
                          detailedVoicesList.filter((v) => v.lang.toLowerCase().startsWith('en')).length
                        })`,
                      },
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          setVoiceLangFilter(tab.key as any);
                        }}
                        className={`px-3 py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer ${
                          voiceLangFilter === tab.key
                            ? 'bg-cyan-500/25 border border-cyan-400 text-cyan-300'
                            : `liquid-glass-subtle ${textSecondary}`
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {detailedVoicesList.length === 0 ? (
                    <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold block">System TTS Voices Loading / Unavailable</span>
                        इस ब्राउज़र या डिवाइस में अतिरिक्त OS TTS voices रिपोर्ट नहीं हुई हैं। JARVIS की ऊपर दी गई Cloud Neural Voices (Jarvis Male / Friday Female) पूरी तरह सक्रिय हैं।
                      </div>
                    </div>
                  ) : (
                    <div className="max-h-64 overflow-y-auto pr-1 space-y-2">
                      {detailedVoicesList
                        .filter((v) => {
                          if (voiceLangFilter === 'india') {
                            return v.lang.toLowerCase().startsWith('hi') || v.lang.includes('IN');
                          }
                          if (voiceLangFilter === 'english') {
                            return v.lang.toLowerCase().startsWith('en');
                          }
                          return true;
                        })
                        .map((v) => {
                          const isVoiceSelected = settings.selectedSystemVoiceURI === v.voiceURI;
                          const isPreviewingThis = previewingSystemURI === v.voiceURI;
                          return (
                            <div
                              key={v.voiceURI}
                              className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                isVoiceSelected
                                  ? 'liquid-glass-glow border-cyan-400/80'
                                  : `liquid-glass-subtle ${
                                      isDark ? 'border-white/10' : 'border-slate-300/60'
                                    }`
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className={`text-xs font-bold truncate ${textPrimary}`}>
                                    {v.name}
                                  </span>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-300">
                                    {v.lang}
                                  </span>
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                      v.gender === 'Female'
                                        ? 'bg-pink-500/15 border border-pink-400/35 text-pink-300'
                                        : v.gender === 'Male'
                                        ? 'bg-blue-500/15 border border-blue-400/35 text-blue-300'
                                        : 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-300'
                                    }`}
                                  >
                                    {v.gender}
                                  </span>
                                  <span className={`text-[9px] font-mono ${textMuted}`}>
                                    {v.engine}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundEffects.play('click');
                                    setPreviewingSystemURI(v.voiceURI);
                                    voiceManager
                                      .previewSystemVoice(v.voiceURI, v.name, v.lang)
                                      .finally(() => {
                                        setPreviewingSystemURI((prev) =>
                                          prev === v.voiceURI ? null : prev
                                        );
                                      });
                                  }}
                                  className={`px-3 py-1.5 rounded-xl liquid-circle-btn text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${accentText}`}
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                  <span>{isPreviewingThis ? 'Speaking...' : 'Preview'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    soundEffects.play('confirm');
                                    voiceManager.unlockAudio();
                                    voiceManager.setSelectedSystemVoiceURI(v.voiceURI);
                                    onUpdateSettings({
                                      ...settings,
                                      selectedSystemVoiceURI: v.voiceURI,
                                      replyInUserVoiceEnabled: false,
                                    });
                                    voiceManager.previewSystemVoice(v.voiceURI, v.name, v.lang);
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    isVoiceSelected
                                      ? 'bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.4)]'
                                      : 'liquid-send-btn text-white'
                                  }`}
                                >
                                  {isVoiceSelected ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Selected</span>
                                    </>
                                  ) : (
                                    <span>Select</span>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'wakeup' && (
            <div className="space-y-6">
              {/* Card 1: Gemini-Style Background Wakeup */}
              <div className="p-4 sm:p-5 rounded-3xl liquid-glass-glow border border-amber-500/40 relative overflow-hidden">
                <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-600 flex items-center justify-center text-white shadow-lg shrink-0">
                      <Zap className="w-5 h-5 animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-bold text-sm tracking-wide ${textPrimary}`}>
                          Wake-Up Word ("Jarvis") Detection
                        </span>
                        <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-400 uppercase">
                          Hands-Free
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${textSecondary}`}>
                        Wake-Up ON करने के बाद <strong className="text-amber-400">"{settings.wakeWord || 'Jarvis'}"</strong> बोलते ही JARVIS wake होगा, आपकी कमांड सुनेगा और Text + Voice में जवाब देगा।
                      </p>
                    </div>
                  </div>

                  {/* Toggle */}
                  <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                    <span className={`text-[11px] font-semibold ${textSecondary}`}>
                      {settings.wakeWordEnabled ? (
                        <span className="text-emerald-400 flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          Wakeup: ON
                        </span>
                      ) : (
                        <span className={textMuted}>Wakeup: OFF</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        onUpdateSettings({
                          ...settings,
                          wakeWordEnabled: !settings.wakeWordEnabled,
                        });
                      }}
                      className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                        settings.wakeWordEnabled
                          ? 'bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.5)]'
                          : 'bg-slate-700/60 border border-white/15'
                      }`}
                      aria-label="Toggle Background Wakeup"
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          settings.wakeWordEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {wakeStatus.error && (
                  <div className="mt-3 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{wakeStatus.error}</span>
                  </div>
                )}

                {/* Wake Word Selection */}
                <div className="mt-4 space-y-2">
                  <span className={`text-[11px] font-bold block ${textSecondary}`}>
                    Choose Your Wake Phrase (Active Hotword):
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {['Jarvis', 'Hey Jarvis', 'Hello Jarvis', 'Ok Jarvis'].map((phrase) => {
                      const isSelected = (settings.wakeWord || 'Jarvis').toLowerCase() === phrase.toLowerCase();
                      return (
                        <button
                          key={phrase}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            onUpdateSettings({ ...settings, wakeWord: phrase });
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-mono transition-all cursor-pointer ${
                            isSelected
                              ? 'liquid-glass-glow border-amber-400 text-amber-400 font-bold'
                              : `liquid-circle-btn ${textSecondary}`
                          }`}
                        >
                          "{phrase}"
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Android Foreground Service & OS Restrictions Info */}
                <div className={`mt-4 p-3.5 rounded-2xl liquid-glass-subtle text-[11px] space-y-1.5 ${textMuted}`}>
                  <div className="flex items-center justify-between text-amber-400 font-bold">
                    <span className="flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5" />
                      <span>Wake-Up Engine & Android Permissions Status:</span>
                    </span>
                    <span className="text-[10px] font-mono">
                      {wakeStatus.listening ? 'SERVICE ON' : settings.wakeWordEnabled ? 'STANDBY' : 'DISABLED'}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    • <strong>Android Native Wake Service:</strong> APK में Android SpeechRecognizer को microphone foreground service में चलाया जाता है। Wake phrase मिलने पर notification में सुनी गई command दिखेगी; notification tap करने पर JARVIS खुलेगा और command process करेगा।
                  </p>
                  <p className="leading-relaxed">
                    • <strong>How to use:</strong> Microphone और Notifications अनुमति दें। Background में "Hey Jarvis" बोलें; पहचान होने पर notification आएगा। Android की background-start सीमाओं के कारण notification tap करके JARVIS खोलना होगा। Offline recognition तभी चलेगी जब फोन में compatible Hindi/English speech pack उपलब्ध हो; नहीं तो system speech service को internet चाहिए हो सकता है। Vivo battery restrictions भी असर डाल सकती हैं। यह dedicated DSP hotword chip नहीं है, इसलिए 24x7 guarantee नहीं है।
                  </p>
                </div>
              </div>

              {/* Card 2: Experimental Voice Pitch Comparison */}
              <div className="p-4 sm:p-5 rounded-3xl liquid-glass-glow relative overflow-hidden">
                <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white shadow-lg shrink-0">
                      <Fingerprint className="w-5 h-5 animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-bold text-sm tracking-wide ${textPrimary}`}>
                          Experimental Voice Pitch Comparison
                        </span>
                        <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-400 uppercase">
                          Experimental Only
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${textSecondary}`}>
                        Yeh sirf pitch range ka andaaza hai. Isse speaker ki pakki pehchan nahi hoti aur ise security lock ke roop mein use na karein.
                      </p>
                    </div>
                  </div>

                  {/* Toggle */}
                  <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                    <span className={`text-[11px] font-semibold ${textSecondary}`}>
                      {settings.voiceMatchEnabled ? (
                        <span className={`${accentText} flex items-center gap-1`}>
                          <Shield className="w-3.5 h-3.5 text-cyan-400" />
                          Pitch Test: ON
                        </span>
                      ) : (
                        <span className={textMuted}>Pitch Test: OFF</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        if (!settings.voiceMatchEnabled && !settings.voiceMatchProfile?.enrolled) {
                          handleStartVoiceMatchSetup();
                        } else {
                          onUpdateSettings({
                            ...settings,
                            voiceMatchEnabled: !settings.voiceMatchEnabled,
                          });
                        }
                      }}
                      className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                        settings.voiceMatchEnabled
                          ? 'bg-cyan-500 shadow-[0_0_10px_rgba(6,182,212,0.5)]'
                          : 'bg-slate-700/60 border border-white/15'
                      }`}
                      aria-label="Toggle Voice Match"
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          settings.voiceMatchEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {voiceMatchError && (
                  <div className="mt-3 p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-300 text-xs flex items-center justify-between">
                    <span>{voiceMatchError}</span>
                    <button
                      onClick={() => setVoiceMatchError(null)}
                      className="text-rose-400 hover:text-white ml-2 text-xs font-bold"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Training Flow in progress */}
                {isTrainingVoiceMatch ? (
                  <div className="mt-4 p-4 rounded-2xl liquid-glass-subtle border border-cyan-500/50 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping" />
                        <span className={`font-bold font-mono text-xs ${accentText}`}>
                          PITCH PROFILE TRAINING: PASS {trainingPass} OF 2
                        </span>
                      </div>
                      <button
                        onClick={() => setIsTrainingVoiceMatch(false)}
                        className={`text-[10px] ${textMuted}`}
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="p-3.5 rounded-xl liquid-glass text-center space-y-1">
                      <p className={`text-xs font-medium ${textPrimary}`}>
                        Kripya mic ke paas saaf awaaz me bolein:
                      </p>
                      <p className={`text-base font-bold font-mono tracking-wider italic ${accentText}`}>
                        "{settings.wakeWord || 'Hey Jarvis'}"
                      </p>
                      <p className={`text-[10px] ${textMuted}`}>
                        Pass {trainingPass}: Voice frequency and fundamental pitch calibration
                      </p>
                    </div>

                    {/* Waveform / Level Meter */}
                    {isRecordingPass && (
                      <div className="flex items-center justify-center gap-1.5 h-8 py-1">
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => {
                          const height = Math.max(
                            20,
                            Math.min(100, Math.sin(i * 0.6) * 30 + trainingAudioLevel * 140 + 30)
                          );
                          return (
                            <div
                              key={i}
                              className="w-1.5 rounded-full bg-cyan-400 transition-all duration-75"
                              style={{ height: `${height}%` }}
                            />
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center gap-3">
                      {!isRecordingPass ? (
                        <button
                          type="button"
                          onClick={handleStartPassRecording}
                          className="flex-1 py-2.5 rounded-xl liquid-send-btn text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
                        >
                          <Mic className="w-4 h-4" />
                          <span>Start Speaking (Pass {trainingPass})</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleFinishPassRecording}
                          className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all"
                        >
                          <Square className="w-4 h-4 fill-white" />
                          <span>Done Speaking / Next</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : settings.voiceMatchProfile?.enrolled ? (
                  /* Enrolled State */
                  <div className="mt-4 space-y-3">
                    <div className="p-3.5 rounded-2xl liquid-glass-subtle border border-cyan-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                        <div>
                          <span className="text-xs font-bold text-emerald-400 font-mono block">
                            Pitch Profile Saved: {settings.userName}
                          </span>
                          <span className={`text-[10px] block font-mono ${textMuted}`}>
                            Target Pitch: {settings.voiceMatchProfile.expectedPitchHz} Hz · Hotword: "{settings.voiceMatchProfile.wakePhrase}"
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Live Test Button */}
                        <button
                          type="button"
                          onClick={handleTestLiveVoiceMatch}
                          disabled={isTestingVoiceMatchLive}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-mono transition-all cursor-pointer"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>{isTestingVoiceMatchLive ? 'Listening...' : 'Test Pitch Range'}</span>
                        </button>

                        {/* Retrain Button */}
                        <button
                          type="button"
                          onClick={handleStartVoiceMatchSetup}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl liquid-circle-btn text-xs cursor-pointer ${textSecondary}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retrain</span>
                        </button>
                      </div>
                    </div>

                    {/* Test Result Card */}
                    {isTestingVoiceMatchLive && (
                      <div className="p-3 rounded-xl liquid-glass border border-cyan-500 animate-pulse text-center">
                        <span className={`text-xs font-mono font-bold ${accentText}`}>
                          🎙️ Mic is listening... Abhi boliye: "{settings.wakeWord || 'Hey Jarvis'}"
                        </span>
                      </div>
                    )}

                    {voiceMatchTestResult && !isTestingVoiceMatchLive && (
                      <div
                        className={`p-3 rounded-xl border text-xs font-mono ${
                          voiceMatchTestResult.verified
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                            : 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold">
                            {voiceMatchTestResult.verified
                              ? '✓ PITCH RANGE SIMILAR (EXPERIMENTAL)'
                              : '✗ PITCH RANGE NOT MATCHED'}
                          </span>
                          <span className="font-bold">
                            Match Score: {Math.round(voiceMatchTestResult.score * 100)}%
                          </span>
                        </div>
                        <p className="text-[11px] opacity-90">{voiceMatchTestResult.reason}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Not enrolled yet */
                  <div className="mt-4 p-4 rounded-2xl liquid-glass-subtle border border-dashed border-cyan-400/50 space-y-3">
                    <div>
                      <span className={`text-xs font-bold block mb-1 ${accentText}`}>
                        Voice Pitch Profile (Experimental)
                      </span>
                      <p className={`text-[11px] ${textSecondary}`}>
                        Niche button se do real microphone samples record karein. JARVIS pitch range compare karega, lekin pitch se kisi vyakti ki pakki pehchan ya biometric security prove nahi hoti.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleStartVoiceMatchSetup}
                      className="w-full py-2.5 rounded-xl liquid-send-btn text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      <Fingerprint className="w-4 h-4" />
                      <span>Save Pitch Profile (Experimental)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'accessibility' && (
            <div className="space-y-4">
              <div className="liquid-glass rounded-3xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className={`font-bold ${textPrimary}`}>Android Accessibility Service</h3>
                    <p className={`text-[11px] ${textMuted}`}>
                      Enables deep UI screen element traversal, click injection, and auto typing
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.accessibilityServiceEnabled}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        accessibilityServiceEnabled: e.target.checked,
                      })
                    }
                    className="w-5 h-5 accent-cyan-500 cursor-pointer"
                  />
                </div>
                <div className={`text-[11px] liquid-glass-subtle p-3 rounded-2xl ${textSecondary}`}>
                  <span className="text-emerald-400 font-bold block mb-1">
                    ✓ NON-ROOT COMPLIANT
                  </span>
                  JARVIS operates strictly within standard Android APIs (Intents, Deep Links, and AccessibilityNodes). No root or dangerous system partition modifications required.
                </div>
              </div>

              <div className="liquid-glass rounded-3xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className={`font-bold ${textPrimary}`}>Holographic Sound Effects</h3>
                    <p className={`text-[11px] ${textMuted}`}>
                      Web Audio synthesized HUD chimes and reactor beeps
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.soundEffects}
                    onChange={(e) => {
                      soundEffects.setEnabled(e.target.checked);
                      onUpdateSettings({ ...settings, soundEffects: e.target.checked });
                    }}
                    className="w-5 h-5 accent-cyan-500 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'user' && (
            <div className="space-y-4">
              {/* Theme Settings Mode */}
              <div className="liquid-glass rounded-3xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className={`font-bold text-xs uppercase tracking-wider block ${textPrimary}`}>
                    Visual Theme (Day / Night / Mobile System)
                  </span>
                  <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-400 border border-cyan-400/40">
                    {themeMode === 'system' ? 'System Theme' : themeMode === 'dark' ? 'Night (Midnight Glass)' : 'Day (Daylight Glass)'}
                  </span>
                </div>
                <p className={`text-[11px] ${textSecondary}`}>
                  System theme mobile device ke setting ke hisaab se night me dark glass aur din me bright translucent glass dikhayega:
                </p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('confirm');
                      themeManager.setThemeMode('system');
                    }}
                    className={`p-2.5 rounded-2xl text-center cursor-pointer transition-all flex flex-col items-center gap-1 ${
                      themeMode === 'system'
                        ? 'liquid-send-btn text-white font-bold'
                        : `liquid-circle-btn ${textSecondary}`
                    }`}
                  >
                    <Monitor className="w-4 h-4" />
                    <span>System Auto</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('confirm');
                      themeManager.setThemeMode('dark');
                    }}
                    className={`p-2.5 rounded-2xl text-center cursor-pointer transition-all flex flex-col items-center gap-1 ${
                      themeMode === 'dark'
                        ? 'liquid-send-btn text-white font-bold'
                        : `liquid-circle-btn ${textSecondary}`
                    }`}
                  >
                    <Moon className="w-4 h-4" />
                    <span>Midnight Glass</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('confirm');
                      themeManager.setThemeMode('light');
                    }}
                    className={`p-2.5 rounded-2xl text-center cursor-pointer transition-all flex flex-col items-center gap-1 ${
                      themeMode === 'light'
                        ? 'liquid-send-btn text-white font-bold'
                        : `liquid-circle-btn ${textSecondary}`
                    }`}
                  >
                    <Sun className="w-4 h-4" />
                    <span>Daylight Glass</span>
                  </button>
                </div>
              </div>

              <div className="liquid-glass rounded-3xl p-4 space-y-3">
                <span className={`font-bold text-xs uppercase tracking-wider block ${textPrimary}`}>
                  User Identification
                </span>
                <div className="space-y-1">
                  <label className={`text-[11px] ${textMuted}`}>Address User As:</label>
                  <input
                    type="text"
                    value={settings.userName}
                    onChange={(e) => onUpdateSettings({ ...settings, userName: e.target.value })}
                    className={`w-full liquid-glass-subtle rounded-xl p-2.5 text-xs focus:outline-none focus:border-cyan-400 ${textPrimary}`}
                    placeholder="e.g. Boss, Sir, Your Name"
                  />
                </div>
              </div>

              <div className="liquid-glass rounded-3xl p-4 space-y-3">
                <span className={`font-bold text-xs uppercase tracking-wider block ${textPrimary}`}>
                  Language Processing Mode
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {[
                    { id: 'en-IN', label: 'Hinglish & Indian English (Recommended)' },
                    { id: 'hi-IN', label: 'Hindi (हिंदी)' },
                    { id: 'en-US', label: 'English (US)' },
                    { id: 'auto', label: 'Automatic Detection' },
                  ].map((lang) => (
                    <button
                      key={lang.id}
                      onClick={() =>
                        onUpdateSettings({ ...settings, preferredLanguage: lang.id as any })
                      }
                      className={`p-2.5 rounded-2xl text-left cursor-pointer transition-all ${
                        settings.preferredLanguage === lang.id
                          ? 'liquid-send-btn text-white font-bold'
                          : `liquid-circle-btn ${textSecondary}`
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Developer Contact, Help & Support */}
              <div className="liquid-glass rounded-3xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className={`font-bold text-xs uppercase tracking-wider block ${textPrimary}`}>
                    Contact, Help & Support
                  </span>
                  <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-400 border border-cyan-400/40">
                    DEVELOPER
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl liquid-glass-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className={`text-[11px] block ${textMuted}`}>Developer Support Email:</span>
                    <a
                      href="mailto:mohitgurjar988729@gmail.com?subject=JARVIS%20AI%20Support"
                      className={`text-xs font-bold font-mono break-all ${accentText}`}
                    >
                      mohitgurjar988729@gmail.com
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText('mohitgurjar988729@gmail.com');
                        soundEffects.play('confirm');
                      }}
                      className={`px-3 py-1.5 rounded-xl liquid-circle-btn text-[11px] font-semibold cursor-pointer ${textPrimary}`}
                    >
                      Copy Email
                    </button>
                    <a
                      href="mailto:mohitgurjar988729@gmail.com?subject=JARVIS%20AI%20Support"
                      className="px-3 py-1.5 rounded-xl liquid-send-btn text-[11px] font-semibold text-white transition-colors cursor-pointer no-underline"
                    >
                      Email Me
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'memory' && (
            <div className="space-y-5 font-sans">
              {/* Section 1: Personal Memory Manager */}
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/15">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-400 shrink-0">
                      <Brain className="w-5 h-5" />
                    </div>
                    <div>
                      <span className={`font-bold text-sm block ${textPrimary}`}>
                        Personal Memory Manager (User Controlled)
                      </span>
                      <span className={`text-[11px] block mt-0.5 ${textSecondary}`}>
                        JARVIS केवल तभी आपकी जानकारी याद रखता है जब यह टॉगल ON हो। आप किसी भी मेमोरी को यहाँ देख या डिलीट कर सकते हैं।
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                    <span className={`text-[11px] font-semibold ${memoryEnabled ? 'text-emerald-400' : textMuted}`}>
                      {memoryEnabled ? 'Memory: ON' : 'Memory: OFF'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        personalMemoryManager.setMemoryEnabled(!memoryEnabled);
                      }}
                      className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                        memoryEnabled ? 'bg-emerald-500' : 'bg-slate-700/60 border border-white/15'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          memoryEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Add Memory Form */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newMemoryText}
                    onChange={(e) => setNewMemoryText(e.target.value)}
                    placeholder="e.g. Mera birthday 15 August ko hai / I prefer train window seats..."
                    className={`flex-1 liquid-glass-subtle rounded-xl px-3 py-2 text-xs focus:outline-none ${textPrimary}`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newMemoryText.trim()) return;
                      soundEffects.play('confirm');
                      personalMemoryManager.saveMemory(newMemoryText.trim(), 'personal', true);
                      setNewMemoryText('');
                    }}
                    className="px-4 py-2 rounded-xl liquid-send-btn text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Save Memory</span>
                  </button>
                </div>

                {/* Memories List */}
                {memories.length === 0 ? (
                  <div className={`p-3.5 rounded-2xl liquid-glass-subtle text-center text-xs ${textMuted}`}>
                    अभी कोई मेमोरी सेव नहीं है। चैट में बोलें: <em>"Jarvis याद रखना मेरी मीटिंग सोमवार को है"</em>।
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`text-[11px] font-bold uppercase ${textMuted}`}>
                        Saved Memories ({memories.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          personalMemoryManager.clearAllMemories();
                        }}
                        className="text-[11px] text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
                      >
                        Clear All Memories
                      </button>
                    </div>
                    {memories.map((mem) => (
                      <div
                        key={mem.id}
                        className="p-3 rounded-2xl liquid-glass-subtle flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className={`text-xs font-semibold ${textPrimary}`}>{mem.content}</p>
                          <span className={`text-[10px] font-mono ${textMuted}`}>
                            Category: {mem.category} · Updated: {new Date(mem.updatedAt).toLocaleDateString()}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            personalMemoryManager.deleteMemory(mem.id);
                          }}
                          className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer shrink-0"
                          title="Delete Memory"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 2: Reminder Manager & Android AlarmManager */}
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/15">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shrink-0">
                      <Bell className="w-5 h-5" />
                    </div>
                    <div>
                      <span className={`font-bold text-sm block ${textPrimary}`}>
                        Reminders & Android Alarm Notifications
                      </span>
                      <span className={`text-[11px] block mt-0.5 ${textSecondary}`}>
                        Android APK में <code>AlarmManager</code> + हाई-प्रायोरिटी नोटिफिकेशन और ब्राउज़र में इन-ऐप टाइमर का उपयोग करता है। डुप्लीकेट रिमाइंडर स्वतः रोके जाते हैं।
                      </span>
                    </div>
                  </div>
                  {typeof window !== 'undefined' && (window as any).JarvisAndroid?.openExactAlarmSettings && (
                    <button
                      type="button"
                      onClick={() => reminderManager.openExactAlarmSettings()}
                      className={`px-3 py-1.5 rounded-xl liquid-circle-btn text-[11px] font-semibold cursor-pointer shrink-0 ${accentText}`}
                    >
                      Exact Alarm Permission ↗
                    </button>
                  )}
                </div>

                {/* Quick Schedule Reminder */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={newReminderTitle}
                    onChange={(e) => setNewReminderTitle(e.target.value)}
                    placeholder="Reminder task (e.g. Dawai lena hai)"
                    className={`sm:col-span-2 liquid-glass-subtle rounded-xl px-3 py-2 text-xs focus:outline-none ${textPrimary}`}
                  />
                  <select
                    value={newReminderMinutes}
                    onChange={(e) => setNewReminderMinutes(Number(e.target.value))}
                    className={`liquid-glass-subtle rounded-xl px-3 py-2 text-xs focus:outline-none ${textPrimary}`}
                  >
                    <option value={1}>In 1 Minute</option>
                    <option value={5}>In 5 Minutes</option>
                    <option value={10}>In 10 Minutes</option>
                    <option value={30}>In 30 Minutes</option>
                    <option value={60}>In 1 Hour</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newReminderTitle.trim()) return;
                      soundEffects.play('confirm');
                      reminderManager.scheduleReminder(
                        newReminderTitle.trim(),
                        Date.now() + newReminderMinutes * 60_000
                      );
                      setNewReminderTitle('');
                    }}
                    className="px-4 py-2 rounded-xl liquid-send-btn text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Clock className="w-4 h-4" />
                    <span>Schedule</span>
                  </button>
                </div>

                {/* Reminders List */}
                {reminders.length === 0 ? (
                  <div className={`p-3.5 rounded-2xl liquid-glass-subtle text-center text-xs ${textMuted}`}>
                    अभी कोई रिमाइंडर सेट नहीं है। चैट में बोलें: <em>"Jarvis 10 minute baad pani peene ka reminder lagao"</em>।
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`text-[11px] font-bold uppercase ${textMuted}`}>
                        All Reminders ({reminders.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          reminderManager.clearCompletedReminders();
                        }}
                        className={`text-[11px] font-semibold cursor-pointer ${accentText}`}
                      >
                        Clear Completed/Cancelled
                      </button>
                    </div>
                    {reminders.map((rem) => (
                      <div
                        key={rem.id}
                        className="p-3 rounded-2xl liquid-glass-subtle flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-bold ${textPrimary}`}>{rem.title}</span>
                            <span
                              className={`text-[9px] font-mono px-2 py-0.5 rounded-full uppercase font-bold ${
                                rem.status === 'scheduled'
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  : rem.status === 'triggered'
                                    ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-400/30'
                                    : 'bg-slate-500/20 text-slate-400'
                              }`}
                            >
                              {rem.status}
                            </span>
                          </div>
                          <span className={`text-[10px] font-mono block mt-0.5 ${textMuted}`}>
                            Time: {reminderManager.formatReminderTime(rem.triggerAt)} ·{' '}
                            {rem.nativeScheduled ? 'Android AlarmManager' : 'In-App / Web Timer'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            reminderManager.deleteReminder(rem.id);
                          }}
                          className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer shrink-0"
                          title="Cancel & Delete Reminder"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 3: Truthful Offline vs Online Capabilities */}
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
                <span className={`font-bold text-xs uppercase tracking-wider block ${textPrimary}`}>
                  Offline vs Internet / AI API Capabilities
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                  <div className="p-3 rounded-2xl liquid-glass-subtle space-y-1.5">
                    <span className="font-bold text-emerald-400 block">
                      ✓ Works 100% Offline (No Internet Needed)
                    </span>
                    <ul className={`list-disc list-inside space-y-1 ${textSecondary}`}>
                      <li>App Launching (Installed Android Apps via PackageManager)</li>
                      <li>Flashlight Torch & System Volume Controls</li>
                      <li>Personal Memory (Save, View, Delete locally)</li>
                      <li>Scheduled Reminders & Native Android Alarms</li>
                      <li>Offline Cyberpunk Music Synthesizer & Local MP3s</li>
                      <li>Casual Greetings & Deterministic Device Commands</li>
                    </ul>
                  </div>
                  <div className="p-3 rounded-2xl liquid-glass-subtle space-y-1.5">
                    <span className={`font-bold block ${accentText}`}>
                      🌐 Requires Internet / Cloud API
                    </span>
                    <ul className={`list-disc list-inside space-y-1 ${textSecondary}`}>
                      <li>Open-ended AI Conversations & Vision Photo Analysis</li>
                      <li>Live Web Search & Price/Ticket Comparison</li>
                      <li>YouTube Video Stream & Instagram Profile Lookup</li>
                      <li>Gmail Inbox Check (Google OAuth 2.0)</li>
                      <li>WebView Cloud Speech Recognition & Neural Cloud TTS</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer (shrink-0 prevents squishing) */}
        <div
          className={`relative z-10 px-6 py-3.5 border-t liquid-glass-subtle flex items-center justify-between shrink-0 ${
            isDark ? 'border-white/12' : 'border-white/70'
          }`}
        >
          {activeTab !== 'menu' ? (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setActiveTab('menu');
              }}
              className={`px-4 py-2 rounded-xl liquid-circle-btn font-semibold text-xs cursor-pointer ${textPrimary}`}
            >
              ← All Settings
            </button>
          ) : (
            <span className={`text-xs ${textMuted}`}>6 Setting Categories</span>
          )}
          <button
            onClick={() => {
              soundEffects.play('confirm');
              onClose();
            }}
            className="px-5 py-2 rounded-xl liquid-send-btn text-white font-bold text-xs transition-all cursor-pointer"
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
};
