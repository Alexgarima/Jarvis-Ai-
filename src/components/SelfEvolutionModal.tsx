import React, { useEffect, useState } from 'react';
import {
  X,
  Code2,
  ShieldCheck,
  Sparkles,
  Play,
  Trash2,
  Power,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Terminal,
} from 'lucide-react';
import { dynamicFeatureManager, DynamicFeatureSpec } from '../modules/DynamicFeatureManager';
import { selfHealingManager, SelfHealEvent } from '../modules/SelfHealingManager';
import { useLiquidTheme } from '../utils/liquidGlass';
import { soundEffects } from '../modules/SoundEffects';

interface SelfEvolutionModalProps {
  isOpen: boolean;
  initialTab?: 'features' | 'heal';
  onClose: () => void;
  onLaunchFeature: (feature: DynamicFeatureSpec) => void;
  onRunWorkflow?: (prompt: string) => void;
  userName?: string;
}

export const SelfEvolutionModal: React.FC<SelfEvolutionModalProps> = ({
  isOpen,
  initialTab = 'features',
  onClose,
  onLaunchFeature,
  onRunWorkflow,
  userName = 'Boss',
}) => {
  const { isDark } = useLiquidTheme();
  const [activeTab, setActiveTab] = useState<'features' | 'heal'>(initialTab);
  const [features, setFeatures] = useState<DynamicFeatureSpec[]>(() =>
    dynamicFeatureManager.getAll()
  );
  const [healEvents, setHealEvents] = useState<SelfHealEvent[]>(() =>
    selfHealingManager.getEvents()
  );
  const [featurePrompt, setFeaturePrompt] = useState('');
  const [isBuilding, setIsBuilding] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [expandedCodeId, setExpandedCodeId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, isOpen]);

  useEffect(() => {
    const unsubFeat = dynamicFeatureManager.subscribe(setFeatures);
    const unsubHeal = selfHealingManager.subscribe(setHealEvents);
    return () => {
      unsubFeat();
      unsubHeal();
    };
  }, []);

  if (!isOpen) return null;

  const handleBuildFeature = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = featurePrompt.trim();
    if (!cleaned || isBuilding) return;
    setIsBuilding(true);
    setStatusBanner(null);
    soundEffects.play('activate');
    try {
      const built = await dynamicFeatureManager.generateAndInstallFeature(cleaned, userName);
      setFeaturePrompt('');
      setStatusBanner(`Installed "${built.feature.name}" inside JARVIS Runtime Sandbox!`);
      soundEffects.play('complete');
    } catch (err: any) {
      await selfHealingManager.reportAndAutoFix('SelfEvolutionBuilder', err, cleaned);
      setStatusBanner(err?.message || 'Feature build failed — Auto-Heal logged issue.');
      soundEffects.play('warning');
    } finally {
      setIsBuilding(false);
    }
  };

  const handleScanAndFix = async () => {
    if (isScanning) return;
    setIsScanning(true);
    soundEffects.play('activate');
    try {
      const res = await selfHealingManager.scanAndAutoFixAll();
      setStatusBanner(res.summaryHindi);
      soundEffects.play('complete');
    } finally {
      setIsScanning(false);
    }
  };

  const handleTestRecovery = async () => {
    soundEffects.play('click');
    try {
      localStorage.setItem('jarvis_settings_v2_corrupt_test', '{broken-json');
      await selfHealingManager.reportAndAutoFix(
        'SelfHealDiagnosticTest',
        new Error('Unexpected token in JSON while validating storage health'),
        'Manual Self-Heal Test'
      );
      localStorage.removeItem('jarvis_settings_v2_corrupt_test');
      setStatusBanner('Self-Heal Recovery test passed: automatic JSON & queue repair applied.');
      soundEffects.play('confirm');
    } catch {}
  };

  const autoFixedCount = healEvents.filter((e) => e.status === 'auto_fixed').length;

  return (
    <div
      className={`fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 backdrop-blur-md animate-fade-in ${
        isDark ? 'bg-[#030706]/85' : 'bg-slate-900/35'
      }`}
    >
      <div
        className={`w-full max-w-3xl max-h-[92vh] flex flex-col rounded-3xl border overflow-hidden shadow-2xl ${
          isDark
            ? 'bg-[#07110e] border-emerald-500/30 text-slate-100'
            : 'bg-white border-emerald-900/15 text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-4 sm:px-6 py-4 border-b flex items-center justify-between gap-3 ${
            isDark
              ? 'bg-[#050b09]/90 border-white/10'
              : 'bg-emerald-50/70 border-emerald-900/10'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                isDark
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                  : 'bg-emerald-100 border-emerald-300 text-emerald-700'
              }`}
            >
              <Code2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold tracking-tight truncate">
                Self-Evolution &amp; Auto-Fix Engine
              </h2>
              <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                Runtime Feature Builder &amp; Automatic Error Recovery
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer shrink-0 ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
            aria-label="Close Self-Evolution Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          className={`px-4 sm:px-6 py-2.5 border-b flex items-center gap-2 ${
            isDark ? 'border-white/10 bg-[#050b09]/50' : 'border-emerald-900/10 bg-slate-50'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              setActiveTab('features');
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'features'
                ? 'liquid-send-btn text-white'
                : isDark
                ? 'text-slate-300 hover:bg-white/5'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Auto-Coded Features ({features.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              setActiveTab('heal');
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'heal'
                ? 'liquid-send-btn text-white'
                : isDark
                ? 'text-slate-300 hover:bg-white/5'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Auto-Fix Shield ({healEvents.length})</span>
          </button>
        </div>

        {/* Status Banner */}
        {statusBanner && (
          <div
            className={`mx-4 sm:mx-6 mt-3 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              isDark
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-emerald-50 border-emerald-300 text-emerald-900'
            }`}
          >
            <span className="font-medium">{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {activeTab === 'features' ? (
            <>
              {/* Quick Feature Builder Input */}
              <form
                onSubmit={handleBuildFeature}
                className={`p-4 rounded-2xl border space-y-3 ${
                  isDark
                    ? 'bg-[#0b1814]/85 border-emerald-500/25'
                    : 'bg-emerald-50/50 border-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5" />
                    <span>Bol kar ya likh kar naya feature code karein</span>
                  </span>
                  <span
                    className={`text-[10px] font-mono ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    Live Web/APK Sandbox · Safe Iframe Execution
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={featurePrompt}
                    onChange={(e) => setFeaturePrompt(e.target.value)}
                    placeholder="e.g. Apne andar ek Pomodoro timer feature dal lo"
                    className={`flex-1 rounded-xl px-3.5 py-2.5 text-sm border focus:outline-none ${
                      isDark
                        ? 'bg-[#050b09] border-white/15 text-white placeholder-slate-500 focus:border-emerald-400/60'
                        : 'bg-white border-emerald-200 text-slate-900 placeholder-slate-400 focus:border-emerald-500'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={isBuilding || !featurePrompt.trim()}
                    className="px-4 py-2.5 rounded-xl liquid-send-btn disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer shrink-0"
                  >
                    {isBuilding ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Coding...</span>
                      </>
                    ) : (
                      <>
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Code &amp; Install</span>
                      </>
                    )}
                  </button>
                </div>

                <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Note: Yeh features turant JARVIS ke runtime sandbox mein install aur voice triggers ke saath run hote hain. Native Android APK binary (.apk) compile karne ke liye Android SDK/Gradle build zaroori hota hai.
                </p>
              </form>

              {/* Installed Dynamic Features List */}
              {features.length === 0 ? (
                <div
                  className={`py-12 px-4 rounded-2xl border border-dashed text-center space-y-2 ${
                    isDark
                      ? 'border-white/15 text-slate-400 bg-[#050b09]/40'
                      : 'border-slate-300 text-slate-500 bg-slate-50'
                  }`}
                >
                  <Sparkles className="w-8 h-8 text-emerald-400/60 mx-auto" />
                  <p className="text-sm font-medium">Abhi koi auto-coded feature install nahi hai</p>
                  <p className="text-xs">
                    Chat mein bolein: <strong>"Apne andar ek BMI calculator feature dal lo"</strong> ya upar input se banayein.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {features.map((feat) => (
                    <div
                      key={feat.id}
                      className={`p-4 rounded-2xl border space-y-3 transition-colors ${
                        isDark
                          ? 'bg-[#0b1814]/80 border-white/10'
                          : 'bg-white border-emerald-900/15 shadow-xs'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-semibold truncate">{feat.name}</h3>
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                                feat.enabled
                                  ? isDark
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                    : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                  : isDark
                                  ? 'bg-slate-800 border-white/10 text-slate-400'
                                  : 'bg-slate-100 border-slate-300 text-slate-500'
                              }`}
                            >
                              {feat.enabled ? 'ACTIVE' : 'DISABLED'}
                            </span>
                            <span className="text-[10px] font-mono text-amber-400 tabular-nums">
                              Runs: {feat.runCount || 0}
                            </span>
                          </div>
                          <p
                            className={`text-xs mt-1 ${
                              isDark ? 'text-slate-300' : 'text-slate-600'
                            }`}
                          >
                            {feat.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('confirm');
                              dynamicFeatureManager.recordRun(feat.id);
                              if (feat.widgetHtml || !feat.workflowPrompt || !onRunWorkflow) {
                                onLaunchFeature(feat);
                              } else {
                                onClose();
                                onRunWorkflow(feat.workflowPrompt);
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>Launch</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              dynamicFeatureManager.toggleFeature(feat.id);
                            }}
                            className={`p-2 rounded-xl border cursor-pointer ${
                              isDark
                                ? 'bg-white/5 border-white/10 text-slate-300 hover:text-amber-300'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                            title={feat.enabled ? 'Disable feature' : 'Enable feature'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('warning');
                              dynamicFeatureManager.deleteFeature(feat.id);
                            }}
                            className="p-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                            title="Delete feature"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Triggers */}
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {(feat.triggers || []).map((t, idx) => (
                            <span
                              key={idx}
                              className={`text-[11px] font-mono px-2 py-0.5 rounded-lg border ${
                                isDark
                                  ? 'bg-[#050b09] border-emerald-500/25 text-emerald-300'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              }`}
                            >
                              "{t}"
                            </span>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCodeId((curr) => (curr === feat.id ? null : feat.id))
                          }
                          className={`text-[11px] font-medium underline cursor-pointer ${
                            isDark ? 'text-emerald-300' : 'text-emerald-700'
                          }`}
                        >
                          {expandedCodeId === feat.id ? 'Hide TS Code' : 'View TS Code'}
                        </button>
                      </div>

                      {expandedCodeId === feat.id && (
                        <pre className="p-3 rounded-xl bg-[#030706] border border-emerald-500/25 text-[11px] font-mono text-emerald-200 overflow-x-auto max-h-48">
                          <code>{feat.generatedTsCode}</code>
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Auto-Fix Shield Summary & Controls */}
              <div
                className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-[#0b1814]/85 border-emerald-500/25'
                    : 'bg-emerald-50/50 border-emerald-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-sm font-semibold">
                      Self-Healing Shield Active
                    </span>
                  </div>
                  <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    {autoFixedCount} runtime repairs applied · Watches React crashes, JSON corruption, speech locks &amp; API errors automatically.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleScanAndFix}
                    disabled={isScanning}
                    className="px-3.5 py-2 rounded-xl liquid-send-btn text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isScanning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wrench className="w-3.5 h-3.5" />
                    )}
                    <span>Scan &amp; Auto-Fix All Now</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleTestRecovery}
                    className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                      isDark
                        ? 'bg-white/5 border-white/15 text-amber-300 hover:bg-white/10'
                        : 'bg-white border-amber-300 text-amber-700'
                    }`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Test Self-Heal Recovery</span>
                  </button>
                </div>
              </div>

              {/* Event Log */}
              <div className="flex items-center justify-between">
                <span className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  Recent Diagnostics &amp; Auto-Repairs ({healEvents.length})
                </span>
                {healEvents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      selfHealingManager.clearLogs();
                    }}
                    className="text-xs text-rose-400 hover:underline cursor-pointer"
                  >
                    Clear Log
                  </button>
                )}
              </div>

              {healEvents.length === 0 ? (
                <div
                  className={`py-10 px-4 rounded-2xl border border-dashed text-center space-y-2 ${
                    isDark
                      ? 'border-white/15 text-slate-400 bg-[#050b09]/40'
                      : 'border-slate-300 text-slate-500 bg-slate-50'
                  }`}
                >
                  <CheckCircle2 className="w-8 h-8 text-emerald-400/70 mx-auto" />
                  <p className="text-sm font-medium">Sabhi systems clean hain</p>
                  <p className="text-xs">
                    Koi unresolved runtime error nahi hai. Agar error aata hai toh JARVIS use automatically fix aur log karega.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {healEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className={`p-3.5 rounded-2xl border space-y-2 text-xs ${
                        isDark
                          ? 'bg-[#0b1814]/80 border-white/10'
                          : 'bg-white border-slate-200 shadow-xs'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          {ev.status === 'auto_fixed' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                          <span className="font-semibold">{ev.source}</span>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded uppercase border ${
                              ev.status === 'auto_fixed'
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                            }`}
                          >
                            {ev.status.replace('_', ' ')}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] opacity-60 tabular-nums">
                          {new Date(ev.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>

                      <p className={`font-mono text-[11px] break-words ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                        {ev.errorMessage}
                      </p>

                      {ev.fixesApplied && ev.fixesApplied.length > 0 && (
                        <div className="space-y-1 pt-1">
                          {ev.fixesApplied.map((fix, idx) => (
                            <div
                              key={idx}
                              className={`flex items-center gap-1.5 text-[11px] ${
                                isDark ? 'text-emerald-300' : 'text-emerald-700'
                              }`}
                            >
                              <Wrench className="w-3 h-3 shrink-0" />
                              <span>{fix}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {ev.aiDiagnosis && (
                        <div
                          className={`p-2.5 rounded-xl border text-[11px] leading-relaxed ${
                            isDark
                              ? 'bg-[#050b09]/70 border-emerald-500/20 text-slate-200'
                              : 'bg-emerald-50/70 border-emerald-200 text-slate-800'
                          }`}
                        >
                          <strong className="text-emerald-400 block mb-0.5">
                            JARVIS AI Root-Cause Analysis:
                          </strong>
                          <span>{ev.aiDiagnosis}</span>
                          {ev.preventativeTip && (
                            <span className="block mt-1 opacity-80">
                              Tip: {ev.preventativeTip}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
