// AutomationManager.ts — Visual Automation Builder, Custom Routines, Multi-step Task Tracker & Custom Commands

export interface AutomationStep {
  id: string;
  label: string;
  actionType:
    | 'launch_app'
    | 'toggle_torch'
    | 'wake_lock'
    | 'open_setting'
    | 'speak_message'
    | 'play_music'
    | 'set_reminder'
    | 'dnd_setting';
  payload?: Record<string, any>;
  status?: 'pending' | 'running' | 'completed' | 'failed';
}

export interface AutomationRoutine {
  id: string;
  title: string;
  description: string;
  icon: string;
  triggerType: 'voice' | 'time' | 'battery' | 'manual';
  triggerValue: string; // e.g. "Good morning", "07:00", "battery_low"
  steps: AutomationStep[];
  enabled: boolean;
  isBuiltIn?: boolean;
}

export interface CustomVoiceCommand {
  id: string;
  phrase: string;
  actionType: 'run_routine' | 'open_app' | 'speak' | 'custom_prompt';
  targetId: string;
  createdAt: number;
}

const ROUTINES_STORAGE_KEY = 'jarvis_automation_routines_v1';
const COMMANDS_STORAGE_KEY = 'jarvis_custom_commands_v1';

class AutomationManager {
  private routines: AutomationRoutine[] = [];
  private customCommands: CustomVoiceCommand[] = [];
  private activeTaskProgress: {
    routineTitle: string;
    currentStepIndex: number;
    totalSteps: number;
    steps: AutomationStep[];
    isRunning: boolean;
  } | null = null;
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const rawRoutines = localStorage.getItem(ROUTINES_STORAGE_KEY);
      if (rawRoutines) {
        this.routines = JSON.parse(rawRoutines);
      } else {
        this.routines = this.getInitialBuiltInRoutines();
        this.saveRoutines();
      }

      const rawCommands = localStorage.getItem(COMMANDS_STORAGE_KEY);
      if (rawCommands) {
        this.customCommands = JSON.parse(rawCommands);
      } else {
        this.customCommands = [
          {
            id: 'cmd_morning',
            phrase: 'Good morning JARVIS',
            actionType: 'run_routine',
            targetId: 'routine_morning',
            createdAt: Date.now(),
          },
          {
            id: 'cmd_game',
            phrase: 'Game shuru karo',
            actionType: 'run_routine',
            targetId: 'routine_game',
            createdAt: Date.now(),
          },
        ];
        this.saveCommands();
      }
    } catch {
      this.routines = this.getInitialBuiltInRoutines();
    }
  }

  private saveRoutines(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(ROUTINES_STORAGE_KEY, JSON.stringify(this.routines));
    } catch {}
    this.notify();
  }

  private saveCommands(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(COMMANDS_STORAGE_KEY, JSON.stringify(this.customCommands));
    } catch {}
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((cb) => {
      try {
        cb();
      } catch {}
    });
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private getInitialBuiltInRoutines(): AutomationRoutine[] {
    return [
      {
        id: 'routine_morning',
        title: 'Morning Briefing',
        description: 'Subah ki taaza update, battery status, weather aur daily tasks recap',
        icon: '🌅',
        triggerType: 'voice',
        triggerValue: 'Good morning',
        enabled: true,
        isBuiltIn: true,
        steps: [
          { id: 'm1', label: 'Battery level check', actionType: 'speak_message', payload: { text: 'Checking battery status...' } },
          { id: 'm2', label: 'Today pending reminders', actionType: 'speak_message', payload: { text: 'Scanning reminders...' } },
          { id: 'm3', label: 'Briefing audio speech', actionType: 'speak_message', payload: { text: 'Subah bakhair, Boss! Naya din shuru ho chuka hai.' } },
        ],
      },
      {
        id: 'routine_game',
        title: 'BGMI & Gaming Mode',
        description: 'Screen Wake Lock active karo, DND prompt do aur BGMI launch karo',
        icon: '🎮',
        triggerType: 'voice',
        triggerValue: 'Game mode on',
        enabled: true,
        isBuiltIn: true,
        steps: [
          { id: 'g1', label: 'Screen Wake Lock ON', actionType: 'wake_lock', payload: { active: true } },
          { id: 'g2', label: 'Do Not Disturb Settings', actionType: 'dnd_setting', payload: { setting: 'dnd' } },
          { id: 'g3', label: 'Launch BGMI Game', actionType: 'launch_app', payload: { packageName: 'com.pubg.imobile' } },
        ],
      },
      {
        id: 'routine_study',
        title: 'Study & Focus Mode',
        description: 'DND alert aur 45 minute concentration session timer',
        icon: '📚',
        triggerType: 'manual',
        triggerValue: 'Study time',
        enabled: true,
        isBuiltIn: true,
        steps: [
          { id: 's1', label: 'DND Settings open', actionType: 'dnd_setting', payload: { setting: 'dnd' } },
          { id: 's2', label: 'Focus affirmation speech', actionType: 'speak_message', payload: { text: 'Focus session shuru. Dhyan padhai par lagaiye, Boss.' } },
        ],
      },
      {
        id: 'routine_night',
        title: 'Night & Sleep Routine',
        description: 'Display brightness low karo, torch off karo aur kal ke kaam yaad dilao',
        icon: '🌙',
        triggerType: 'voice',
        triggerValue: 'Good night',
        enabled: true,
        isBuiltIn: true,
        steps: [
          { id: 'n1', label: 'Flashlight Band', actionType: 'toggle_torch', payload: { active: false } },
          { id: 'n2', label: 'Display Settings check', actionType: 'open_setting', payload: { target: 'display' } },
          { id: 'n3', label: 'Good night wish', actionType: 'speak_message', payload: { text: 'Shubh ratri Boss! Device charging par lagana na bhoolein.' } },
        ],
      },
    ];
  }

  // --- Routine CRUD ---
  public getRoutines(): AutomationRoutine[] {
    return [...this.routines];
  }

  public getRoutineById(id: string): AutomationRoutine | undefined {
    return this.routines.find((r) => r.id === id);
  }

  public toggleRoutine(id: string): void {
    const r = this.routines.find((item) => item.id === id);
    if (r) {
      r.enabled = !r.enabled;
      this.saveRoutines();
    }
  }

  public addRoutine(routine: Omit<AutomationRoutine, 'id'>): AutomationRoutine {
    const newRoutine: AutomationRoutine = {
      ...routine,
      id: 'routine_' + Date.now(),
      isBuiltIn: false,
    };
    this.routines.push(newRoutine);
    this.saveRoutines();
    return newRoutine;
  }

  public updateRoutine(id: string, updates: Partial<AutomationRoutine>): void {
    const idx = this.routines.findIndex((r) => r.id === id);
    if (idx !== -1) {
      this.routines[idx] = { ...this.routines[idx], ...updates };
      this.saveRoutines();
    }
  }

  public deleteRoutine(id: string): void {
    this.routines = this.routines.filter((r) => r.id !== id);
    this.saveRoutines();
  }

  // --- Custom Commands ---
  public getCustomCommands(): CustomVoiceCommand[] {
    return [...this.customCommands];
  }

  public addCustomCommand(phrase: string, actionType: CustomVoiceCommand['actionType'], targetId: string): CustomVoiceCommand {
    const cmd: CustomVoiceCommand = {
      id: 'cmd_' + Date.now(),
      phrase: phrase.trim(),
      actionType,
      targetId,
      createdAt: Date.now(),
    };
    this.customCommands.push(cmd);
    this.saveCommands();
    return cmd;
  }

  public deleteCustomCommand(id: string): void {
    this.customCommands = this.customCommands.filter((c) => c.id !== id);
    this.saveCommands();
  }

  public matchCustomCommand(spokenText: string): CustomVoiceCommand | null {
    const clean = spokenText.toLowerCase().trim();
    return (
      this.customCommands.find((c) => {
        const p = c.phrase.toLowerCase().trim();
        return clean.includes(p) || p.includes(clean);
      }) || null
    );
  }

  // --- Task Progress Tracker ---
  public getActiveTaskProgress() {
    return this.activeTaskProgress ? { ...this.activeTaskProgress } : null;
  }

  public setTaskProgress(
    routineTitle: string,
    currentStepIndex: number,
    totalSteps: number,
    steps: AutomationStep[],
    isRunning: boolean
  ): void {
    this.activeTaskProgress = {
      routineTitle,
      currentStepIndex,
      totalSteps,
      steps: [...steps],
      isRunning,
    };
    this.notify();
  }

  public clearTaskProgress(): void {
    this.activeTaskProgress = null;
    this.notify();
  }
}

export const automationManager = new AutomationManager();
