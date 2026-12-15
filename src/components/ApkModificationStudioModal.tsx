import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Hammer,
  Package,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal as TerminalIcon,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  ApkAiAnalysisReport,
  ApkBackupRecord,
  ApkBuildResult,
  ApkInspectionResult,
  ApkPatchProposal,
  apkEngineManager,
  InstalledApkAppItem,
  ShizukuStatus,
} from '../modules/ApkEngineManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';

interface ApkModificationStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type StudioTab =
  | 'inspector'
  | 'analyzer'
  | 'patcher'
  | 'terminal'
  | 'builder'
  | 'backups';

interface TerminalLine {
  id: string;
  kind: 'cmd' | 'out' | 'err' | 'ok';
  text: string;
}

export const ApkModificationStudioModal: React.FC<ApkModificationStudioModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [isDark, setIsDark] = useState<boolean>(() => themeManager.isDark());
  const [activeTab, setActiveTab] = useState<StudioTab>('inspector');
  const [inspection, setInspection] = useState<ApkInspectionResult | null>(() =>
    apkEngineManager.getCurrentInspection()
  );
  const [entryFilter, setEntryFilter] = useState<string>('');
  const [onlyEditableFilter, setOnlyEditableFilter] = useState<boolean>(false);
  const [selectedEntryPath, setSelectedEntryPath] = useState<string>('');
  const [entryPreview, setEntryPreview] = useState<string>('');
  const [entryBinary, setEntryBinary] = useState<boolean>(false);
  const [entryEditable, setEntryEditable] = useState<boolean>(false);
  const [isLoadingApk, setIsLoadingApk] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'info' | 'success' | 'error' | 'warn';
    text: string;
  } | null>(null);

  // Installed Apps drawer
  const [installedApps, setInstalledApps] = useState<InstalledApkAppItem[]>([]);
  const [showInstalledPicker, setShowInstalledPicker] = useState<boolean>(false);

  // AI Analyzer
  const [analysisReport, setAnalysisReport] = useState<ApkAiAnalysisReport | null>(() =>
    apkEngineManager.getLastAnalysis()
  );
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);

  // Patch Editor
  const [patchTargetPath, setPatchTargetPath] = useState<string>('');
  const [patchOriginalText, setPatchOriginalText] = useState<string>('');
  const [patchDraftText, setPatchDraftText] = useState<string>('');
  const [aiPatchInstruction, setAiPatchInstruction] = useState<string>('');
  const [isGeneratingPatch, setIsGeneratingPatch] = useState<boolean>(false);
  const [pendingProposal, setPendingProposal] = useState<ApkPatchProposal | null>(null);
  const [stagedPatches, setStagedPatches] = useState<ApkPatchProposal[]>(() =>
    apkEngineManager.getStagedPatches()
  );

  // Restricted Terminal
  const [terminalInput, setTerminalInput] = useState<string>('');
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([
    {
      id: 'init_1',
      kind: 'ok',
      text: 'JARVIS No-Root APK Terminal ready (strictly allowlisted commands only).',
    },
    {
      id: 'init_2',
      kind: 'out',
      text: 'Type "help" to list safe inspection, diff, build, backup & Shizuku commands.',
    },
  ]);
  const [terminalHistory, setTerminalHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const terminalEndRef = useRef<HTMLDivElement>(null);

  // Builder & Installer
  const [isBuilding, setIsBuilding] = useState<boolean>(false);
  const [buildConfirmChecked, setBuildConfirmChecked] = useState<boolean>(false);
  const [buildResult, setBuildResult] = useState<ApkBuildResult | null>(() =>
    apkEngineManager.getLastBuildResult()
  );
  const [installFeedback, setInstallFeedback] = useState<string>('');

  // Backups & Shizuku
  const [backups, setBackups] = useState<ApkBackupRecord[]>([]);
  const [builtHistory, setBuiltHistory] = useState<ApkBuildResult[]>([]);
  const [shizukuStatus, setShizukuStatus] = useState<ShizukuStatus>(() =>
    apkEngineManager.getShizukuStatus()
  );

  const webFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  const refreshBackupsAndShizuku = () => {
    const data = apkEngineManager.listBackupsAndBuilds();
    setBackups(data.backups);
    setBuiltHistory(data.builds);
    setShizukuStatus(apkEngineManager.getShizukuStatus());
  };

  useEffect(() => {
    if (!isOpen) return;
    refreshBackupsAndShizuku();

    const onImported = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      setIsLoadingApk(false);
      if (detail?.cancelled) return;
      if (!detail?.success) {
        setStatusBanner({
          type: 'error',
          text: detail?.error || 'APK import failed.',
        });
        return;
      }
      const next = apkEngineManager.setCurrentInspectionFromNative(detail);
      setInspection(next);
      setStagedPatches([]);
      setBuildResult(null);
      setAnalysisReport(null);
      setShowInstalledPicker(false);
      setSelectedEntryPath('AndroidManifest.xml');
      setEntryPreview(next.manifestXmlPreview || '');
      refreshBackupsAndShizuku();
      setStatusBanner({
        type: next.signatureConflictWithInstalled ? 'warn' : 'success',
        text: next.splitWarning
          ? next.splitWarning
          : `Inspected ${next.fileName} (${next.packageName || 'APK'}) & created original backup snapshot.`,
      });
    };

    const onBuilt = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      setIsBuilding(false);
      const res = apkEngineManager.setNativeBuildResult(detail);
      setBuildResult(res);
      refreshBackupsAndShizuku();
      if (res.success) {
        soundEffects.play('complete');
        setStatusBanner({
          type: res.conflictCheck?.conflict ? 'warn' : 'success',
          text: `Built & signed ${res.fileName} (v1+v2 verified). Original backup preserved.`,
        });
      } else {
        soundEffects.play('warning');
        setStatusBanner({
          type: 'error',
          text: res.error || 'APK build & sign failed.',
        });
      }
    };

    const onInstallStatus = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      const msg = String(detail.message || '');
      setInstallFeedback(msg);
      setStatusBanner({
        type:
          detail.status === 'success'
            ? 'success'
            : detail.status === 'pending_user_action'
            ? 'info'
            : detail.status === 'signature_conflict'
            ? 'warn'
            : 'error',
        text: msg,
      });
    };

    window.addEventListener('jarvis-apk-imported', onImported);
    window.addEventListener('jarvis-apk-built', onBuilt);
    window.addEventListener('jarvis-apk-install-status', onInstallStatus);
    return () => {
      window.removeEventListener('jarvis-apk-imported', onImported);
      window.removeEventListener('jarvis-apk-built', onBuilt);
      window.removeEventListener('jarvis-apk-install-status', onInstallStatus);
    };
  }, [isOpen]);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [terminalLines]);

  const filteredEntries = useMemo(() => {
    if (!inspection) return [];
    const q = entryFilter.trim().toLowerCase();
    return inspection.entries.filter((e) => {
      if (onlyEditableFilter && !e.editable) return false;
      if (q && !e.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [inspection, entryFilter, onlyEditableFilter]);

  if (!isOpen) return null;

  const isNative = apkEngineManager.isAndroidNative();

  const handleSelectApkSafOrWeb = () => {
    soundEffects.play('click');
    if (isNative) {
      setIsLoadingApk(true);
      const started = apkEngineManager.pickApkWithSaf();
      if (!started) {
        setIsLoadingApk(false);
        webFileInputRef.current?.click();
      }
    } else {
      webFileInputRef.current?.click();
    }
  };

  const handleWebFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsLoadingApk(true);
    setStatusBanner({ type: 'info', text: `Inspecting ${file.name}...` });
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const res = await apkEngineManager.inspectWebApkBytes(buf, file.name);
      if (!res.success) {
        setStatusBanner({ type: 'error', text: res.error || 'APK inspection failed.' });
      } else {
        setInspection(res);
        setStagedPatches([]);
        setBuildResult(null);
        setAnalysisReport(null);
        setSelectedEntryPath('AndroidManifest.xml');
        setEntryPreview(res.manifestXmlPreview || '');
        setEntryBinary(false);
        setEntryEditable(false);
        refreshBackupsAndShizuku();
        setStatusBanner({
          type: 'success',
          text: `Inspected ${res.fileName} (${res.packageName}) & saved untouched original backup.`,
        });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Failed to read APK.' });
    } finally {
      setIsLoadingApk(false);
    }
  };

  const handleOpenInstalledAppsList = () => {
    soundEffects.play('click');
    const apps = apkEngineManager.listInstalledUserApps();
    setInstalledApps(apps);
    setShowInstalledPicker((prev) => !prev);
  };

  const handleImportInstalledApp = (pkg: string) => {
    soundEffects.play('click');
    setIsLoadingApk(true);
    setStatusBanner({
      type: 'info',
      text: `Creating read-only copy of ${pkg} base APK into workspace...`,
    });
    apkEngineManager.importInstalledAppAsync(pkg);
  };

  const handleSelectEntry = async (entryPath: string) => {
    setSelectedEntryPath(entryPath);
    const res = await apkEngineManager.readEntry(entryPath);
    if (!res.success) {
      setEntryPreview(res.error || 'Unable to inspect entry.');
      setEntryBinary(true);
      setEntryEditable(false);
      return;
    }
    setEntryPreview(res.content);
    setEntryBinary(res.binary);
    setEntryEditable(res.editable);
  };

  const handleOpenInPatchEditor = async (entryPath: string) => {
    const res = await apkEngineManager.readEntry(entryPath);
    if (!res.success || !res.editable) {
      setStatusBanner({
        type: 'warn',
        text: `${entryPath} is ${res.category} — compiled binaries/DEX/arsc are inspect-only.`,
      });
      return;
    }
    setPatchTargetPath(entryPath);
    setPatchOriginalText(res.content);
    setPatchDraftText(res.content);
    setPendingProposal(null);
    setActiveTab('patcher');
  };

  const handleRunAiAnalysis = async () => {
    if (!inspection) {
      setStatusBanner({ type: 'warn', text: 'Select and inspect an APK file first.' });
      return;
    }
    soundEffects.play('activate');
    setIsAnalyzing(true);
    try {
      const report = await apkEngineManager.analyzeCurrentApkWithAi();
      setAnalysisReport(report);
      setActiveTab('analyzer');
      soundEffects.play('complete');
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'AI analysis failed.' });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleGenerateAiPatch = async () => {
    if (!patchTargetPath || !aiPatchInstruction.trim()) return;
    soundEffects.play('activate');
    setIsGeneratingPatch(true);
    try {
      const proposal = await apkEngineManager.generateAiPatchProposal(
        patchTargetPath,
        aiPatchInstruction.trim()
      );
      setPendingProposal(proposal);
      setPatchDraftText(proposal.patchedText);
      soundEffects.play('complete');
    } catch (err: any) {
      soundEffects.play('warning');
      setStatusBanner({ type: 'error', text: err?.message || 'Patch generation refused/failed.' });
    } finally {
      setIsGeneratingPatch(false);
    }
  };

  const handleApprovePatch = (source: 'ai_patch' | 'manual_edit') => {
    if (!patchTargetPath) return;
    if (patchDraftText === patchOriginalText) {
      setStatusBanner({ type: 'warn', text: 'No changes detected in draft text.' });
      return;
    }
    try {
      const next = apkEngineManager.stagePatchProposal({
        id: pendingProposal?.id || `manual_${Date.now()}`,
        entryPath: patchTargetPath,
        patchType: 'replace_text',
        originalText: patchOriginalText,
        patchedText: patchDraftText,
        unifiedDiff: '',
        summary:
          source === 'ai_patch' && pendingProposal?.summary
            ? pendingProposal.summary
            : `Manual resource edit on ${patchTargetPath}`,
        safetyNotes:
          pendingProposal?.safetyNotes || 'User-reviewed plaintext resource modification.',
        approved: true,
        createdAt: Date.now(),
        source,
      });
      setStagedPatches(next);
      setPendingProposal(null);
      soundEffects.play('confirm');
      setStatusBanner({
        type: 'success',
        text: `Patch approved & staged for ${patchTargetPath}. Ready to Build & Sign.`,
      });
    } catch (err: any) {
      soundEffects.play('warning');
      setStatusBanner({ type: 'error', text: err?.message || 'Patch blocked by safety check.' });
    }
  };

  const handleBuildApk = async () => {
    if (!buildConfirmChecked) {
      setStatusBanner({
        type: 'warn',
        text: 'Confirm that you reviewed the staged patches and want to generate a new signed build.',
      });
      return;
    }
    soundEffects.play('activate');
    setIsBuilding(true);
    setInstallFeedback('');
    try {
      const res = await apkEngineManager.buildAndSignModifiedApk();
      if (res.sourceMode === 'web_browser') {
        setIsBuilding(false);
        setBuildResult(res);
        refreshBackupsAndShizuku();
        soundEffects.play('complete');
        setStatusBanner({
          type: 'info',
          text: res.limitationsNote || `Built ${res.fileName}.`,
        });
      }
      // For android_native, jarvis-apk-built event resolves buildResult cleanly
    } catch (err: any) {
      setIsBuilding(false);
      soundEffects.play('warning');
      setStatusBanner({ type: 'error', text: err?.message || 'Build failed.' });
    }
  };

  const handleInstallBuiltApk = () => {
    soundEffects.play('click');
    const res = apkEngineManager.installBuiltApk(buildResult?.builtApkPath);
    if (!res.success) {
      setInstallFeedback(res.error || 'Install could not be started.');
      setStatusBanner({
        type: res.requiresInstallPermission ? 'warn' : 'error',
        text: res.error || 'Install failed.',
      });
      return;
    }
    const msg = res.conflictWarning?.conflict
      ? res.conflictWarning.explanation
      : res.message || 'Android official PackageInstaller launched.';
    setInstallFeedback(msg);
    setStatusBanner({
      type: res.conflictWarning?.conflict ? 'warn' : 'info',
      text: msg,
    });
  };

  const handleRunTerminal = async (overrideCmd?: string) => {
    const raw = (overrideCmd ?? terminalInput).trim();
    if (!raw) return;
    if (!overrideCmd) {
      setTerminalInput('');
      setTerminalHistory((prev) => [raw, ...prev.slice(0, 29)]);
      setHistoryCursor(-1);
    }

    const res = await apkEngineManager.executeTerminalCommand(raw);
    if (res.cleared) {
      setTerminalLines([]);
      return;
    }

    setTerminalLines((prev) => [
      ...prev,
      { id: `c_${Date.now()}_${Math.random()}`, kind: 'cmd', text: `$ ${raw}` },
      ...res.outputLines.map((line, i) => ({
        id: `o_${Date.now()}_${i}_${Math.random()}`,
        kind: (res.ok ? 'out' : 'err') as 'out' | 'err',
        text: line,
      })),
    ]);

    if (res.triggerAction === 'analyze') {
      void handleRunAiAnalysis();
    } else if (res.triggerAction === 'build') {
      setActiveTab('builder');
      if (stagedPatches.length > 0 && buildConfirmChecked) {
        void handleBuildApk();
      } else {
        setStatusBanner({
          type: 'info',
          text: 'Opened Builder tab — review patches & tick confirmation to build.',
        });
      }
    } else if (res.triggerAction === 'install') {
      handleInstallBuiltApk();
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    soundEffects.play('click');
    try {
      const restored = await apkEngineManager.restoreBackup(backupId);
      setInspection(restored);
      setStagedPatches([]);
      setBuildResult(null);
      setSelectedEntryPath('AndroidManifest.xml');
      setEntryPreview(restored.manifestXmlPreview || '');
      setActiveTab('inspector');
      soundEffects.play('confirm');
      setStatusBanner({
        type: 'success',
        text: `Restored clean original snapshot (${restored.fileName}). All staged edits cleared.`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Restore failed.' });
    }
  };

  const panelBg = isDark
    ? 'bg-[#0d0d0d] text-zinc-100 border-white/10'
    : 'bg-white text-zinc-900 border-zinc-200';
  const cardBg = isDark
    ? 'bg-[#161616] border-white/[0.08]'
    : 'bg-zinc-50 border-zinc-200';
  const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-500';

  const tabs: { id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'inspector', label: 'Inspector', icon: FolderOpen },
    { id: 'analyzer', label: 'AI Analyzer', icon: Sparkles },
    { id: 'patcher', label: `Patch Editor${stagedPatches.length ? ` (${stagedPatches.length})` : ''}`, icon: Wrench },
    { id: 'terminal', label: 'Terminal', icon: TerminalIcon },
    { id: 'builder', label: 'Build & Install', icon: Hammer },
    { id: 'backups', label: 'Backup & Shizuku', icon: Archive },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <input
        ref={webFileInputRef}
        type="file"
        accept=".apk,application/vnd.android.package-archive"
        onChange={handleWebFilePicked}
        className="hidden"
      />

      <div
        className={`w-full max-w-5xl h-[92dvh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${panelBg}`}
      >
        {/* Header */}
        <div
          className={`px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? 'border-white/[0.08] bg-[#121212]' : 'border-zinc-200 bg-zinc-50'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-semibold truncate">
                  JARVIS No-Root APK Studio
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                  No-Root · Android 12 SAF
                </span>
              </div>
              <p className={`text-[11px] truncate ${mutedText}`}>
                {inspection
                  ? `${inspection.appName} (${inspection.packageName || inspection.fileName}) · ${inspection.totalEntries} entries`
                  : 'Select an APK via Android SAF or local file picker to inspect & patch safely'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
              isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-200 text-zinc-600'
            }`}
            aria-label="Close APK Studio"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          className={`px-3 py-2 border-b flex items-center gap-1.5 overflow-x-auto shrink-0 ${
            isDark ? 'border-white/[0.08] bg-[#101010]' : 'border-zinc-200 bg-zinc-50'
          }`}
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setActiveTab(t.id);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : isDark
                    ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                    : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Status Banner */}
        {statusBanner && (
          <div
            className={`px-4 py-2 text-xs border-b flex items-center justify-between gap-2 shrink-0 ${
              statusBanner.type === 'error'
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                : statusBanner.type === 'warn'
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                : statusBanner.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-sky-500/15 border-sky-500/30 text-sky-200'
            }`}
          >
            <span className="leading-snug">{statusBanner.text}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
          {/* TAB 1: INSPECTOR */}
          {activeTab === 'inspector' && (
            <div className="space-y-4">
              <div className={`p-3.5 rounded-xl border ${cardBg} flex flex-wrap items-center justify-between gap-3`}>
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    1. Select APK (Storage Access Framework / Local File)
                  </h3>
                  <p className={`text-xs ${mutedText}`}>
                    Root not required. Original APKs are auto-backed up untouched before any change.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isLoadingApk}
                    onClick={handleSelectApkSafOrWeb}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>
                      {isLoadingApk
                        ? 'Reading APK...'
                        : isNative
                        ? 'Select APK via Android SAF'
                        : 'Select .apk File'}
                    </span>
                  </button>

                  {isNative && (
                    <button
                      type="button"
                      onClick={handleOpenInstalledAppsList}
                      className={`px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                        isDark
                          ? 'border-white/15 hover:bg-white/[0.06]'
                          : 'border-zinc-300 hover:bg-zinc-100'
                      }`}
                    >
                      Inspect Installed User App
                    </button>
                  )}
                </div>
              </div>

              {showInstalledPicker && isNative && (
                <div className={`p-3 rounded-xl border ${cardBg} space-y-2`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      User-Installed Apps (Read-Only Copy on Selection)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowInstalledPicker(false)}
                      className={`text-xs ${mutedText} cursor-pointer`}
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-white/5">
                    {installedApps.length === 0 ? (
                      <p className={`text-xs py-2 ${mutedText}`}>
                        No readable user APK paths returned. Use Android SAF picker instead.
                      </p>
                    ) : (
                      installedApps.map((app) => (
                        <div
                          key={app.packageName}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium truncate">
                              {app.appName}{' '}
                              {app.isSplitApk && (
                                <span className="text-[10px] text-amber-400">(Split APK)</span>
                              )}
                            </p>
                            <p className={`text-[11px] truncate ${mutedText}`}>
                              {app.packageName} · {(app.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleImportInstalledApp(app.packageName)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/30 cursor-pointer shrink-0"
                          >
                            Copy & Inspect
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {inspection ? (
                <>
                  {/* Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className={`p-3 rounded-xl border ${cardBg}`}>
                      <span className={`text-[10px] uppercase ${mutedText}`}>Package</span>
                      <p className="font-mono font-semibold truncate mt-0.5">
                        {inspection.packageName || 'unknown'}
                      </p>
                      <p className={`text-[11px] ${mutedText}`}>
                        v{inspection.versionName || '?'} ({inspection.versionCode || '-'})
                      </p>
                    </div>
                    <div className={`p-3 rounded-xl border ${cardBg}`}>
                      <span className={`text-[10px] uppercase ${mutedText}`}>Android SDK</span>
                      <p className="font-semibold mt-0.5">
                        min {inspection.minSdk || '?'} / target {inspection.targetSdk || '?'}
                      </p>
                      <p className={`text-[11px] ${mutedText}`}>
                        {(inspection.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                    <div className={`p-3 rounded-xl border ${cardBg}`}>
                      <span className={`text-[10px] uppercase ${mutedText}`}>Code & ABIs</span>
                      <p className="font-semibold mt-0.5">
                        {inspection.dexCount} DEX · {inspection.permissions.length} Perms
                      </p>
                      <p className={`text-[11px] truncate ${mutedText}`}>
                        ABIs: {inspection.nativeAbis.join(', ') || 'Pure Java/DEX'}
                      </p>
                    </div>
                    <div className={`p-3 rounded-xl border ${cardBg}`}>
                      <span className={`text-[10px] uppercase ${mutedText}`}>Signatures</span>
                      <p className="font-semibold mt-0.5">
                        v1: {inspection.hasV1Signature ? 'YES' : 'NO'} · v2:{' '}
                        {inspection.hasV2SignatureBlock ? 'YES' : 'NO'}
                      </p>
                      <p
                        className={`text-[11px] truncate ${
                          inspection.signatureConflictWithInstalled ? 'text-amber-400' : mutedText
                        }`}
                      >
                        {inspection.signatureConflictWithInstalled
                          ? 'Key differs from installed app'
                          : 'Clean / ready'}
                      </p>
                    </div>
                  </div>

                  {/* Action Quick Bar */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={handleRunAiAnalysis}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/35 text-emerald-300 text-xs font-medium flex items-center gap-1.5 hover:bg-emerald-600/30 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isAnalyzing ? 'Analyzing...' : 'Run AI Code Analyzer'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectEntry('AndroidManifest.xml')}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer ${
                        isDark ? 'border-white/15 hover:bg-white/5' : 'border-zinc-300 hover:bg-zinc-100'
                      }`}
                    >
                      View Decoded Manifest XML
                    </button>
                  </div>

                  {/* Split Entry Explorer & Preview */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    <div className={`lg:col-span-5 rounded-xl border p-3 flex flex-col h-80 ${cardBg}`}>
                      <div className="flex items-center gap-2 mb-2">
                        <input
                          type="text"
                          value={entryFilter}
                          onChange={(e) => setEntryFilter(e.target.value)}
                          placeholder="Search entries (assets/, AndroidManifest...)"
                          className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs outline-none ${
                            isDark
                              ? 'bg-[#0d0d0d] border-white/10 text-zinc-100'
                              : 'bg-white border-zinc-300 text-zinc-900'
                          }`}
                        />
                        <label className="text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={onlyEditableFilter}
                            onChange={(e) => setOnlyEditableFilter(e.target.checked)}
                          />
                          <span>Editable</span>
                        </label>
                      </div>

                      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05] text-xs">
                        {filteredEntries.slice(0, 300).map((entry) => (
                          <button
                            key={entry.path}
                            type="button"
                            onClick={() => handleSelectEntry(entry.path)}
                            className={`w-full py-1.5 px-2 text-left flex items-center justify-between gap-2 rounded-lg transition-colors cursor-pointer ${
                              selectedEntryPath === entry.path
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : isDark
                                ? 'hover:bg-white/[0.05]'
                                : 'hover:bg-zinc-200/60'
                            }`}
                          >
                            <span className="font-mono text-[11px] truncate">{entry.path}</span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                                entry.editable
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : entry.category === 'binary_xml'
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : 'bg-zinc-500/20 text-zinc-400'
                              }`}
                            >
                              {entry.editable ? 'EDIT' : entry.category.replace(/_/g, ' ')}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={`lg:col-span-7 rounded-xl border p-3 flex flex-col h-80 ${cardBg}`}>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="font-mono text-xs font-semibold truncate">
                          {selectedEntryPath || 'Select a file entry to inspect'}
                        </span>
                        {entryEditable && selectedEntryPath && (
                          <button
                            type="button"
                            onClick={() => handleOpenInPatchEditor(selectedEntryPath)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <FileCode2 className="w-3 h-3" />
                            <span>Open in Patch Editor</span>
                          </button>
                        )}
                      </div>
                      <pre
                        className={`flex-1 overflow-auto p-2.5 rounded-lg font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all ${
                          isDark ? 'bg-[#090909] text-zinc-200' : 'bg-white text-zinc-800 border border-zinc-200'
                        }`}
                      >
                        {entryPreview ||
                          (entryBinary
                            ? '[Binary file selected]'
                            : 'Tap any entry on the left to decode AXML / inspect contents.')}
                      </pre>
                    </div>
                  </div>
                </>
              ) : (
                <div className={`p-8 rounded-xl border text-center space-y-2 ${cardBg}`}>
                  <Package className="w-10 h-10 mx-auto text-emerald-400 opacity-80" />
                  <p className="text-sm font-medium">No APK Loaded Yet</p>
                  <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
                    Tap <strong>{isNative ? 'Select APK via Android SAF' : 'Select .apk File'}</strong> above
                    to safely inspect an APK's manifest, permissions, assets, and signatures without root.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: AI ANALYZER */}
          {activeTab === 'analyzer' && (
            <div className="space-y-4">
              <div className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
                <div>
                  <h3 className="text-sm font-semibold">AI Code & Structure Analyzer</h3>
                  <p className={`text-xs ${mutedText}`}>
                    Identifies framework architecture, permission risks, and files safe to patch without root.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!inspection || isAnalyzing}
                  onClick={handleRunAiAnalysis}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isAnalyzing ? 'Analyzing APK...' : 'Analyze Loaded APK'}</span>
                </button>
              </div>

              {analysisReport ? (
                <div className="space-y-3">
                  <div className={`p-4 rounded-xl border ${cardBg} space-y-2`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-emerald-400">
                        {analysisReport.architectureType}
                      </span>
                      <span className={`text-[10px] uppercase ${mutedText}`}>
                        Source: {analysisReport.source}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed">{analysisReport.summaryHindi}</p>
                    <p className={`text-[11px] ${mutedText}`}>
                      {analysisReport.unsupportedFilesNote}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className={`p-3.5 rounded-xl border ${cardBg} space-y-2`}>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                        Safely Modifiable Files (Click to Edit)
                      </h4>
                      {analysisReport.safelyModifiableFiles.length === 0 ? (
                        <p className={`text-xs ${mutedText}`}>
                          No plaintext editable asset configs found in this APK.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-60 overflow-y-auto">
                          {analysisReport.safelyModifiableFiles.map((f) => (
                            <button
                              key={f.path}
                              type="button"
                              onClick={() => handleOpenInPatchEditor(f.path)}
                              className={`w-full p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                                isDark
                                  ? 'border-white/10 hover:bg-emerald-500/10'
                                  : 'border-zinc-200 hover:bg-emerald-50'
                              }`}
                            >
                              <p className="font-mono text-[11px] font-semibold text-emerald-400 truncate">
                                {f.path}
                              </p>
                              <p className={`text-[11px] ${mutedText}`}>{f.reason}</p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className={`p-3.5 rounded-xl border ${cardBg} space-y-2`}>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                        Permission Audit
                      </h4>
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {analysisReport.permissionAudit.map((p, idx) => (
                          <div
                            key={`${p.permission}_${idx}`}
                            className="p-2 rounded-lg border border-white/[0.06] text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] truncate">{p.permission}</span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded uppercase shrink-0 ${
                                  p.riskLevel === 'high'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : p.riskLevel === 'sensitive'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-emerald-500/20 text-emerald-300'
                                }`}
                              >
                                {p.riskLevel}
                              </span>
                            </div>
                            <p className={`text-[11px] mt-0.5 ${mutedText}`}>{p.reason}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className={`p-6 rounded-xl border text-center text-xs ${cardBg} ${mutedText}`}>
                  Inspect an APK and tap <strong>Analyze Loaded APK</strong> to get a structured code & permission audit.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PATCH EDITOR */}
          {activeTab === 'patcher' && (
            <div className="space-y-4">
              {!inspection ? (
                <div className={`p-6 rounded-xl border text-center text-xs ${cardBg} ${mutedText}`}>
                  Load an APK in the Inspector tab first, then select any editable resource file.
                </div>
              ) : (
                <>
                  <div className={`p-3.5 rounded-xl border ${cardBg} space-y-3`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                          Safe Resource & Asset Patch Editor
                        </h3>
                        <p className={`text-[11px] ${mutedText}`}>
                          Safety Policy: Auth/DRM/License/Payment bypasses are blocked. User approval required.
                        </p>
                      </div>
                      <select
                        value={patchTargetPath}
                        onChange={(e) => {
                          if (e.target.value) void handleOpenInPatchEditor(e.target.value);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono max-w-xs ${
                          isDark
                            ? 'bg-[#0d0d0d] border-white/15 text-zinc-100'
                            : 'bg-white border-zinc-300 text-zinc-900'
                        }`}
                      >
                        <option value="">-- Choose editable APK file --</option>
                        {inspection.entries
                          .filter((e) => e.editable)
                          .slice(0, 150)
                          .map((e) => (
                            <option key={e.path} value={e.path}>
                              {e.path} ({e.size} B)
                            </option>
                          ))}
                      </select>
                    </div>

                    {patchTargetPath && (
                      <>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={aiPatchInstruction}
                            onChange={(e) => setAiPatchInstruction(e.target.value)}
                            placeholder="Describe safe config/UI edit (e.g., update app theme title in config.json)..."
                            className={`flex-1 px-3 py-2 rounded-xl border text-xs outline-none ${
                              isDark
                                ? 'bg-[#090909] border-white/10 text-zinc-100'
                                : 'bg-white border-zinc-300 text-zinc-900'
                            }`}
                          />
                          <button
                            type="button"
                            disabled={isGeneratingPatch || !aiPatchInstruction.trim()}
                            onClick={handleGenerateAiPatch}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{isGeneratingPatch ? 'Generating...' : 'AI Propose Patch'}</span>
                          </button>
                        </div>

                        <textarea
                          value={patchDraftText}
                          onChange={(e) => setPatchDraftText(e.target.value)}
                          rows={10}
                          className={`w-full p-3 rounded-xl border font-mono text-xs outline-none ${
                            isDark
                              ? 'bg-[#090909] border-white/10 text-zinc-100'
                              : 'bg-white border-zinc-300 text-zinc-900'
                          }`}
                        />

                        {pendingProposal && (
                          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                            <p className="text-xs font-semibold text-emerald-300">
                              AI Patch Proposal Ready: {pendingProposal.summary}
                            </p>
                            <pre className="text-[11px] font-mono overflow-x-auto whitespace-pre-wrap text-emerald-100">
                              {pendingProposal.unifiedDiff}
                            </pre>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPatchDraftText(patchOriginalText);
                              setPendingProposal(null);
                            }}
                            className={`px-3 py-1.5 rounded-xl border text-xs cursor-pointer ${
                              isDark ? 'border-white/15 hover:bg-white/5' : 'border-zinc-300 hover:bg-zinc-100'
                            }`}
                          >
                            Reset Draft
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleApprovePatch(pendingProposal ? 'ai_patch' : 'manual_edit')
                            }
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve & Stage Patch</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Staged Patches List */}
                  <div className={`p-3.5 rounded-xl border ${cardBg} space-y-2`}>
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider">
                        Staged Approved Patches ({stagedPatches.length})
                      </h4>
                      {stagedPatches.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('builder')}
                          className="text-xs text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          Proceed to Build & Sign →
                        </button>
                      )}
                    </div>
                    {stagedPatches.length === 0 ? (
                      <p className={`text-xs ${mutedText}`}>No patches staged yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {stagedPatches.map((p) => (
                          <div
                            key={p.id}
                            className="p-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-emerald-300 truncate">
                                {p.entryPath}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setStagedPatches(apkEngineManager.removeStagedPatch(p.id))
                                }
                                className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                                aria-label="Remove staged patch"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className={`text-[11px] ${mutedText}`}>{p.summary}</p>
                            <pre className="text-[10px] font-mono overflow-x-auto whitespace-pre-wrap opacity-85">
                              {p.unifiedDiff}
                            </pre>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: RESTRICTED TERMINAL */}
          {activeTab === 'terminal' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 text-xs">
                  <Shield className="w-4 h-4 text-emerald-400" />
                  <span className="font-semibold">
                    Restricted Allowlisted APK Terminal
                  </span>
                  <span className={`text-[11px] ${mutedText}`}>
                    (Arbitrary shell commands blocked)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'help',
                    'apk inspect',
                    'apk manifest',
                    'apk tree assets/',
                    'patch list',
                    'apk backups',
                    'shizuku status',
                  ].map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => void handleRunTerminal(cmd)}
                      className={`px-2 py-1 rounded-lg border font-mono text-[10px] cursor-pointer ${
                        isDark
                          ? 'border-white/10 bg-[#161616] hover:bg-white/10 text-emerald-300'
                          : 'border-zinc-300 bg-zinc-100 hover:bg-zinc-200 text-emerald-700'
                      }`}
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#070a09] text-zinc-100 font-mono text-xs flex flex-col h-80 overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3 space-y-1">
                  {terminalLines.map((line) => (
                    <div
                      key={line.id}
                      className={`whitespace-pre-wrap break-all ${
                        line.kind === 'cmd'
                          ? 'text-emerald-400 font-semibold'
                          : line.kind === 'err'
                          ? 'text-rose-400'
                          : line.kind === 'ok'
                          ? 'text-teal-300'
                          : 'text-zinc-300'
                      }`}
                    >
                      {line.text}
                    </div>
                  ))}
                  <div ref={terminalEndRef} />
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRunTerminal();
                  }}
                  className="border-t border-white/10 px-3 py-2 flex items-center gap-2 bg-[#0b100e]"
                >
                  <span className="text-emerald-400 font-bold">$</span>
                  <input
                    type="text"
                    value={terminalInput}
                    onChange={(e) => setTerminalInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' && terminalHistory.length > 0) {
                        e.preventDefault();
                        const nextIdx = Math.min(historyCursor + 1, terminalHistory.length - 1);
                        setHistoryCursor(nextIdx);
                        setTerminalInput(terminalHistory[nextIdx] || '');
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        const nextIdx = historyCursor - 1;
                        if (nextIdx < 0) {
                          setHistoryCursor(-1);
                          setTerminalInput('');
                        } else {
                          setHistoryCursor(nextIdx);
                          setTerminalInput(terminalHistory[nextIdx] || '');
                        }
                      }
                    }}
                    placeholder="Type allowlisted command (e.g., apk inspect, apk tree, shizuku status)..."
                    className="flex-1 bg-transparent outline-none text-xs text-white placeholder-zinc-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Run
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 5: BUILD & INSTALL */}
          {activeTab === 'builder' && (
            <div className="space-y-4">
              <div className={`p-4 rounded-xl border ${cardBg} space-y-3`}>
                <h3 className="text-sm font-semibold">
                  5 & 7. APK Builder, v1+v2 Signer & Official Install Manager
                </h3>
                <p className={`text-xs ${mutedText}`}>
                  Builds a separate output APK preserving 4-byte aligned uncompressed{' '}
                  <code className="font-mono">resources.arsc</code>, verifies integrity, and signs with your
                  device's local RSA-2048 JARVIS debug key. Original APK backups are never overwritten.
                </p>

                <label className="flex items-start gap-2.5 text-xs cursor-pointer p-2.5 rounded-xl border border-white/10">
                  <input
                    type="checkbox"
                    checked={buildConfirmChecked}
                    onChange={(e) => setBuildConfirmChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I confirm these <strong>{stagedPatches.length} staged patch(es)</strong> are
                    intended for my selected APK and understand modified builds use a local debug
                    signature.
                  </span>
                </label>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={isBuilding || stagedPatches.length === 0 || !buildConfirmChecked}
                    onClick={handleBuildApk}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Hammer className="w-3.5 h-3.5" />
                    <span>{isBuilding ? 'Building & Signing...' : 'Build & Sign Modified APK'}</span>
                  </button>
                </div>
              </div>

              {buildResult && (
                <div
                  className={`p-4 rounded-xl border space-y-3 ${
                    buildResult.success
                      ? 'bg-emerald-500/[0.06] border-emerald-500/30'
                      : 'bg-rose-500/[0.06] border-rose-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      {buildResult.success ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-rose-400" />
                      )}
                      <span className="text-xs font-semibold">{buildResult.fileName}</span>
                    </div>
                    <span className="font-mono text-[11px]">
                      {(buildResult.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                    <div className="p-2 rounded-lg bg-black/25 truncate">
                      v1 JAR: {buildResult.hasV1Signature ? 'SIGNED' : 'UNSIGNED'}
                    </div>
                    <div className="p-2 rounded-lg bg-black/25 truncate">
                      v2 Block: {buildResult.hasV2SignatureBlock ? 'SIGNED' : 'UNSIGNED'}
                    </div>
                    <div className="p-2 rounded-lg bg-black/25 truncate">
                      PM Check: {buildResult.verifiedByPackageManager ? 'VERIFIED' : 'WEB_ZIP'}
                    </div>
                  </div>

                  {buildResult.limitationsNote && (
                    <p className="text-xs text-amber-300">{buildResult.limitationsNote}</p>
                  )}

                  {buildResult.conflictCheck?.conflict && (
                    <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{buildResult.conflictCheck.explanation}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {isNative && buildResult.builtApkPath && (
                      <button
                        type="button"
                        onClick={handleInstallBuiltApk}
                        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Install via Android PackageInstaller</span>
                      </button>
                    )}

                    {buildResult.downloadUrl && (
                      <a
                        href={buildResult.downloadUrl}
                        download={buildResult.fileName}
                        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Patched APK</span>
                      </a>
                    )}
                  </div>

                  {installFeedback && (
                    <p className="text-xs font-medium text-sky-200">{installFeedback}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: BACKUPS & SHIZUKU */}
          {activeTab === 'backups' && (
            <div className="space-y-4">
              {/* Optional Shizuku Card */}
              <div className={`p-4 rounded-xl border ${cardBg} space-y-2.5`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold">
                      Optional Shizuku Integration (Never Mandatory)
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={refreshBackupsAndShizuku}
                    className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${
                      isDark ? 'border-white/15 hover:bg-white/5' : 'border-zinc-300 hover:bg-zinc-100'
                    }`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-black/20">
                    <span className={`text-[10px] block ${mutedText}`}>Installed</span>
                    <span className="font-semibold">
                      {shizukuStatus.installed ? `Yes (${shizukuStatus.versionName || 'OK'})` : 'No'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/20">
                    <span className={`text-[10px] block ${mutedText}`}>Binder Running</span>
                    <span className="font-semibold">
                      {shizukuStatus.serviceRunning ? 'Active' : 'Stopped'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/20">
                    <span className={`text-[10px] block ${mutedText}`}>Permission</span>
                    <span className="font-semibold">
                      {shizukuStatus.permissionGranted ? 'Granted' : 'Not Granted'}
                    </span>
                  </div>
                </div>
                <p className={`text-xs ${mutedText}`}>{shizukuStatus.detail}</p>
                {isNative && shizukuStatus.installed && (
                  <button
                    type="button"
                    onClick={() => apkEngineManager.openShizukuApp()}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-medium cursor-pointer"
                  >
                    Open Shizuku App
                  </button>
                )}
              </div>

              {/* Backups List */}
              <div className={`p-4 rounded-xl border ${cardBg} space-y-2.5`}>
                <h3 className="text-sm font-semibold">
                  Preserved Original APK Backups & Rollback ({backups.length})
                </h3>
                {backups.length === 0 ? (
                  <p className={`text-xs ${mutedText}`}>
                    Original APK backups are automatically saved here when you import an APK.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {backups.map((b) => {
                      const webDl = !isNative
                        ? apkEngineManager.getBackupDownloadUrl(b.id)
                        : null;
                      return (
                        <div
                          key={b.id}
                          className="p-3 rounded-xl border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold truncate">{b.fileName}</p>
                            <p className={`text-[11px] font-mono truncate ${mutedText}`}>
                              {b.packageName || 'APK'} · {(b.sizeBytes / (1024 * 1024)).toFixed(2)} MB · sha:
                              {b.sha256.slice(0, 12)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleRestoreBackup(b.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Restore Original</span>
                            </button>
                            {isNative && b.backupPath && (
                              <button
                                type="button"
                                onClick={() => apkEngineManager.installBuiltApk(b.backupPath)}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-600/20 border border-sky-500/30 text-sky-300 text-[11px] font-medium cursor-pointer"
                              >
                                Install Original
                              </button>
                            )}
                            {webDl && (
                              <a
                                href={webDl.url}
                                download={webDl.fileName}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-600/20 border border-sky-500/30 text-sky-300 text-[11px] font-medium"
                              >
                                Download
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {builtHistory.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <p className={`text-xs font-medium mb-1.5 ${mutedText}`}>
                      Recent Modified Builds ({builtHistory.length})
                    </p>
                    <div className="space-y-1 text-[11px] font-mono">
                      {builtHistory.slice(0, 5).map((bld, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="truncate">{bld.fileName}</span>
                          <span className="text-emerald-400 shrink-0">
                            {bld.appliedPatchCount} patch(es)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
