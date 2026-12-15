// DiagnosticModal.tsx — Live self-diagnostic prober for JARVIS AI Assistant
import React, { useState, useEffect } from 'react';
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  X,
  ShieldCheck,
  Cpu,
  Mic,
  Wifi,
  Battery,
  HardDrive,
} from 'lucide-react';
import { selfDiagnosticManager, DiagnosticReport } from '../modules/SelfDiagnosticManager';

interface DiagnosticModalProps {
  onClose: () => void;
}

export const DiagnosticModal: React.FC<DiagnosticModalProps> = ({ onClose }) => {
  const [report, setReport] = useState<DiagnosticReport | null>(() => selfDiagnosticManager.getLastReport());
  const [isRunning, setIsRunning] = useState<boolean>(() => selfDiagnosticManager.getIsRunning());

  useEffect(() => {
    const unsub = selfDiagnosticManager.subscribe(() => {
      setReport(selfDiagnosticManager.getLastReport());
      setIsRunning(selfDiagnosticManager.getIsRunning());
    });

    if (!report && !isRunning) {
      selfDiagnosticManager.runFullDiagnostics();
    }

    return () => unsub();
  }, []);

  const handleRun = async () => {
    await selfDiagnosticManager.runFullDiagnostics();
  };

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'hardware':
        return <Mic className="w-4 h-4 text-emerald-400" />;
      case 'network':
        return <Wifi className="w-4 h-4 text-teal-400" />;
      case 'ai':
        return <Cpu className="w-4 h-4 text-purple-400" />;
      case 'speech':
        return <Activity className="w-4 h-4 text-amber-400" />;
      case 'system':
      default:
        return <HardDrive className="w-4 h-4 text-emerald-300" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#050b09]/95 text-white backdrop-blur-xl overflow-hidden font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-emerald-900/50 bg-[#07110e]/85 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">System Diagnostics</h1>
            <p className="text-[11px] text-slate-400">Microphone, AI Engine, Network & Battery Prober</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          aria-label="Close Diagnostics"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Body */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 max-w-3xl mx-auto w-full space-y-5">
        {/* Overall Score Card */}
        <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-950/50 to-[#0b1814] border border-emerald-500/35 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400">Overall System Health</span>
            <div className="text-3xl font-extrabold text-white tabular-nums mt-0.5">
              {report ? `${report.overallScore}/100` : '--/100'}
            </div>
            <p className="text-xs text-emerald-300 mt-1">
              {report?.allPassed ? 'All vital systems operational with optimal performance.' : 'Diagnostic scan complete.'}
            </p>
          </div>

          <button
            onClick={handleRun}
            disabled={isRunning}
            className="px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-lg shadow-emerald-950/50 min-h-[44px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? 'Scanning...' : 'Run Diagnostics'}</span>
          </button>
        </div>

        {/* Diagnostic Items List */}
        <div className="space-y-2.5">
          {report?.items.map((item) => (
            <div
              key={item.id}
              className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-white/5 border border-white/5 mt-0.5">
                  {getCategoryIcon(item.category)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold text-white">{item.name}</h3>
                    {item.latencyMs !== undefined && (
                      <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {item.latencyMs}ms
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">{item.details}</p>
                  {item.suggestion && (
                    <p className="text-[11px] text-amber-300 mt-1">💡 {item.suggestion}</p>
                  )}
                </div>
              </div>

              {/* Status Badge */}
              <div className="shrink-0">
                {item.status === 'pass' && (
                  <div className="flex items-center gap-1 text-emerald-400 text-xs font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Pass</span>
                  </div>
                )}
                {item.status === 'warn' && (
                  <div className="flex items-center gap-1 text-amber-400 text-xs font-medium">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Notice</span>
                  </div>
                )}
                {item.status === 'fail' && (
                  <div className="flex items-center gap-1 text-rose-400 text-xs font-medium">
                    <XCircle className="w-4 h-4" />
                    <span>Issue</span>
                  </div>
                )}
                {item.status === 'testing' && (
                  <div className="w-4 h-4 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
                )}
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
};
