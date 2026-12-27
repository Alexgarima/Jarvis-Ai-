import React, { useEffect, useState } from 'react';
import {
  X,
  Wifi,
  WifiOff,
  RefreshCw,
  Cpu,
  HardDrive,
  Download,
  Trash2,
  Shield,
  CheckCircle2,
  AlertTriangle,
  StickyNote,
  Plus,
  Server,
  Lock,
} from 'lucide-react';
import {
  DeviceResourceInfo,
  LocalModelRuntimeState,
  offlineAIManager,
  OfflineModeSnapshot,
  OfflineNote,
} from '../modules/OfflineAIManager';
import { OfflineModePreference } from '../types/jarvis';
import { soundEffects } from '../modules/SoundEffects';
import { useLiquidTheme } from '../utils/liquidGlass';

interface OfflineModeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const OfflineModeModal: React.FC<OfflineModeModalProps> = ({
  isOpen,
  onClose,
  onNotify,
}) => {
  const { isDark } = useLiquidTheme();
  const [snap, setSnap] = useState<OfflineModeSnapshot>(() => offlineAIManager.getSnapshot());
  const [resources, setResources] = useState<DeviceResourceInfo | null>(null);
  const [notes, setNotes] = useState<OfflineNote[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [llmUrlInput, setLlmUrlInput] = useState(snap.localLlmUrl);
  const [llmStatus, setLlmStatus] = useState<{ ok?: boolean; msg: string } | null>(null);
  const [probingLlm, setProbingLlm] = useState(false);
  const [downloadUrls, setDownloadUrls] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const m of offlineAIManager.getModelCatalog()) {
      if (m.defaultDownloadUrl) init[m.id] = m.defaultDownloadUrl;
    }
    return init;
  });
  const [modelStates, setModelStates] = useState<Record<string, LocalModelRuntimeState>>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [activeTab, setActiveTab] = useState<'mode' | 'models' | 'notes'>('mode');

  const refreshModelStates = () => {
    const map: Record<string, LocalModelRuntimeState> = {};
    for (const m of offlineAIManager.getModelCatalog()) {
      map[m.id] = offlineAIManager.getModelState(m.id);
    }
    setModelStates(map);
  };

  useEffect(() => {
    if (!isOpen) return;
    const unsub = offlineAIManager.subscribe((next) => {
      setSnap(next);
      refreshModelStates();
    });
    setDownloadUrls((prev) => {
      const next = { ...prev };
      for (const m of offlineAIManager.getModelCatalog()) {
        if (!next[m.id] && m.defaultDownloadUrl) next[m.id] = m.defaultDownloadUrl;
      }
      return next;
    });
    setNotes(offlineAIManager.getNotes());
    setLlmUrlInput(offlineAIManager.getSnapshot().localLlmUrl);
    refreshModelStates();
    void offlineAIManager.getDeviceResourceInfo().then(setResources);
    return unsub;
  }, [isOpen]);

  if (!isOpen) return null;

  const catalog = offlineAIManager.getModelCatalog();

  const handleModeChange = (pref: OfflineModePreference) => {
    soundEffects.play('confirm');
    offlineAIManager.setModePreference(pref);
    const label =
      pref === 'auto'
        ? 'Auto mode active — internet status ke mutabik switch hoga.'
        : pref === 'offline'
        ? 'Offline Mode locked — sirf on-device engine chalega.'
        : 'Online-preferred mode active — network available hone par Gemini chalega.';
    setActionNotice(label);
    onNotify?.(label);
  };

  const handleSaveAndTestLlm = async () => {
    soundEffects.play('click');
    const saved = offlineAIManager.setLocalLlmUrl(llmUrlInput);
    if (!saved.ok) {
      setLlmStatus({ ok: false, msg: saved.error || 'Invalid URL' });
      return;
    }
    if (!llmUrlInput.trim()) {
      setLlmStatus({ ok: false, msg: 'Local LLM server URL removed. Built-in Offline Engine active.' });
      return;
    }
    setProbingLlm(true);
    const res = await offlineAIManager.probeLocalLlm();
    setLlmStatus({ ok: res.ok, msg: res.message });
    setProbingLlm(false);
  };

  const handleDownloadModel = async (modelId: string) => {
    soundEffects.play('click');
    const spec = catalog.find((m) => m.id === modelId);
    const url = (downloadUrls[modelId] || spec?.defaultDownloadUrl || '').trim();
    if (!url) {
      setActionNotice('Is model ki real HTTPS download URL (.gguf / .task) paste karein.');
      return;
    }
    setActionNotice(null);
    const res = await offlineAIManager.downloadModelWeights(modelId, url, (st) => {
      setModelStates((prev) => ({ ...prev, [modelId]: st }));
    });
    if (res.ok) {
      soundEffects.play('confirm');
      setActionNotice('Model weights locally saved to device storage (IndexedDB).');
    } else if (res.error) {
      setActionNotice(res.error);
    }
  };

  const handleCopyTermuxCmd = () => {
    soundEffects.play('confirm');
    const cmd = 'llama-server -hf Qwen/Qwen2.5-0.5B-Instruct-GGUF:Q4_K_M --host 127.0.0.1 --port 8080 -c 1024';
    try {
      void navigator.clipboard?.writeText(cmd);
      setActionNotice('Termux command copy ho gaya! Run karke upar http://127.0.0.1:8080 Test karein.');
    } catch {
      setActionNotice(cmd);
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    soundEffects.play('click');
    await offlineAIManager.deleteModelWeights(modelId);
    refreshModelStates();
    void offlineAIManager.getDeviceResourceInfo().then(setResources);
    setActionNotice('Downloaded model file deleted from device.');
  };

  const handleAddNote = () => {
    if (!noteInput.trim()) return;
    soundEffects.play('confirm');
    offlineAIManager.addNote(noteInput);
    setNoteInput('');
    setNotes(offlineAIManager.getNotes());
  };

  const handleDeleteNote = (id: string) => {
    soundEffects.play('click');
    offlineAIManager.deleteNote(id);
    setNotes(offlineAIManager.getNotes());
  };

  const handleClearAllOffline = async () => {
    soundEffects.play('click');
    await offlineAIManager.clearAllOfflineData();
    setNotes([]);
    setConfirmClear(false);
    refreshModelStates();
    void offlineAIManager.getDeviceResourceInfo().then(setResources);
    setActionNotice('Local offline notes, offline chat logs, aur downloaded model weights delete kar diye gaye.');
  };

  const borderSubtle = isDark ? 'border-sky-400/16' : 'border-blue-100';
  const cardBg = isDark ? 'bg-[#0b1730]/85' : 'bg-blue-50/55';
  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  const badgeClass =
    snap.connectionState === 'switching'
      ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
      : snap.effectiveOffline
      ? 'bg-slate-700/60 border-slate-500/40 text-slate-200'
      : 'bg-sky-500/15 border-sky-400/35 text-sky-300';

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
        aria-label="Offline AI & Local Model Manager"
        className={`w-full sm:max-w-xl h-[92dvh] sm:h-auto sm:max-h-[88vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom,0px)] shadow-[0_24px_72px_rgba(2,6,23,0.75)] ${
          isDark ? 'bg-[#060e20]/96 border-sky-400/18 text-slate-100' : 'bg-white border-blue-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className={`px-4 sm:px-5 h-14 border-b flex items-center justify-between gap-2 shrink-0 ${borderSubtle}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-5 h-5 text-sky-400 shrink-0" />
            <h2 className="text-[15px] font-semibold truncate">Offline AI &amp; Model Manager</h2>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${badgeClass}`}>
              {snap.connectionState === 'switching' ? (
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              ) : snap.effectiveOffline ? (
                <WifiOff className="w-2.5 h-2.5" />
              ) : (
                <Wifi className="w-2.5 h-2.5" />
              )}
              <span className="capitalize">{snap.connectionState}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-sky-400/10 text-slate-400 cursor-pointer"
            aria-label="Close Offline AI Manager"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className={`px-4 pt-3 pb-2 border-b ${borderSubtle}`}>
          <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl border ${isDark ? 'bg-[#081326] border-sky-400/12' : 'bg-blue-50 border-blue-100'}`}>
            {(
              [
                { id: 'mode', label: 'Mode & Privacy' },
                { id: 'models', label: 'Local Models' },
                { id: 'notes', label: `Notes (${notes.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab(t.id);
                }}
                className={`min-h-[36px] rounded-lg text-xs font-medium transition-all cursor-pointer ${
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
          {actionNotice && (
            <div className="p-3 rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-200 text-xs leading-relaxed">
              {actionNotice}
            </div>
          )}

          {activeTab === 'mode' && (
            <>
              {/* AI Mode Selector */}
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg} ${borderSubtle}`}>
                <div>
                  <h3 className={`text-sm font-semibold ${textPrimary}`}>AI Connection Mode</h3>
                  <p className={`text-xs mt-0.5 ${textMuted}`}>
                    Auto mode internet band hote hi offline engine par switch ho jata hai aur wapas aane par online mode mein lautta hai.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'auto', title: 'Auto', sub: 'Hybrid switch', icon: RefreshCw },
                      { id: 'online', title: 'Online', sub: 'Gemini AI', icon: Wifi },
                      { id: 'offline', title: 'Offline', sub: 'On-device only', icon: WifiOff },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = snap.preference === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleModeChange(opt.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-500/18 border-sky-400/50 shadow-[0_0_18px_rgba(56,189,248,0.18)]'
                            : isDark
                            ? 'bg-[#071126] border-sky-400/12 hover:border-sky-400/30'
                            : 'bg-white border-blue-100 hover:border-blue-300'
                        }`}
                      >
                        <Icon className={`w-4 h-4 mb-1.5 ${active ? 'text-cyan-400' : textMuted}`} />
                        <div className={`text-xs font-semibold ${textPrimary}`}>{opt.title}</div>
                        <div className={`text-[10px] ${textMuted}`}>{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>

                <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${borderSubtle}`}>
                  <span className={textMuted}>
                    Physical Network:{' '}
                    <strong className={snap.networkOnline ? 'text-cyan-400' : 'text-amber-400'}>
                      {snap.networkOnline ? 'Connected' : 'Disconnected'}
                    </strong>
                  </span>
                  <span className={textMuted}>
                    Active Engine:{' '}
                    <strong className={snap.effectiveOffline ? 'text-sky-300' : 'text-cyan-400'}>
                      {snap.effectiveOffline
                        ? snap.localLlmReachable
                          ? 'Local LLM (127.0.0.1)'
                          : 'Built-in Offline Engine'
                        : 'Online Gemini AI'}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Device Resource Telemetry */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg} ${borderSubtle}`}>
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-sky-400" />
                  <h3 className={`text-sm font-semibold ${textPrimary}`}>Device Compatibility (Android 12 / 4 GB)</h3>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-[#071126] border-sky-400/12' : 'bg-white border-blue-100'}`}>
                    <span className={`block text-[10px] ${textMuted}`}>Approx. RAM</span>
                    <span className="font-semibold">
                      {resources?.approxRamGB ? `${resources.approxRamGB} GB` : 'Unknown (WebView)'}
                    </span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-[#071126] border-sky-400/12' : 'bg-white border-blue-100'}`}>
                    <span className={`block text-[10px] ${textMuted}`}>Free App Storage</span>
                    <span className="font-semibold">
                      {resources?.storageFreeMB !== null && resources?.storageFreeMB !== undefined
                        ? `${resources.storageFreeMB} MB`
                        : 'Checking...'}
                    </span>
                  </div>
                </div>
                {resources?.isLowRam4GB && (
                  <div className="flex items-start gap-2 text-[11px] text-amber-300/90 pt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      4 GB RAM profile detected: Built-in engine (0 MB) ya Qwen2.5 0.5B Q4 (max 1024 ctx) recommended hai. Bade 1.5B+ models app ko kill kar sakte hain.
                    </span>
                  </div>
                )}
              </div>

              {/* Offline Capabilities vs Limitations */}
              <div className={`rounded-2xl border p-4 space-y-2 text-xs ${cardBg} ${borderSubtle}`}>
                <h3 className={`text-sm font-semibold ${textPrimary}`}>Offline Capabilities &amp; Honest Limits</h3>
                <ul className="space-y-1.5">
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" /><span>Date/time, safe math, GST, discount, sqrt, unit conversion (0 ms offline).</span></li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" /><span>Private on-device notes, reminders, local personal memory, offline music &amp; Android apps.</span></li>
                  <li className="flex items-start gap-2"><AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" /><span>Deep free-form AI chat offline requires a connected local <code>llama-server</code> (no cloud fallback used!).</span></li>
                </ul>
              </div>

              {/* Privacy & Clear Local Offline Data */}
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg} ${borderSubtle}`}>
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-sky-400" />
                  <h3 className={`text-sm font-semibold ${textPrimary}`}>Offline Privacy</h3>
                </div>
                <p className={`text-xs ${textMuted}`}>
                  Offline conversations aur notes sirf is device par store hote hain aur bina permission upload nahi kiye jaate.
                </p>
                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Local Offline AI Data</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleClearAllOffline()}
                      className="min-h-[38px] px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-medium cursor-pointer"
                    >
                      Confirm Delete All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className={`min-h-[38px] px-3.5 py-2 rounded-xl border text-xs cursor-pointer ${borderSubtle}`}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'models' && (
            <>
              {/* Real Local Loopback LLM Connector */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg} ${borderSubtle}`}>
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-cyan-400" />
                  <h3 className={`text-sm font-semibold ${textPrimary}`}>Local llama.cpp / Ollama Endpoint</h3>
                </div>
                <p className={`text-[11px] ${textMuted}`}>
                  Genuine offline LLM inference ke liye on-device Termux <code>llama-server</code> connect karein (strictly <code>127.0.0.1</code> / <code>localhost</code> only — cloud URLs blocked).
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={llmUrlInput}
                    onChange={(e) => setLlmUrlInput(e.target.value)}
                    placeholder="http://127.0.0.1:8080"
                    className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs outline-none ${
                      isDark
                        ? 'bg-[#071126] border-sky-400/20 text-slate-100 placeholder-slate-500 focus:border-sky-400'
                        : 'bg-white border-blue-200 text-slate-900'
                    }`}
                  />
                  <button
                    type="button"
                    disabled={probingLlm}
                    onClick={() => void handleSaveAndTestLlm()}
                    className="liquid-send-btn min-h-[38px] px-3.5 rounded-xl text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    {probingLlm ? 'Testing...' : 'Test'}
                  </button>
                </div>
                {llmStatus && (
                  <p className={`text-[11px] ${llmStatus.ok ? 'text-cyan-400' : 'text-amber-300'}`}>
                    {llmStatus.msg}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleCopyTermuxCmd}
                  className={`text-[11px] underline underline-offset-2 cursor-pointer ${isDark ? 'text-sky-300 hover:text-sky-200' : 'text-blue-700'}`}
                >
                  Copy Termux 1-line llama-server command (Qwen2.5 0.5B)
                </button>
              </div>

              {/* Model Catalog */}
              <div className="space-y-3">
                {catalog.map((model) => {
                  const st = modelStates[model.id] || offlineAIManager.getModelState(model.id);
                  const isSelected = snap.selectedModelId === model.id;
                  const isDownloading = st.status === 'downloading';
                  const isInstalled = st.status === 'installed' || st.status === 'builtin_ready';

                  return (
                    <div
                      key={model.id}
                      className={`rounded-2xl border p-4 space-y-2.5 ${
                        isSelected
                          ? 'bg-sky-500/12 border-sky-400/45'
                          : `${cardBg} ${borderSubtle}`
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className={`text-sm font-semibold ${textPrimary}`}>{model.name}</h4>
                            {isSelected && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/30">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                            {model.engine} · {model.sizeMB === 0 ? '0 MB' : `~${model.sizeMB} MB`} · RAM {model.minRamGB}–{model.recommendedRamGB} GB · {model.license}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 border ${
                            isInstalled
                              ? 'bg-cyan-500/15 border-cyan-400/30 text-cyan-300'
                              : isDownloading
                              ? 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                              : 'bg-slate-700/50 border-slate-500/30 text-slate-300'
                          }`}
                        >
                          {st.status === 'builtin_ready'
                            ? 'Built-in'
                            : st.status === 'installed'
                            ? 'Saved'
                            : st.status === 'downloading'
                            ? `${st.progressPercent}%`
                            : 'Not Installed'}
                        </span>
                      </div>

                      <p className={`text-xs leading-relaxed ${textMuted}`}>{model.description}</p>
                      <p className="text-[11px] text-sky-300/80 leading-snug">
                        Hindi: {model.hindiSupport} · English: {model.englishSupport} · Hinglish: {model.hinglishSupport}
                      </p>
                      <p className="text-[11px] text-amber-300/85 leading-snug">{model.compatibilityNote}</p>

                      {isDownloading && (
                        <div className="space-y-1">
                          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all"
                              style={{ width: `${st.progressPercent}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>
                              {Math.round(st.downloadedBytes / (1024 * 1024))} MB /{' '}
                              {Math.round(st.totalBytes / (1024 * 1024))} MB
                            </span>
                            <button
                              type="button"
                              onClick={() => offlineAIManager.cancelModelDownload(model.id)}
                              className="text-rose-400 underline cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {model.id !== 'builtin-engine' && !isInstalled && !isDownloading && (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="url"
                              value={downloadUrls[model.id] ?? model.defaultDownloadUrl ?? ''}
                              onChange={(e) =>
                                setDownloadUrls((prev) => ({ ...prev, [model.id]: e.target.value }))
                              }
                              placeholder="Paste HTTPS .gguf / .task URL to download"
                              className={`flex-1 min-h-[36px] px-3 rounded-lg border text-[11px] outline-none ${
                                isDark
                                  ? 'bg-[#071126] border-sky-400/18 text-slate-100 placeholder-slate-500'
                                  : 'bg-white border-blue-200 text-slate-900'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => void handleDownloadModel(model.id)}
                              className="liquid-send-btn min-h-[36px] px-3 rounded-lg text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                          </div>
                          {(downloadUrls[model.id] || model.defaultDownloadUrl) && (
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className={textMuted}>
                                Verified Hugging Face direct link pre-filled
                              </span>
                              <a
                                href={offlineAIManager.normalizeModelDownloadUrl(
                                  downloadUrls[model.id] || model.defaultDownloadUrl || ''
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sky-300 hover:text-sky-200 underline underline-offset-2 shrink-0"
                              >
                                Direct Download
                              </a>
                            </div>
                          )}
                          {st.status === 'error' && st.errorMessage && (
                            <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-lg px-2.5 py-2 leading-snug">
                              {st.errorMessage}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        {!isSelected && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('confirm');
                              offlineAIManager.setSelectedModel(model.id);
                            }}
                            className={`min-h-[34px] px-3 rounded-lg border text-xs font-medium cursor-pointer ${borderSubtle} hover:bg-sky-400/10`}
                          >
                            Select
                          </button>
                        )}
                        {model.id !== 'builtin-engine' && st.status === 'installed' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteModel(model.id)}
                            className="min-h-[34px] px-3 rounded-lg text-rose-400 hover:bg-rose-500/10 text-xs font-medium flex items-center gap-1 cursor-pointer ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Weights</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className={`rounded-xl border p-3 flex items-start gap-2 text-[11px] ${borderSubtle} ${textMuted}`}>
                <Shield className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  JARVIS kabhi bhi bade AI model ko automatically download nahi karta. Koi bhi file download karne se pehle free storage check hota hai.
                </span>
              </div>
            </>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddNote();
                  }}
                  placeholder="Save a private offline note..."
                  className={`flex-1 min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm outline-none ${
                    isDark
                      ? 'bg-[#071126] border-sky-400/20 text-slate-100 placeholder-slate-500 focus:border-sky-400'
                      : 'bg-white border-blue-200 text-slate-900'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleAddNote}
                  className="liquid-send-btn min-h-[42px] px-3.5 rounded-xl text-white text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Save</span>
                </button>
              </div>

              {notes.length === 0 ? (
                <div className={`py-10 text-center text-xs ${textMuted}`}>
                  <StickyNote className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p>No offline notes yet. Voice command se bhi save kar sakte hain: “Note karo ...”</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {notes.map((n) => (
                    <div
                      key={n.id}
                      className={`p-3 rounded-xl border flex items-start justify-between gap-3 ${cardBg} ${borderSubtle}`}
                    >
                      <div className="min-w-0">
                        <p className={`text-xs sm:text-sm leading-relaxed break-words ${textPrimary}`}>{n.text}</p>
                        <span className={`text-[10px] ${textMuted}`}>
                          {new Date(n.createdAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/12 cursor-pointer shrink-0"
                        aria-label="Delete note"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
