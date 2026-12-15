// AutomationBuilderModal.tsx — Visual Automation Builder & Custom Voice Command Creator
import React, { useState, useEffect } from 'react';
import {
  BrainCircuit,
  Plus,
  Play,
  Trash2,
  CheckCircle2,
  Clock,
  Sparkles,
  X,
  Volume2,
  Smartphone,
  Flame,
  Sun,
  Sliders,
  Check,
  Music,
  Bell,
} from 'lucide-react';
import {
  automationManager,
  AutomationRoutine,
  AutomationStep,
  CustomVoiceCommand,
} from '../modules/AutomationManager';
import { deviceControlManager } from '../modules/DeviceControlManager';
import { offlineMusicManager } from '../modules/OfflineMusicManager';
import { reminderManager } from '../modules/ReminderManager';

interface AutomationBuilderModalProps {
  onClose: () => void;
  onSpeak: (text: string) => void;
}

export const AutomationBuilderModal: React.FC<AutomationBuilderModalProps> = ({ onClose, onSpeak }) => {
  const [routines, setRoutines] = useState<AutomationRoutine[]>(() => automationManager.getRoutines());
  const [commands, setCommands] = useState<CustomVoiceCommand[]>(() => automationManager.getCustomCommands());
  const [activeTab, setActiveTab] = useState<'routines' | 'commands' | 'new_routine'>('routines');

  // New Routine Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTriggerValue, setNewTriggerValue] = useState('');
  const [newSteps, setNewSteps] = useState<AutomationStep[]>([
    { id: 'step_1', label: 'Screen Wake Lock ON', actionType: 'wake_lock', payload: { active: true } },
  ]);

  // New Command Form State
  const [newPhrase, setNewPhrase] = useState('');
  const [newCmdTarget, setNewCmdTarget] = useState(routines[0]?.id || 'routine_morning');

  // Execution state
  const [runningRoutineId, setRunningRoutineId] = useState<string | null>(null);
  const [currentRunningStepIndex, setCurrentRunningStepIndex] = useState<number>(-1);

  useEffect(() => {
    const unsub = automationManager.subscribe(() => {
      setRoutines(automationManager.getRoutines());
      setCommands(automationManager.getCustomCommands());
    });
    return () => unsub();
  }, []);

  const handleRunRoutine = async (routine: AutomationRoutine) => {
    setRunningRoutineId(routine.id);
    automationManager.setTaskProgress(routine.title, 0, routine.steps.length, routine.steps, true);

    for (let i = 0; i < routine.steps.length; i++) {
      setCurrentRunningStepIndex(i);
      automationManager.setTaskProgress(routine.title, i, routine.steps.length, routine.steps, true);
      const step = routine.steps[i];

      // Execute Step Action
      if (step.actionType === 'toggle_torch') {
        await deviceControlManager.toggleFlashlight(step.payload?.active ?? true);
      } else if (step.actionType === 'wake_lock') {
        await deviceControlManager.toggleWakeLock(step.payload?.active ?? true);
      } else if (step.actionType === 'dnd_setting') {
        deviceControlManager.openAndroidSetting('dnd');
      } else if (step.actionType === 'open_setting') {
        deviceControlManager.openAndroidSetting(step.payload?.target || 'settings');
      } else if (step.actionType === 'speak_message') {
        onSpeak(step.payload?.text || `Executing ${step.label}`);
      } else if (step.actionType === 'play_music') {
        offlineMusicManager.syncFromAndroidMediaStore(false);
        if (offlineMusicManager.getTracks().length > 0) {
          await offlineMusicManager.play();
        }
      } else if (step.actionType === 'set_reminder') {
        const delayMin = Number(step.payload?.minutes) || 15;
        await reminderManager.scheduleReminder(
          step.payload?.title || `${routine.title} Reminder`,
          Date.now() + delayMin * 60_000
        );
      } else if (step.actionType === 'launch_app' && step.payload?.packageName) {
        window.location.href = `intent:#Intent;package=${step.payload.packageName};action=android.intent.action.MAIN;end`;
      }

      await new Promise((r) => setTimeout(r, 600));
    }

    setRunningRoutineId(null);
    setCurrentRunningStepIndex(-1);
    automationManager.clearTaskProgress();
  };

  const handleAddStepToNewRoutine = (type: AutomationStep['actionType']) => {
    const labels: Record<AutomationStep['actionType'], string> = {
      wake_lock: 'Screen Wake Lock ON',
      toggle_torch: 'Toggle Flashlight Torch',
      dnd_setting: 'Do Not Disturb Settings',
      open_setting: 'Open Android Settings',
      speak_message: 'Speak Voice Notification',
      launch_app: 'Launch BGMI / App',
      play_music: 'Resume Music Player',
      set_reminder: 'Create Daily Reminder',
    };

    setNewSteps((prev) => [
      ...prev,
      {
        id: 'step_' + Date.now(),
        label: labels[type] || 'Step Action',
        actionType: type,
        payload: {},
      },
    ]);
  };

  const handleSaveNewRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    automationManager.addRoutine({
      title: newTitle.trim(),
      description: newDesc.trim() || 'Custom user created routine',
      icon: '⚡',
      triggerType: 'voice',
      triggerValue: newTriggerValue.trim() || newTitle.trim(),
      steps: newSteps,
      enabled: true,
    });

    setNewTitle('');
    setNewDesc('');
    setNewTriggerValue('');
    setNewSteps([{ id: 'step_1', label: 'Screen Wake Lock ON', actionType: 'wake_lock', payload: { active: true } }]);
    setActiveTab('routines');
  };

  const handleAddCustomCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhrase.trim()) return;
    automationManager.addCustomCommand(newPhrase.trim(), 'run_routine', newCmdTarget);
    setNewPhrase('');
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#050b09]/95 text-white backdrop-blur-xl overflow-hidden font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-emerald-900/50 bg-[#07110e]/85 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
            <BrainCircuit className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">Visual Automations</h1>
            <p className="text-[11px] text-slate-400">Routines, Workflows & Custom Voice Commands</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          aria-label="Close Automations"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-4 sm:px-6 py-2 border-b border-white/10 bg-white/[0.02]">
        <button
          onClick={() => setActiveTab('routines')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
            activeTab === 'routines'
              ? 'bg-white/10 text-white border border-white/20'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Active Routines ({routines.length})
        </button>
        <button
          onClick={() => setActiveTab('commands')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
            activeTab === 'commands'
              ? 'bg-white/10 text-white border border-white/20'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Voice Commands ({commands.length})
        </button>
        <button
          onClick={() => setActiveTab('new_routine')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1 ${
            activeTab === 'new_routine'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Workflow</span>
        </button>
      </div>

      {/* Content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 max-w-4xl mx-auto w-full space-y-4">
        {/* ROUTINES LIST TAB */}
        {activeTab === 'routines' && (
          <div className="space-y-3">
            {routines.map((routine) => {
              const isRunning = runningRoutineId === routine.id;
              return (
                <div
                  key={routine.id}
                  className={`p-4 rounded-2xl border transition-colors ${
                    isRunning
                      ? 'bg-emerald-950/30 border-emerald-500/40'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="text-2xl mt-0.5">{routine.icon}</div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-white">{routine.title}</h3>
                          {routine.isBuiltIn && (
                            <span className="text-[10px] text-slate-400 font-medium">Built-in</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">{routine.description}</p>
                        <div className="text-[11px] text-emerald-400 mt-1 font-mono">
                          Trigger: "{routine.triggerValue}"
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => handleRunRoutine(routine)}
                        disabled={isRunning}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 transition-colors shadow-lg shadow-emerald-950/40 min-h-[36px]"
                      >
                        <Play className="w-3 h-3" />
                        <span>{isRunning ? 'Running...' : 'Run'}</span>
                      </button>

                      {!routine.isBuiltIn && (
                        <button
                          onClick={() => automationManager.deleteRoutine(routine.id)}
                          className="w-9 h-9 rounded-xl bg-white/5 hover:bg-rose-950/40 border border-white/10 hover:border-rose-500/30 text-slate-400 hover:text-rose-400 flex items-center justify-center transition-colors"
                          aria-label="Delete routine"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Steps Block Sequence */}
                  <div className="mt-3.5 pt-3 border-t border-white/5 space-y-1.5">
                    <div className="text-[11px] text-slate-500 font-medium">Execution Steps:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {routine.steps.map((st, i) => {
                        const isCurrent = isRunning && currentRunningStepIndex === i;
                        const isDone = isRunning && currentRunningStepIndex > i;
                        return (
                          <div
                            key={st.id}
                            className={`px-2.5 py-1 rounded-lg text-xs flex items-center gap-1.5 border ${
                              isCurrent
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                                : isDone
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                                : 'bg-white/[0.02] text-slate-300 border-white/5'
                            }`}
                          >
                            <span className="text-[10px] text-slate-500 font-mono">{i + 1}.</span>
                            <span>{st.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* CUSTOM COMMANDS TAB */}
        {activeTab === 'commands' && (
          <div className="space-y-4">
            {/* Create Command Form */}
            <form
              onSubmit={handleAddCustomCommand}
              className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3"
            >
              <h3 className="text-sm font-semibold text-white">Create Custom Voice Trigger</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={newPhrase}
                  onChange={(e) => setNewPhrase(e.target.value)}
                  placeholder="e.g. Shuru karo"
                  className="sm:col-span-2 px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
                <select
                  value={newCmdTarget}
                  onChange={(e) => setNewCmdTarget(e.target.value)}
                  className="px-3 py-2 bg-[#07110e] border border-white/10 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-400"
                >
                  {routines.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={!newPhrase.trim()}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-medium transition-colors"
              >
                Add Voice Command
              </button>
            </form>

            {/* List */}
            <div className="space-y-2">
              {commands.map((cmd) => {
                const targetRoutine = routines.find((r) => r.id === cmd.targetId);
                return (
                  <div
                    key={cmd.id}
                    className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">"{cmd.phrase}"</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Triggers Routine: <span className="text-emerald-300">{targetRoutine?.title || cmd.targetId}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => automationManager.deleteCustomCommand(cmd.id)}
                      className="text-slate-500 hover:text-rose-400 p-1.5 transition-colors"
                      aria-label="Delete command"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* NEW WORKFLOW BUILDER TAB */}
        {activeTab === 'new_routine' && (
          <form onSubmit={handleSaveNewRoutine} className="space-y-4">
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <h3 className="text-sm font-semibold text-white">Routine Details</h3>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Workflow Title</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Gym Workout Routine"
                  className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Description</label>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="e.g. Full brightness, high volume aur workout affirmations"
                  className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Voice Trigger Phrase</label>
                <input
                  type="text"
                  value={newTriggerValue}
                  onChange={(e) => setNewTriggerValue(e.target.value)}
                  placeholder="e.g. Gym time"
                  className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            {/* Step Blocks */}
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Workflow Action Blocks ({newSteps.length})</h3>
                <span className="text-xs text-slate-400">Sequential Execution</span>
              </div>

              <div className="space-y-2">
                {newSteps.map((st, i) => (
                  <div
                    key={st.id}
                    className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-white/10 text-[11px] font-mono flex items-center justify-center text-slate-300">
                        {i + 1}
                      </span>
                      <span className="text-xs font-medium text-white">{st.label}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewSteps((prev) => prev.filter((item) => item.id !== st.id))}
                      className="text-slate-500 hover:text-rose-400 p-1"
                      aria-label="Remove step"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Add Block Palette */}
              <div className="pt-2">
                <div className="text-[11px] text-slate-400 mb-2">Tap to add action block:</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('wake_lock')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Sun className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Wake Lock</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('toggle_torch')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    <span>Torch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('dnd_setting')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Sliders className="w-3.5 h-3.5 text-purple-400" />
                    <span>DND</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('speak_message')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Voice Message</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('open_setting')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-sky-400" />
                    <span>Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('play_music')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Music className="w-3.5 h-3.5 text-pink-400" />
                    <span>Play Music</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddStepToNewRoutine('set_reminder')}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Bell className="w-3.5 h-3.5 text-amber-300" />
                    <span>15m Reminder</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={!newTitle.trim()}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-semibold transition-colors shadow-lg shadow-emerald-950/40"
              >
                Save Automation Routine
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('routines')}
                className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-slate-300 rounded-xl text-xs transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
