// MissionControlDashboard.tsx — Futuristic Mission Control HUD for JARVIS AI Assistant
import React, { useState, useEffect } from 'react';
import {
  Zap,
  Battery,
  BatteryCharging,
  Sun,
  Volume2,
  Wifi,
  Bluetooth,
  Sliders,
  Play,
  RotateCcw,
  Activity,
  ShieldAlert,
  Flame,
  CheckCircle2,
  Clock,
  Sparkles,
  Bot,
  BrainCircuit,
  X,
  ExternalLink,
  Code2,
} from 'lucide-react';
import { deviceControlManager, BatteryState } from '../modules/DeviceControlManager';
import { automationManager, AutomationRoutine } from '../modules/AutomationManager';
import { selfDiagnosticManager, DiagnosticReport } from '../modules/SelfDiagnosticManager';
import { reminderManager, ReminderItem } from '../modules/ReminderManager';

interface MissionControlDashboardProps {
  userName: string;
  onClose: () => void;
  onExecuteVoiceCommand: (cmd: string) => void;
  onOpenAutomations: () => void;
  onOpenVault: () => void;
  onOpenDiagnostics: () => void;
  onOpenPrivacy: () => void;
  onOpenSelfEvolution?: (tab?: 'features' | 'heal') => void;
}

export const MissionControlDashboard: React.FC<MissionControlDashboardProps> = ({
  userName,
  onClose,
  onExecuteVoiceCommand,
  onOpenAutomations,
  onOpenVault,
  onOpenDiagnostics,
  onOpenPrivacy,
  onOpenSelfEvolution,
}) => {
  const [battery, setBattery] = useState<BatteryState>(() => deviceControlManager.getBatteryState());
  const [isTorchOn, setIsTorchOn] = useState<boolean>(() => deviceControlManager.isFlashlightActive());
  const [isWakeLockOn, setIsWakeLockOn] = useState<boolean>(() => deviceControlManager.isWakeLockActive());
  const [reminders, setReminders] = useState<ReminderItem[]>(() => reminderManager.getActiveReminders());
  const [routines, setRoutines] = useState<AutomationRoutine[]>(() => automationManager.getRoutines());
  const [taskProgress, setTaskProgress] = useState(() => automationManager.getActiveTaskProgress());
  const [undoStack, setUndoStack] = useState(() => deviceControlManager.getUndoStack());
  const [lastDiag, setLastDiag] = useState<DiagnosticReport | null>(() => selfDiagnosticManager.getLastReport());
  const [undoStatusMessage, setUndoStatusMessage] = useState<string | null>(null);

  // AI Persona & Agent state
  const [activeAgent, setActiveAgent] = useState<'assistant' | 'researcher' | 'planner' | 'coder' | 'writer'>('assistant');
  const [activeTone, setActiveTone] = useState<'jarvis' | 'friendly' | 'concise' | 'witty'>('jarvis');

  useEffect(() => {
    const unsubDev = deviceControlManager.subscribe(() => {
      setBattery(deviceControlManager.getBatteryState());
      setIsTorchOn(deviceControlManager.isFlashlightActive());
      setIsWakeLockOn(deviceControlManager.isWakeLockActive());
      setUndoStack(deviceControlManager.getUndoStack());
    });
    const unsubAuto = automationManager.subscribe(() => {
      setRoutines(automationManager.getRoutines());
      setTaskProgress(automationManager.getActiveTaskProgress());
    });
    const unsubRem = reminderManager.subscribe((items) => {
      setReminders(items.filter((r) => r.status === 'scheduled'));
    });
    const unsubDiag = selfDiagnosticManager.subscribe(() => {
      setLastDiag(selfDiagnosticManager.getLastReport());
    });

    return () => {
      unsubDev();
      unsubAuto();
      unsubRem();
      unsubDiag();
    };
  }, []);

  const handleToggleTorch = async () => {
    const res = await deviceControlManager.toggleFlashlight();
    setIsTorchOn(res.active);
  };

  const handleToggleWakeLock = async () => {
    const res = await deviceControlManager.toggleWakeLock();
    setIsWakeLockOn(res.active);
  };

  const handleUndo = async () => {
    const res = await deviceControlManager.undoLastAction();
    setUndoStatusMessage(res.message);
    setTimeout(() => setUndoStatusMessage(null), 3500);
  };

  const handleGameMode = async () => {
    await deviceControlManager.activateGameMode();
    onExecuteVoiceCommand('Game mode activated. BGMI launch ho raha hai.');
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#050b09]/95 text-emerald-50 backdrop-blur-xl overflow-hidden font-sans">
      {/* Top Bar Contract: Brand, navigation chips, close action */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-emerald-500/15 bg-[#07110e]/90 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center">
            <Zap className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">Mission Control</h1>
            <p className="text-[11px] text-emerald-200/70">JARVIS Android 12 Assistant · Vivo V2065</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenPrivacy}
            className="px-3 py-1.5 text-xs font-medium text-emerald-100/80 hover:text-white bg-emerald-950/35 hover:bg-emerald-900/40 border border-emerald-500/20 rounded-lg transition-colors whitespace-nowrap min-h-[36px]"
          >
            Privacy
          </button>
          <button
            onClick={onOpenDiagnostics}
            className="px-3 py-1.5 text-xs font-medium text-emerald-300 hover:text-emerald-200 bg-emerald-950/50 hover:bg-emerald-900/50 border border-emerald-500/35 rounded-lg transition-colors whitespace-nowrap min-h-[36px] flex items-center gap-1.5"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Diagnostics</span>
          </button>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-emerald-950/35 hover:bg-emerald-900/45 border border-emerald-500/20 flex items-center justify-center text-emerald-200/70 hover:text-white transition-colors"
            aria-label="Close Mission Control"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 max-w-5xl mx-auto w-full">
        {/* Status Banner / Undo Alert */}
        {undoStatusMessage && (
          <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-xs text-emerald-200 animate-fadeIn">
            <span className="font-medium">{undoStatusMessage}</span>
            <button onClick={() => setUndoStatusMessage(null)} className="text-emerald-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Hero Section: System Telemetry Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {/* Battery Status */}
          <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Battery Status</span>
              {battery.charging ? (
                <BatteryCharging className="w-4 h-4 text-emerald-400" />
              ) : (
                <Battery className="w-4 h-4 text-amber-400" />
              )}
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold tracking-tight text-white tabular-nums">
                {battery.level}%
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {battery.charging ? 'Charging (Power source connected)' : 'Operating on Battery'}
              </div>
            </div>
          </div>

          {/* Flashlight Status */}
          <button
            onClick={handleToggleTorch}
            className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-colors min-h-[96px] ${
              isTorchOn
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                : 'bg-[#0b1814]/80 border-emerald-500/15 text-slate-300 hover:bg-emerald-950/50'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span>Flashlight / Torch</span>
              <Flame className={`w-4 h-4 ${isTorchOn ? 'text-amber-400 animate-pulse' : 'text-slate-500'}`} />
            </div>
            <div className="mt-3">
              <div className="text-sm font-semibold">{isTorchOn ? 'Active (ON)' : 'Standby (OFF)'}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Tap to toggle camera LED</div>
            </div>
          </button>

          {/* Screen Wake Lock */}
          <button
            onClick={handleToggleWakeLock}
            className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-colors min-h-[96px] ${
              isWakeLockOn
                ? 'bg-emerald-950/50 border-emerald-500/45 text-emerald-200'
                : 'bg-[#0b1814]/80 border-emerald-500/15 text-slate-300 hover:bg-emerald-950/50'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span>Screen Wake Lock</span>
              <Sun className={`w-4 h-4 ${isWakeLockOn ? 'text-emerald-400' : 'text-slate-500'}`} />
            </div>
            <div className="mt-3">
              <div className="text-sm font-semibold">{isWakeLockOn ? 'Screen Kept On' : 'Standard Sleep'}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Gaming & reading mode</div>
            </div>
          </button>

          {/* Reversible Action Stack */}
          <div className="p-3.5 rounded-2xl bg-[#0b1814]/80 border border-emerald-500/15 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Action Stack</span>
              <RotateCcw className="w-4 h-4 text-amber-400" />
            </div>
            <div className="mt-2 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-white tabular-nums">
                  {undoStack.length} Actions
                </div>
                <div className="text-[11px] text-slate-400 truncate max-w-[110px]">
                  {undoStack[0]?.label || 'No recent actions'}
                </div>
              </div>
              <button
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-30 border border-amber-400/35 text-amber-200 transition-colors shrink-0"
              >
                Undo
              </button>
            </div>
          </div>
        </section>

        {/* Task Progress Tracker (if multi-step routine running) */}
        {taskProgress && (
          <section className="p-4 rounded-2xl bg-emerald-950/35 border border-emerald-500/35 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400 animate-spin" />
                <h2 className="text-sm font-semibold text-white">
                  Executing Routine: {taskProgress.routineTitle}
                </h2>
              </div>
              <span className="text-xs text-emerald-300 font-mono tabular-nums">
                Step {taskProgress.currentStepIndex + 1} of {taskProgress.totalSteps}
              </span>
            </div>
            <div className="w-full bg-white/10 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-emerald-400 h-full transition-all duration-300 rounded-full"
                style={{
                  width: `${((taskProgress.currentStepIndex + 1) / taskProgress.totalSteps) * 100}%`,
                }}
              />
            </div>
            <div className="space-y-1.5 pt-1">
              {taskProgress.steps.map((st, i) => (
                <div key={st.id} className="flex items-center gap-2 text-xs text-slate-300">
                  {i < taskProgress.currentStepIndex ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : i === taskProgress.currentStepIndex ? (
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  )}
                  <span className={i === taskProgress.currentStepIndex ? 'text-emerald-200 font-medium' : ''}>
                    {st.label}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Quick Android Settings & Launchers (Honest intent navigation) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">System Controls & Android Intents</h2>
            <span className="text-xs text-slate-400">Vivo V2065 Native Shortcuts</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              onClick={() => deviceControlManager.openAndroidSetting('wifi')}
              className="p-3 rounded-xl bg-[#0b1814]/80 hover:bg-emerald-950/50 border border-emerald-500/15 flex items-center gap-2.5 transition-colors text-left min-h-[48px]"
            >
              <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">Wi-Fi Settings</div>
                <div className="text-[10px] text-slate-400">Network & IP</div>
              </div>
            </button>

            <button
              onClick={() => deviceControlManager.openAndroidSetting('bluetooth')}
              className="p-3 rounded-xl bg-[#0b1814]/80 hover:bg-emerald-950/50 border border-emerald-500/15 flex items-center gap-2.5 transition-colors text-left min-h-[48px]"
            >
              <Bluetooth className="w-4 h-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">Bluetooth</div>
                <div className="text-[10px] text-slate-400">Headphones & Pair</div>
              </div>
            </button>

            <button
              onClick={() => deviceControlManager.openAndroidSetting('sound')}
              className="p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 flex items-center gap-2.5 transition-colors text-left min-h-[48px]"
            >
              <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">Sound & Volume</div>
                <div className="text-[10px] text-slate-400">Audio Profiles</div>
              </div>
            </button>

            <button
              onClick={() => deviceControlManager.openAndroidSetting('dnd')}
              className="p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 flex items-center gap-2.5 transition-colors text-left min-h-[48px]"
            >
              <Sliders className="w-4 h-4 text-purple-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">Do Not Disturb</div>
                <div className="text-[10px] text-slate-400">Focus Mode</div>
              </div>
            </button>
          </div>
        </section>

        {/* Special Action Strip: Gaming Mode & Emergency SOS */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-purple-950/40 to-slate-900 border border-purple-500/30 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg">🎮</span>
                <h3 className="text-sm font-semibold text-white">BGMI Gaming Routine</h3>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                WakeLock on, DND prompt, aur Battlegrounds Mobile launch
              </p>
            </div>
            <button
              onClick={handleGameMode}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-medium transition-colors shrink-0 shadow-lg shadow-purple-900/40 min-h-[40px] flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Launch</span>
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-950/40 to-slate-900 border border-rose-500/30 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <h3 className="text-sm font-semibold text-white">Emergency SOS</h3>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Immediate direct call to emergency services (112)
              </p>
            </div>
            <button
              onClick={() => deviceControlManager.triggerEmergencySOS('112')}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold transition-colors shrink-0 shadow-lg shadow-rose-900/40 min-h-[40px]"
            >
              Call 112
            </button>
          </div>
        </section>

        {/* Multi-Agent Selector & AI Personality */}
        <section className="p-4 rounded-2xl bg-[#0b1814]/80 border border-emerald-500/15 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">Specialized AI Agents & Tone</h2>
            </div>
            <span className="text-xs text-slate-400">Multi-Agent Intelligence</span>
          </div>

          {/* Agent Mode Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-[#050b09]/70 border border-emerald-500/15 rounded-xl">
            {(
              [
                { id: 'assistant', label: 'General', desc: 'Fast daily tasks' },
                { id: 'researcher', label: 'Google Research', desc: 'Live web citations' },
                { id: 'planner', label: 'Planner', desc: 'Routines & schedules' },
                { id: 'coder', label: 'Coder', desc: 'Tech & debugging' },
                { id: 'writer', label: 'Writer', desc: 'Polished messages' },
              ] as const
            ).map((agent) => (
              <button
                key={agent.id}
                onClick={() => setActiveAgent(agent.id)}
                className={`p-2 rounded-lg text-xs font-medium transition-colors text-center ${
                  activeAgent === agent.id
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <div>{agent.label}</div>
                <div className="text-[10px] text-slate-400">{agent.desc}</div>
              </button>
            ))}
          </div>

          {/* Tone Selector */}
          <div className="flex items-center gap-2 pt-1 text-xs flex-wrap">
            <span className="text-slate-400">Tone:</span>
            {(
              [
                { id: 'jarvis', label: 'JARVIS Classic' },
                { id: 'friendly', label: 'Friendly & Casual' },
                { id: 'concise', label: 'Short & Direct' },
                { id: 'witty', label: 'Witty & Smart' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTone(t.id)}
                className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                  activeTone === t.id
                    ? 'bg-emerald-500/15 text-emerald-200 font-medium border border-emerald-400/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </section>

        {/* Quick Nav: Knowledge Vault & Automations */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={onOpenAutomations}
            className="p-4 rounded-2xl bg-[#0b1814]/80 hover:bg-emerald-950/50 border border-emerald-500/15 text-left transition-colors flex items-center justify-between"
          >
            <div>
              <div className="flex items-center gap-2">
                <BrainCircuit className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Visual Automation Builder</h3>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {routines.length} configured routines · Drag-and-drop actions & custom voice triggers
              </p>
            </div>
            <ExternalLink className="w-4 h-4 text-slate-400" />
          </button>

          <button
            onClick={onOpenVault}
            className="p-4 rounded-2xl bg-[#0b1814]/80 hover:bg-emerald-950/50 border border-emerald-500/15 text-left transition-colors flex items-center justify-between"
          >
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">Knowledge Vault & Tools</h3>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Notes, Expenses, Habits, Goals, Calculator & Meeting Assistant
              </p>
            </div>
            <ExternalLink className="w-4 h-4 text-slate-400" />
          </button>

          {onOpenSelfEvolution && (
            <button
              onClick={() => onOpenSelfEvolution('features')}
              className="sm:col-span-2 p-4 rounded-2xl bg-[#0b1814]/80 hover:bg-emerald-950/50 border border-emerald-500/25 text-left transition-colors flex items-center justify-between"
            >
              <div>
                <div className="flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">Self-Evolution &amp; Auto-Fix Shield</h3>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Voice-coded custom tools, runtime sandbox execution, aur automatic error diagnostics
                </p>
              </div>
              <ExternalLink className="w-4 h-4 text-emerald-400" />
            </button>
          )}
        </section>

        {/* Pending Reminders Card */}
        {reminders.length > 0 && (
          <section className="p-4 rounded-2xl bg-[#0b1814]/80 border border-emerald-500/15 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Upcoming Tasks & Reminders</h2>
              <span className="text-xs text-slate-400">{reminders.length} pending</span>
            </div>
            <div className="space-y-1.5">
              {reminders.slice(0, 3).map((r) => (
                <div key={r.id} className="p-2.5 rounded-xl bg-[#050b09]/70 border border-emerald-500/10 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-slate-200">{r.title}</span>
                  </div>
                  <span className="text-slate-400">
                    {reminderManager.formatReminderTime(r.triggerAt)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
