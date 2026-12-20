import React, { useState } from 'react';
import {
  X,
  Code2,
  Play,
  Copy,
  Check,
  Sparkles,
  Power,
  Trash2,
  Terminal,
  RotateCcw,
  Maximize2,
  Minimize2,
  Download,
  Smartphone,
} from 'lucide-react';
import { DynamicFeatureSpec, dynamicFeatureManager } from '../modules/DynamicFeatureManager';
import { useLiquidTheme } from '../utils/liquidGlass';
import { soundEffects } from '../modules/SoundEffects';

interface DynamicWidgetModalProps {
  feature: DynamicFeatureSpec | null;
  onClose: () => void;
  onRunWorkflow?: (prompt: string) => void;
}

export function buildSandboxedWidgetHtml(rawHtml: string): string {
  const cspMeta =
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none';" />`;
  const cleaned = String(rawHtml || '')
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?\s*content-security-policy\b[^>]*>/gi, '')
    .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*>/gi, '');

  if (/<head\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<head\b[^>]*>/i, (m) => `${m}\n${cspMeta}`);
  }
  if (/<html\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>${cspMeta}</head>`);
  }
  return `<!DOCTYPE html><html><head>${cspMeta}</head><body>${cleaned}</body></html>`;
}

export function downloadDynamicFeatureHtml(feature: DynamicFeatureSpec): boolean {
  if (!feature?.widgetHtml || typeof document === 'undefined') return false;
  try {
    const html = buildSandboxedWidgetHtml(feature.widgetHtml);
    const slug =
      String(feature.name || 'jarvis-app')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'jarvis-app';
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export const DynamicWidgetModal: React.FC<DynamicWidgetModalProps> = ({
  feature,
  onClose,
  onRunWorkflow,
}) => {
  const { isDark } = useLiquidTheme();
  const [showCode, setShowCode] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);

  if (!feature) return null;

  const handleDownloadHtml = () => {
    if (downloadDynamicFeatureHtml(feature)) {
      soundEffects.play('confirm');
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2000);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(feature.generatedTsCode || feature.widgetHtml || '');
      setCopied(true);
      soundEffects.play('confirm');
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div
      className={`fixed inset-0 z-[105] flex items-center justify-center ${
        isExpanded ? 'p-1 sm:p-2' : 'p-3 sm:p-5'
      } backdrop-blur-md animate-fade-in ${
        isDark ? 'bg-[#030706]/85' : 'bg-slate-900/35'
      }`}
    >
      <div
        className={`w-full ${
          isExpanded ? 'max-w-6xl h-[96vh]' : 'max-w-4xl max-h-[94vh]'
        } flex flex-col rounded-3xl border overflow-hidden shadow-2xl ${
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
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-emerald-100 border-emerald-300 text-emerald-700'
              }`}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold tracking-tight truncate">
                  {feature.name}
                </h2>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-md border uppercase ${
                    feature.builtBy === 'jarvis-ai-coder'
                      ? isDark
                        ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                        : 'bg-amber-50 border-amber-300 text-amber-800'
                      : isDark
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  }`}
                >
                  {feature.builtBy === 'jarvis-ai-coder' ? 'AI Auto-Coded' : 'Runtime Builder'}
                </span>
              </div>
              <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                {feature.description}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {feature.widgetHtml && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  className={`h-9 px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0 ${
                    isDark
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                  }`}
                  title="Download standalone HTML file"
                >
                  {downloaded ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{downloaded ? 'Saved' : 'Download .html'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setReloadNonce((n) => n + 1);
                  }}
                  className={`h-9 px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0 ${
                    isDark
                      ? 'bg-white/5 border-white/10 text-emerald-300 hover:bg-white/10'
                      : 'bg-white border-slate-200 text-emerald-700 hover:bg-slate-100'
                  }`}
                  title="Restart Game / Widget"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Restart</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setIsExpanded((e) => !e);
                  }}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer shrink-0 ${
                    isDark
                      ? 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                  title={isExpanded ? 'Compact view' : 'Fullscreen preview'}
                  aria-label={isExpanded ? 'Compact preview' : 'Fullscreen preview'}
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </>
            )}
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
              aria-label="Close dynamic feature"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
          {feature.widgetHtml ? (
            <iframe
              key={`${feature.id}_${reloadNonce}`}
              sandbox="allow-scripts"
              srcDoc={buildSandboxedWidgetHtml(feature.widgetHtml)}
              title={feature.name}
              className={`w-full rounded-2xl border border-emerald-500/25 bg-[#050b09] ${
                isExpanded ? 'h-[74vh] min-h-[480px]' : 'h-[58vh] min-h-[400px]'
              }`}
            />
          ) : (
            <div
              className={`p-5 rounded-2xl border space-y-3 ${
                isDark
                  ? 'bg-[#0b1814]/80 border-emerald-500/25'
                  : 'bg-emerald-50/50 border-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                <Terminal className="w-4 h-4" />
                <span>AI Workflow Feature</span>
              </div>
              <p className={`text-sm leading-relaxed ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                {feature.workflowPrompt || feature.description}
              </p>
              {feature.workflowPrompt && onRunWorkflow && (
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('confirm');
                    dynamicFeatureManager.recordRun(feature.id);
                    onClose();
                    onRunWorkflow(feature.workflowPrompt!);
                  }}
                  className="px-4 py-2.5 rounded-xl liquid-send-btn text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run Workflow Now</span>
                </button>
              )}
            </div>
          )}

          {/* Metadata & Triggers */}
          <div
            className={`p-3.5 rounded-2xl border space-y-2.5 text-xs ${
              isDark
                ? 'bg-[#050b09]/70 border-white/10'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                Voice Triggers:
              </span>
              <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                Runs: {feature.runCount || 0}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(feature.triggers || []).map((t, i) => (
                <span
                  key={i}
                  className={`px-2 py-0.5 rounded-lg font-mono text-[11px] border ${
                    isDark
                      ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-200'
                      : 'bg-white border-emerald-200 text-emerald-800'
                  }`}
                >
                  "{t}"
                </span>
              ))}
            </div>
          </div>

          {/* Expandable Install Guide & Inspect Code */}
          <div className="space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowInstallGuide((v) => !v)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 cursor-pointer ${
                    isDark
                      ? 'bg-[#0b1814] border-white/10 text-amber-300 hover:border-amber-400/50'
                      : 'bg-white border-slate-200 text-amber-700 hover:border-amber-500'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{showInstallGuide ? 'Hide Install Guide' : 'Phone par Install Kaise Karein'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 cursor-pointer ${
                    isDark
                      ? 'bg-[#0b1814] border-white/10 text-emerald-300 hover:border-emerald-400/50'
                      : 'bg-white border-slate-200 text-emerald-700 hover:border-emerald-500'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>{showCode ? 'Hide Generated TypeScript Code' : 'Inspect Generated TypeScript Code'}</span>
                </button>
              </div>

              {showCode && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    isDark
                      ? 'bg-[#0b1814] border-white/10 text-slate-200 hover:border-emerald-400/50'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </button>
              )}
            </div>

            {showInstallGuide && (
              <div
                className={`p-3.5 rounded-2xl border text-xs space-y-2 leading-relaxed ${
                  isDark
                    ? 'bg-[#050b09]/90 border-amber-500/25 text-slate-300'
                    : 'bg-amber-50/60 border-amber-200 text-slate-700'
                }`}
              >
                <div className="font-semibold text-amber-400">
                  {feature.name} — Real Install / Export Options
                </div>
                <ol className="list-decimal pl-4 space-y-1.5">
                  <li>
                    <strong>Instant Run:</strong> JARVIS ke andar yahin live run hota hai (voice triggers se bhi khulta hai).
                  </li>
                  <li>
                    <strong>Standalone File / Chrome Shortcut:</strong> Upar <strong>Download .html</strong> dabayein → phone par Chrome mein kholein → <strong>⋮ → Add to Home screen / Install app</strong> karein.
                  </li>
                  <li>
                    <strong>Separate Android .apk:</strong> Web sandbox seedhe APK sign nahi karta; alag APK ke liye <strong>Copy Code</strong> karke Capacitor / Android Studio / GitHub Actions workflow se build karein.
                  </li>
                </ol>
              </div>
            )}

            {showCode && (
              <pre
                className={`p-3.5 rounded-2xl border text-[11px] font-mono overflow-x-auto leading-relaxed max-h-60 ${
                  isDark
                    ? 'bg-[#030706] border-emerald-500/25 text-emerald-200'
                    : 'bg-slate-900 border-slate-800 text-emerald-200'
                }`}
              >
                <code>{feature.generatedTsCode || '// No TypeScript source provided'}</code>
              </pre>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div
          className={`px-4 sm:px-6 py-3 border-t flex items-center justify-between gap-2 ${
            isDark
              ? 'bg-[#050b09]/90 border-white/10'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              dynamicFeatureManager.toggleFeature(feature.id);
              onClose();
            }}
            className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <Power className="w-3.5 h-3.5 text-amber-400" />
            <span>{feature.enabled ? 'Disable Trigger' : 'Enable Trigger'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('warning');
              dynamicFeatureManager.deleteFeature(feature.id);
              onClose();
            }}
            className="px-3 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Feature</span>
          </button>
        </div>
      </div>
    </div>
  );
};
