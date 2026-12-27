import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Mic,
  Square,
  Upload,
  Play,
  Trash2,
  ShieldCheck,
  Volume2,
  AlertTriangle,
  CheckCircle2,
  Server,
  Globe,
  Sparkles,
  Info,
  Download,
  Copy,
  HardDrive,
} from 'lucide-react';
import {
  ClonedVoiceData,
  CustomVoiceEngineType,
  JarvisSettings,
  VoiceLanguageOption,
} from '../types/jarvis';
import {
  detectSpeechLanguage,
  LOCAL_CLONE_SERVER_URL,
  OFFLINE_CLONE_PACK_PHRASES,
  pickBestReferenceSample,
  RECORDING_GUIDANCE_TIPS,
  SAMPLE_SCRIPTS,
  VOICE_CLONING_ENGINE_CATALOG,
  voiceCloneManager,
  VoiceSampleRecord,
} from '../modules/VoiceCloneManager';
import { voiceManager } from '../modules/VoiceManager';
import { soundEffects } from '../modules/SoundEffects';
import { useLiquidTheme } from '../utils/liquidGlass';

interface CustomVoiceStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: JarvisSettings;
  onUpdateSettings: (next: JarvisSettings) => void;
}

export const CustomVoiceStudioModal: React.FC<CustomVoiceStudioModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
}) => {
  const { isDark } = useLiquidTheme();
  const [samples, setSamples] = useState<VoiceSampleRecord[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [playingSampleId, setPlayingSampleId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [engineType, setEngineType] = useState<CustomVoiceEngineType>('acoustic_calibration');
  const [langPref, setLangPref] = useState<VoiceLanguageOption>('auto');
  const [serverUrl, setServerUrl] = useState('');
  const [serverStatus, setServerStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [probingServer, setProbingServer] = useState(false);
  const [previewText, setPreviewText] = useState(SAMPLE_SCRIPTS.hinglish);
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [scriptLang, setScriptLang] = useState<'hi' | 'hinglish' | 'en'>('hinglish');
  const [pitch, setPitch] = useState<number>(settings.clonedVoice?.calibratedPitch ?? 1.0);
  const [rate, setRate] = useState<number>(settings.clonedVoice?.calibratedRate ?? 1.0);
  const [activeTab, setActiveTab] = useState<'studio' | 'engines' | 'voices'>('studio');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [packStats, setPackStats] = useState<{ count: number; packCount: number; totalBytes: number }>({
    count: 0,
    packCount: 0,
    totalBytes: 0,
  });
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [packProgress, setPackProgress] = useState<{ done: number; total: number; phrase: string } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const packAbortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);

  const refreshPackStats = async () => {
    const stats = await voiceCloneManager.getOfflineClonePackStats();
    setPackStats(stats);
  };

  useEffect(() => {
    if (!isOpen) return;
    setConsentChecked(voiceCloneManager.getConsentState().confirmed);
    setEngineType(voiceCloneManager.getEnginePreference());
    setLangPref(voiceCloneManager.getLanguagePreference());
    setServerUrl(voiceCloneManager.getCloneServerUrl());
    setPitch(settings.clonedVoice?.calibratedPitch ?? 1.0);
    setRate(settings.clonedVoice?.calibratedRate ?? 1.0);
    void voiceCloneManager.listSamples().then(setSamples);
    void refreshPackStats();
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (packAbortRef.current) {
        packAbortRef.current.abort();
        packAbortRef.current = null;
      }
      voiceCloneManager.stopAudio();
    };
  }, [isOpen, settings.clonedVoice]);

  if (!isOpen) return null;

  const detectedLang = detectSpeechLanguage(previewText);
  const bestSample = pickBestReferenceSample(samples);

  const handleToggleConsent = (checked: boolean) => {
    setConsentChecked(checked);
    voiceCloneManager.setConsentConfirmed(checked);
    setErrorMsg(null);
  };

  const handleStartRecord = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!consentChecked) {
      setErrorMsg('Pehle neeche consent checkbox tick karein ki yeh aapki apni awaaz hai ya permission mili hai.');
      return;
    }
    try {
      await voiceCloneManager.startRecording((lvl) => setAudioLevel(lvl));
      setIsRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Microphone start nahi ho paya.');
    }
  };

  const handleStopRecord = async () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    setIsProcessing(true);
    try {
      const res = await voiceCloneManager.stopRecording();
      const rec: VoiceSampleRecord = {
        id: `sample_${Date.now()}`,
        label: `Voice Sample #${samples.length + 1}`,
        mimeType: res.blob.type || 'audio/webm',
        durationSec: res.durationSec,
        pitchHz: res.pitchHz,
        calibratedPitch: res.calibratedPitch,
        calibratedRate: res.calibratedRate,
        sizeBytes: res.blob.size,
        createdAt: Date.now(),
        source: 'microphone',
        avgRms: res.avgRms,
        qualityNote: res.qualityNote,
        audioDataUrl: res.audioUrl,
      };
      await voiceCloneManager.saveSample(rec);
      const updated = await voiceCloneManager.listSamples();
      setSamples(updated);
      setPitch(res.calibratedPitch);
      setRate(res.calibratedRate);
      setNoticeMsg(`Recorded ${res.durationSec}s sample (${res.pitchHz} Hz). ${res.qualityNote}`);
      soundEffects.play('confirm');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Recording save nahi ho saki.');
    } finally {
      setIsProcessing(false);
      setAudioLevel(0);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    if (!consentChecked) {
      setErrorMsg('Audio import karne se pehle permission consent confirm karein.');
      return;
    }
    setIsProcessing(true);
    try {
      const res = await voiceCloneManager.absorbAudioFile(file);
      const rec: VoiceSampleRecord = {
        id: `import_${Date.now()}`,
        label: file.name.slice(0, 32),
        mimeType: file.type || 'audio/mpeg',
        durationSec: res.durationSec,
        pitchHz: res.pitchHz,
        calibratedPitch: res.calibratedPitch,
        calibratedRate: res.calibratedRate,
        sizeBytes: file.size,
        createdAt: Date.now(),
        source: 'file_import',
        avgRms: res.avgRms,
        qualityNote: res.qualityNote,
        audioDataUrl: res.audioUrl,
      };
      await voiceCloneManager.saveSample(rec);
      const updated = await voiceCloneManager.listSamples();
      setSamples(updated);
      setPitch(res.calibratedPitch);
      setRate(res.calibratedRate);
      setNoticeMsg(`Imported "${file.name}" (${res.durationSec}s). ${res.qualityNote}`);
      soundEffects.play('confirm');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Audio import failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePlaySample = (s: VoiceSampleRecord) => {
    if (!s.audioDataUrl) return;
    if (playingSampleId === s.id) {
      voiceCloneManager.stopAudio();
      setPlayingSampleId(null);
      return;
    }
    setPlayingSampleId(s.id);
    voiceCloneManager.playAudio(s.audioDataUrl, () => setPlayingSampleId(null));
  };

  const handleDeleteSample = async (id: string) => {
    soundEffects.play('click');
    if (playingSampleId === id) {
      voiceCloneManager.stopAudio();
      setPlayingSampleId(null);
    }
    await voiceCloneManager.deleteSample(id);
    const updated = await voiceCloneManager.listSamples();
    setSamples(updated);
  };

  const handleTestCloneServer = async () => {
    const saved = voiceCloneManager.setCloneServerUrl(serverUrl);
    if (!saved.ok) {
      setServerStatus({ ok: false, message: saved.error || 'Invalid URL' });
      return;
    }
    setProbingServer(true);
    const res = await voiceCloneManager.probeCloneServer(serverUrl);
    setServerStatus(res);
    setProbingServer(false);
  };

  const handleSaveCustomVoiceProfile = () => {
    setErrorMsg(null);
    if (!consentChecked) {
      setErrorMsg('Custom voice profile save karne se pehle consent confirmation zaroori hai.');
      return;
    }
    const chosen = pickBestReferenceSample(samples) || samples[0];
    if (!chosen) {
      setErrorMsg('Pehle kam se kam 1 voice sample record ya import karein.');
      return;
    }
    if (engineType === 'neural_clone_server') {
      const check = voiceCloneManager.setCloneServerUrl(serverUrl);
      if (!serverUrl.trim()) {
        setErrorMsg('Neural Clone Server mode ke liye valid server URL daalein (e.g. http://127.0.0.1:8020), ya Acoustic Calibration fallback select karein.');
        return;
      }
      if (!check.ok) {
        setErrorMsg(check.error || 'Valid cloning server URL daalein.');
        return;
      }
    }
    voiceCloneManager.setEnginePreference(engineType);
    voiceCloneManager.setLanguagePreference(langPref);
    if (serverUrl.trim() && engineType !== 'neural_clone_server') {
      voiceCloneManager.setCloneServerUrl(serverUrl);
    }

    const newData: ClonedVoiceData = {
      calibratedPitch: pitch,
      calibratedRate: rate,
      recordedAt: Date.now(),
      pitchHz: chosen.pitchHz,
      sampleDurationSec: chosen.durationSec,
      isRealMic: chosen.source === 'microphone',
      engineType,
      consentConfirmed: true,
      consentConfirmedAt: voiceCloneManager.getConsentState().confirmedAt || Date.now(),
      sampleId: chosen.id,
      sampleCount: samples.length,
      languagePreference: langPref,
      cloneServerUrl: engineType === 'neural_clone_server' ? serverUrl.trim().replace(/\/+$/, '') : undefined,
      profileName: settings.userName || 'My Voice',
    };

    const profile = voiceCloneManager.createClonedVoiceProfile(settings.userName || 'User', newData);
    const others = (settings.customVoices || []).filter((v) => v.id !== 'cloned-user-voice');
    onUpdateSettings({
      ...settings,
      clonedVoice: newData,
      selectedVoiceId: profile.id,
      replyInUserVoiceEnabled: true,
      customVoices: [profile, ...others],
    });
    soundEffects.play('confirm');
    setNoticeMsg(
      engineType === 'neural_clone_server'
        ? 'Custom Voice saved with Zero-Shot Cloning Server enabled!'
        : 'Custom Voice saved as Pitch/Rate Acoustic Calibration (NOT neural cloning).'
    );
  };

  const handleSelectVoiceOption = (voiceId: string) => {
    soundEffects.play('confirm');
    voiceManager.setVoiceProfile(voiceId);
    onUpdateSettings({
      ...settings,
      selectedVoiceId: voiceId,
      replyInUserVoiceEnabled: voiceId === 'cloned-user-voice',
    });
  };

  const handleCopyServerCmd = async () => {
    const cmd = 'cd scripts/voice-clone-server && COQUI_TOS_AGREED=1 python server.py';
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
      setNoticeMsg('Server run command copy ho gaya. PC/local terminal mein chalayein (http://127.0.0.1:8020).');
    } catch {
      setNoticeMsg(`Command: ${cmd}`);
    }
  };

  const handleDownloadOfflinePack = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    const abortCtrl = new AbortController();
    packAbortRef.current = abortCtrl;
    setDownloadingPack(true);
    setPackProgress({ done: 0, total: OFFLINE_CLONE_PACK_PHRASES.length, phrase: 'Connecting to clone server...' });
    try {
      const res = await voiceCloneManager.downloadOfflineClonePack({
        serverUrlOverride: serverUrl.trim() || voiceCloneManager.getCloneServerUrl(),
        speed: rate,
        signal: abortCtrl.signal,
        onProgress: (done, total, currentPhrase) => {
          setPackProgress({ done, total, phrase: currentPhrase });
        },
      });
      await refreshPackStats();
      if (res.ok) {
        soundEffects.play('confirm');
        setNoticeMsg(
          `Offline Cloned Voice Pack ready! ${res.downloaded}/${OFFLINE_CLONE_PACK_PHRASES.length} clips aapki real cloned voice mein device par save ho gaye${res.failed > 0 ? ` (${res.failed} failed)` : ''}.`
        );
      } else {
        setErrorMsg(res.error || 'Offline clone pack download nahi ho saka.');
      }
    } finally {
      setDownloadingPack(false);
      setPackProgress(null);
      packAbortRef.current = null;
    }
  };

  const handleClearOfflinePack = async () => {
    soundEffects.play('click');
    await voiceCloneManager.clearOfflineCloneCache();
    await refreshPackStats();
    setNoticeMsg('Cached offline cloned voice clips delete ho gaye (aapke original voice samples safe hain).');
  };

  const handlePreviewVoice = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsTestingVoice(true);
    try {
      if (engineType === 'neural_clone_server' && consentChecked && samples.length > 0) {
        const res = await voiceCloneManager.synthesizeWithCloneServer({
          text: previewText,
          language: langPref,
          speed: rate,
          serverUrlOverride: serverUrl.trim() || voiceCloneManager.getCloneServerUrl(),
          useOfflineCache: true,
        });
        if (res.ok && res.audioBase64) {
          const url = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
          voiceCloneManager.playAudio(url, () => setIsTestingVoice(false));
          await refreshPackStats();
          setNoticeMsg(
            res.fromCache
              ? `Playing real cloned voice from Offline Cache (${res.engineName}).`
              : `Playing genuine cloned output from ${res.engineName} (lang: ${detectedLang}) — auto-cached for offline replay!`
          );
          return;
        }
        setErrorMsg(`Clone server unavailable (${res.error}). Fallback local TTS se preview nahi kiya gaya taaki fake cloning na lage.`);
        setIsTestingVoice(false);
        return;
      }
      // Honest acoustic calibration / system voice preview
      await voiceManager.speak(previewText);
      setNoticeMsg('Preview played via standard/calibrated voice engine (NOT cloned voice timbre).');
    } finally {
      setIsTestingVoice(false);
    }
  };

  const handlePermanentWipe = async () => {
    soundEffects.play('click');
    await voiceCloneManager.clearAllSamplesAndConsent();
    setSamples([]);
    setPackStats({ count: 0, packCount: 0, totalBytes: 0 });
    setConsentChecked(false);
    setConfirmWipe(false);
    const others = (settings.customVoices || []).filter((v) => v.id !== 'cloned-user-voice');
    onUpdateSettings({
      ...settings,
      clonedVoice: undefined,
      replyInUserVoiceEnabled: false,
      selectedVoiceId: settings.selectedVoiceId === 'cloned-user-voice' ? 'jarvis-default' : settings.selectedVoiceId,
      customVoices: others,
    });
    setNoticeMsg('All voice recordings, offline cached clips, consent records, and custom voice profile permanently deleted.');
  };

  const borderSubtle = isDark ? 'border-sky-400/16' : 'border-blue-100';
  const cardBg = isDark ? 'bg-[#0b1730]/85' : 'bg-blue-50/55';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 animate-fade-in backdrop-blur-sm ${
        isDark ? 'bg-[#020612]/80' : 'bg-slate-900/30'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Custom Voice Studio"
        className={`w-full sm:max-w-2xl h-[93dvh] sm:h-auto sm:max-h-[88vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom,0px)] shadow-[0_24px_72px_rgba(2,6,23,0.75)] ${
          isDark ? 'bg-[#060e20]/96 border-sky-400/18 text-slate-100' : 'bg-white border-blue-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className={`px-4 sm:px-5 h-14 border-b flex items-center justify-between shrink-0 ${borderSubtle}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 text-cyan-400 shrink-0" />
            <h2 className="text-[15px] font-semibold truncate">Custom Voice Studio</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              voiceCloneManager.stopAudio();
              onClose();
            }}
            className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-sky-400/10 text-slate-400 cursor-pointer"
            aria-label="Close Custom Voice Studio"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className={`px-4 pt-3 pb-2 border-b ${borderSubtle}`}>
          <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl border ${isDark ? 'bg-[#081326] border-sky-400/12' : 'bg-blue-50 border-blue-100'}`}>
            {(
              [
                { id: 'studio', label: 'Record & Clone' },
                { id: 'voices', label: 'Select Voice' },
                { id: 'engines', label: 'Engine Specs' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab(t.id);
                }}
                className={`min-h-[36px] rounded-lg text-xs font-medium cursor-pointer transition-all ${
                  activeTab === t.id
                    ? 'liquid-send-btn text-white'
                    : isDark
                    ? 'text-slate-400 hover:text-sky-200'
                    : 'text-slate-600 hover:text-blue-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/12 text-rose-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {noticeMsg && (
            <div className="p-3 rounded-xl border border-sky-400/30 bg-sky-500/12 text-sky-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {activeTab === 'studio' && (
            <>
              {/* Honest Transparency Banner */}
              <div className="p-3 rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-200 text-[11px] leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  <strong>Honest Cloning Notice:</strong> Pitch/speed adjustment ko voice cloning <strong>nahi</strong> kehte. Genuine zero-shot voice cloning ke liye Android 4 GB RAM kaafi nahi hoti — isliye neeche optional self-hosted open-source server (OpenVoice v2 / Chatterbox / XTTS-v2) ya Pitch/Rate Calibration fallback dono available hain.
                </span>
              </div>

              {/* Mandatory Consent Gate */}
              <label className={`rounded-2xl border p-3.5 flex items-start gap-3 cursor-pointer ${cardBg} ${consentChecked ? 'border-cyan-400/40' : 'border-amber-400/35'}`}>
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => handleToggleConsent(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-sky-400 shrink-0"
                />
                <div className="text-xs leading-relaxed">
                  <span className={`font-semibold block flex items-center gap-1.5 ${textPrimary}`}>
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                    Consent &amp; Authorization Required
                  </span>
                  <span className={textMuted}>
                    Main confirm karta/karti hoon ki yeh meri apni awaaz hai ya speaker ne mujhe explicitly permission di hai. Bina permission kisi aur ki awaaz imitate karna mana hai.
                  </span>
                </div>
              </label>

              {/* Recording Guidance & Sample Script */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg} ${borderSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`text-xs font-semibold uppercase tracking-wider text-sky-300`}>
                    Recording Guidance &amp; Script
                  </h3>
                  <div className="flex gap-1">
                    {(['hi', 'hinglish', 'en'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => {
                          setScriptLang(l);
                          setPreviewText(SAMPLE_SCRIPTS[l]);
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-medium cursor-pointer ${
                          scriptLang === l ? 'bg-sky-500/25 text-sky-200 border border-sky-400/35' : textMuted
                        }`}
                      >
                        {l === 'hi' ? 'Hindi' : l === 'hinglish' ? 'Hinglish' : 'English'}
                      </button>
                    ))}
                  </div>
                </div>
                <p className={`p-2.5 rounded-xl border text-xs leading-relaxed ${isDark ? 'bg-[#071126] border-sky-400/12 text-slate-200' : 'bg-white border-blue-100 text-slate-700'}`}>
                  “{SAMPLE_SCRIPTS[scriptLang]}”
                </p>
                <ul className={`text-[11px] space-y-1 list-disc pl-4 ${textMuted}`}>
                  {RECORDING_GUIDANCE_TIPS.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>

              {/* Recorder & Import */}
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg} ${borderSubtle}`}>
                <div className="flex flex-wrap items-center gap-2">
                  {!isRecording ? (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void handleStartRecord()}
                      className="liquid-send-btn min-h-[42px] px-4 py-2 rounded-xl text-white text-xs font-medium flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Mic className="w-4 h-4" />
                      <span>{isProcessing ? 'Analyzing...' : 'Record My Voice'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleStopRecord()}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop ({recSeconds}s)</span>
                    </button>
                  )}

                  <label className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 cursor-pointer ${borderSubtle} hover:bg-sky-400/10`}>
                    <Upload className="w-4 h-4 text-sky-400" />
                    <span>Import Audio</span>
                    <input type="file" accept="audio/*" onChange={(e) => void handleFileImport(e)} className="hidden" />
                  </label>
                </div>

                {isRecording && (
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-75"
                        style={{ width: `${Math.min(100, Math.max(4, Math.round(audioLevel * 180)))}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-cyan-300">
                      Live mic level: {Math.round(audioLevel * 100)}% · Target: 6–15 seconds
                    </p>
                  </div>
                )}

                {/* Saved Samples Vault (IndexedDB) */}
                <div className="space-y-2 pt-1">
                  <div className={`text-[11px] font-medium ${textMuted}`}>
                    Saved On-Device Samples ({samples.length}) — stored privately in IndexedDB
                  </div>
                  {samples.length === 0 ? (
                    <p className={`text-xs ${textMuted}`}>No recordings yet.</p>
                  ) : (
                    samples.map((s) => (
                      <div
                        key={s.id}
                        className={`p-2.5 rounded-xl border flex flex-col gap-1.5 ${isDark ? 'bg-[#071126] border-sky-400/12' : 'bg-white border-blue-100'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-xs font-medium flex items-center gap-1.5 truncate">
                              <span className="truncate">{s.label}</span>
                              {bestSample?.id === s.id && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/35 text-cyan-300 shrink-0">
                                  Best Ref
                                </span>
                              )}
                            </span>
                            <span className={`text-[10px] ${textMuted}`}>
                              {s.durationSec}s · {s.pitchHz} Hz · {Math.max(1, Math.round(s.sizeBytes / 1024))} KB · {s.source === 'microphone' ? 'Mic' : 'Imported'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePlaySample(s)}
                              className="p-2 rounded-lg bg-sky-500/15 text-sky-300 cursor-pointer"
                              aria-label="Play sample"
                            >
                              {playingSampleId === s.id ? (
                                <Square className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSample(s.id)}
                              className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/12 cursor-pointer"
                              aria-label="Delete sample"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {s.qualityNote && (
                          <span className="text-[10px] text-sky-300/80">{s.qualityNote}</span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Engine Mode & Language */}
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg} ${borderSubtle}`}>
                <h3 className={`text-sm font-semibold ${textPrimary}`}>Synthesis Mode</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEngineType('acoustic_calibration');
                      voiceCloneManager.setEnginePreference('acoustic_calibration');
                    }}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      engineType === 'acoustic_calibration'
                        ? 'bg-sky-500/18 border-sky-400/50'
                        : `${borderSubtle} hover:bg-sky-400/6`
                    }`}
                  >
                    <div className="text-xs font-semibold">Pitch/Rate Calibration</div>
                    <div className={`text-[10px] mt-0.5 ${textMuted}`}>Local &amp; free. NOT neural cloning.</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEngineType('neural_clone_server');
                      voiceCloneManager.setEnginePreference('neural_clone_server');
                    }}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      engineType === 'neural_clone_server'
                        ? 'bg-sky-500/18 border-sky-400/50'
                        : `${borderSubtle} hover:bg-sky-400/6`
                    }`}
                  >
                    <div className="text-xs font-semibold">Zero-Shot Clone Server</div>
                    <div className={`text-[10px] mt-0.5 ${textMuted}`}>OpenVoice v2 / Chatterbox / XTTS-v2 HTTP.</div>
                  </button>
                </div>

                {engineType === 'neural_clone_server' && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                        placeholder="http://127.0.0.1:8020 ya https://your-clone-server.example"
                        className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs outline-none ${
                          isDark ? 'bg-[#071126] border-sky-400/20 text-slate-100' : 'bg-white border-blue-200 text-slate-900'
                        }`}
                      />
                      <button
                        type="button"
                        disabled={probingServer}
                        onClick={() => void handleTestCloneServer()}
                        className="min-h-[38px] px-3 rounded-xl bg-sky-500/20 text-sky-300 border border-sky-400/30 text-xs font-medium cursor-pointer"
                      >
                        <Server className="w-3.5 h-3.5 inline mr-1" />
                        {probingServer ? '...' : 'Test'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setServerUrl(LOCAL_CLONE_SERVER_URL);
                          voiceCloneManager.setCloneServerUrl(LOCAL_CLONE_SERVER_URL);
                          setServerStatus(null);
                        }}
                        className={`min-h-[30px] px-2.5 rounded-lg border text-[10px] font-medium cursor-pointer ${borderSubtle} hover:bg-sky-400/10 text-sky-300`}
                      >
                        Use Offline Local (127.0.0.1:8020)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyServerCmd()}
                        className={`min-h-[30px] px-2.5 rounded-lg border text-[10px] font-medium flex items-center gap-1 cursor-pointer ${borderSubtle} hover:bg-sky-400/10 ${textMuted}`}
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedCmd ? 'Copied!' : 'Copy Server Command'}</span>
                      </button>
                    </div>
                    <p className={`text-[10px] leading-relaxed ${textMuted}`}>
                      Local companion script included: <code>scripts/voice-clone-server/server.py</code> (Coqui XTTS-v2, CPML). Public server <code>https://</code> aur local/LAN <code>http://127.0.0.1</code> / <code>192.168.x.x</code> allowed hain.
                    </p>
                    {serverStatus && (
                      <p className={`text-[11px] ${serverStatus.ok ? 'text-cyan-400' : 'text-amber-300'}`}>
                        {serverStatus.message}
                      </p>
                    )}

                    {/* Offline Cloned Voice Pack */}
                    <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-[#071126]/90 border-sky-400/16' : 'bg-white border-blue-100'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                          Offline Cloned Voice Pack
                        </span>
                        <span className="text-[10px] text-cyan-300 tabular-nums">
                          {packStats.packCount}/{OFFLINE_CLONE_PACK_PHRASES.length} pack · {packStats.count} cached ({Math.max(0, Math.round(packStats.totalBytes / 1024))} KB)
                        </span>
                      </div>
                      <p className={`text-[10px] leading-relaxed ${textMuted}`}>
                        Apne connected clone server se core Hindi/Hinglish/English replies apni <strong>real cloned voice</strong> mein device par save karein — download ke baad yeh bina internet &amp; bina server ke 100% offline bajte hain. Har naya sentence jo aap sunte hain woh bhi auto-cache hota hai.
                      </p>
                      {downloadingPack && packProgress && (
                        <div className="space-y-1">
                          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all"
                              style={{
                                width: `${Math.round((packProgress.done / Math.max(1, packProgress.total)) * 100)}%`,
                              }}
                            />
                          </div>
                          <p className="text-[10px] text-cyan-300 truncate">
                            {packProgress.done}/{packProgress.total}: {packProgress.phrase}
                          </p>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {!downloadingPack ? (
                          <button
                            type="button"
                            onClick={() => void handleDownloadOfflinePack()}
                            className="min-h-[34px] px-3 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer hover:bg-sky-500/30"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download Offline Voice Pack</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => packAbortRef.current?.abort()}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-500/20 border border-rose-400/35 text-rose-200 text-[11px] font-medium cursor-pointer"
                          >
                            Cancel Download
                          </button>
                        )}
                        {packStats.count > 0 && !downloadingPack && (
                          <button
                            type="button"
                            onClick={() => void handleClearOfflinePack()}
                            className={`min-h-[34px] px-3 rounded-lg border text-[11px] cursor-pointer ${borderSubtle} text-slate-300 hover:bg-rose-500/10`}
                          >
                            Clear Cached Clips
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Language Selector */}
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Globe className="w-3.5 h-3.5 text-sky-400" />
                      Language
                    </span>
                    <span className={`text-[10px] ${textMuted}`}>Detected: {detectedLang.toUpperCase()}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'hi', label: 'Hindi' },
                        { id: 'hinglish', label: 'Hinglish' },
                        { id: 'en', label: 'English' },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          setLangPref(l.id);
                          voiceCloneManager.setLanguagePreference(l.id);
                        }}
                        className={`min-h-[34px] rounded-lg text-xs border cursor-pointer ${
                          langPref === l.id
                            ? 'bg-sky-500/20 border-sky-400/45 text-sky-200 font-medium'
                            : `${borderSubtle} ${textMuted}`
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                  <p className={`text-[10px] ${textMuted}`}>
                    Note: Hinglish mixed-script pronunciation depends on the cloning engine and has not been verified on a physical Vivo V2065 device.
                  </p>
                </div>

                {/* Pitch & Speed Sliders */}
                <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={textMuted}>Pitch</span>
                      <span className="tabular-nums">{pitch.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.7"
                      max="1.35"
                      step="0.02"
                      value={pitch}
                      onChange={(e) => setPitch(parseFloat(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={textMuted}>Speed</span>
                      <span className="tabular-nums">{rate.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.75"
                      max="1.3"
                      step="0.02"
                      value={rate}
                      onChange={(e) => setRate(parseFloat(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </div>
                </div>

                {/* Preview & Save Actions */}
                <div className="space-y-2 pt-2">
                  <input
                    type="text"
                    value={previewText}
                    onChange={(e) => setPreviewText(e.target.value)}
                    placeholder="Type text to preview..."
                    className={`w-full min-h-[38px] px-3 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-[#071126] border-sky-400/20 text-slate-100' : 'bg-white border-blue-200 text-slate-900'
                    }`}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleSaveCustomVoiceProfile}
                      className="liquid-send-btn flex-1 min-h-[40px] px-4 rounded-xl text-white text-xs font-medium cursor-pointer"
                    >
                      Save Custom Voice Profile
                    </button>
                    <button
                      type="button"
                      disabled={isTestingVoice}
                      onClick={() => void handlePreviewVoice()}
                      className="min-h-[40px] px-4 rounded-xl border border-sky-400/30 bg-sky-500/12 text-sky-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{isTestingVoice ? 'Playing...' : 'Preview'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Permanent Delete */}
              <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${cardBg} ${borderSubtle}`}>
                <div className="text-xs">
                  <span className="font-semibold block">Permanent Voice Data Wipe</span>
                  <span className={textMuted}>Deletes all samples, consent record &amp; custom profile.</span>
                </div>
                {!confirmWipe ? (
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(true)}
                    className="min-h-[36px] px-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs cursor-pointer shrink-0"
                  >
                    Delete All
                  </button>
                ) : (
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handlePermanentWipe()}
                      className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(false)}
                      className={`min-h-[36px] px-2.5 rounded-xl border text-xs cursor-pointer ${borderSubtle}`}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'voices' && (
            <div className="space-y-3">
              {[
                {
                  id: 'jarvis-default',
                  title: 'Default Jarvis Male Voice',
                  desc: 'Original calm, confident male assistant voice (Gemini Neural online / local fallback).',
                  badge: 'Primary',
                },
                {
                  id: 'friday-cyber',
                  title: 'Friday Female Voice',
                  desc: 'Expressive natural female companion voice with Hindi/Hinglish/English support.',
                  badge: 'Companion',
                },
                {
                  id: 'cloned-user-voice',
                  title: 'My Custom Voice',
                  desc: settings.clonedVoice
                    ? settings.clonedVoice.engineType === 'neural_clone_server'
                      ? `Zero-shot server clone (${settings.clonedVoice.cloneServerUrl})`
                      : `Acoustic Pitch/Rate calibration only (${settings.clonedVoice.pitchHz || 122} Hz) — NOT neural cloning`
                    : 'Not configured yet — record your voice in the Record & Clone tab.',
                  badge: settings.clonedVoice?.engineType === 'neural_clone_server' ? 'Clone Server' : 'Calibrated',
                },
              ].map((opt) => {
                const selected = settings.selectedVoiceId === opt.id;
                const disabled = opt.id === 'cloned-user-voice' && !settings.clonedVoice;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectVoiceOption(opt.id)}
                    className={`w-full p-4 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-sky-500/18 border-sky-400/50 shadow-[0_0_20px_rgba(56,189,248,0.16)]'
                        : `${cardBg} ${borderSubtle} hover:border-sky-400/30`
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{opt.title}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300">
                        {selected ? 'Active' : opt.badge}
                      </span>
                    </div>
                    <p className={`text-xs mt-1 leading-relaxed ${textMuted}`}>{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'engines' && (
            <div className="space-y-3">
              <p className={`text-xs leading-relaxed ${textMuted}`}>
                Verified open-source voice cloning &amp; local TTS candidates evaluated for Android 12 (4 GB RAM):
              </p>
              {VOICE_CLONING_ENGINE_CATALOG.map((eng) => (
                <div key={eng.id} className={`rounded-2xl border p-4 space-y-1.5 ${cardBg} ${borderSubtle}`}>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-semibold">{eng.name}</h4>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 border ${
                        eng.commercialAllowed
                          ? 'bg-cyan-500/15 border-cyan-400/30 text-cyan-300'
                          : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                      }`}
                    >
                      {eng.commercialAllowed ? 'Commercial OK' : 'Non-Commercial'}
                    </span>
                  </div>
                  <p className={`text-[11px] ${textMuted}`}>{eng.summary}</p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] pt-1">
                    <span><strong>Size:</strong> {eng.modelSize}</span>
                    <span><strong>RAM:</strong> {eng.ramRequirement}</span>
                    <span><strong>Android Local:</strong> {eng.androidOnDevice ? 'Yes' : 'No (Server)'}</span>
                    <span><strong>Offline:</strong> {eng.offlineCapable ? 'Yes' : 'No'}</span>
                  </div>
                  <p className="text-[11px] text-sky-300/85 pt-0.5">
                    <strong>Hindi:</strong> {eng.hindiSupport} · <strong>English:</strong> {eng.englishSupport}
                  </p>
                  <p className="text-[10px] text-amber-300/85">
                    <strong>Hinglish note:</strong> {eng.hinglishLimitation}
                  </p>
                  <p className={`text-[10px] ${textMuted}`}>
                    <strong>License:</strong> {eng.license}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
