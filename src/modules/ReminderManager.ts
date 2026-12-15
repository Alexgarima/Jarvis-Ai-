// Gemini / maintainer note: parses explicit reminder times and delegates Android APK scheduling to JarvisAndroid AlarmManager bridge; browser timers are foreground-only.
import { voiceManager } from './VoiceManager';
import { soundEffects } from './SoundEffects';

export interface ReminderItem {
  id: string;
  title: string;
  triggerAt: number;
  createdAt: number;
  status: 'scheduled' | 'triggered' | 'cancelled';
  nativeScheduled: boolean;
  exactAlarm: boolean;
}

const REMINDERS_STORAGE_KEY = 'jarvis_reminders_v2';

class ReminderManager {
  private reminders: ReminderItem[] = [];
  private timers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private listeners: Array<(items: ReminderItem[]) => void> = [];
  private triggerListeners: Array<(item: ReminderItem) => void> = [];

  constructor() {
    this.loadFromStorage();
    this.setupActiveTimers();
    this.setupNativeTriggerListener();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(REMINDERS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.reminders = parsed.filter(
            (r) => r && typeof r.id === 'string' && typeof r.title === 'string'
          );
        }
      }
    } catch (e) {
      console.warn('ReminderManager load notice:', e);
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(this.reminders));
    } catch (e) {
      console.warn('ReminderManager save notice:', e);
    }
    this.notify();
  }

  private notify(): void {
    const list = this.getAllReminders();
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {}
    });
  }

  private setupNativeTriggerListener(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('jarvis-reminder-triggered', (ev: any) => {
      const reminderId = ev?.detail?.reminderId;
      const title = ev?.detail?.title || 'Scheduled Reminder';
      if (reminderId) {
        const found = this.reminders.find((r) => r.id === reminderId);
        if (found && found.status === 'scheduled') {
          this.handleReminderFired(found, true);
          return;
        }
      }
      // Fallback if triggered by ID not in memory
      const adhoc: ReminderItem = {
        id: reminderId || `rem_native_${Date.now()}`,
        title,
        triggerAt: Date.now(),
        createdAt: Date.now(),
        status: 'triggered',
        nativeScheduled: true,
        exactAlarm: true,
      };
      this.triggerListeners.forEach((cb) => cb(adhoc));
    });
  }

  private setupActiveTimers(): void {
    const now = Date.now();
    this.reminders.forEach((rem) => {
      if (rem.status === 'scheduled') {
        if (rem.triggerAt <= now) {
          // Missed while closed — mark triggered if within last 30 mins
          rem.status = 'triggered';
        } else {
          this.armForegroundTimer(rem);
        }
      }
    });
    this.saveToStorage();
  }

  private armForegroundTimer(rem: ReminderItem): void {
    const existingTimer = this.timers.get(rem.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    const delay = Math.max(500, rem.triggerAt - Date.now());
    // Cap timeout at 24 days (max 32-bit signed int ms)
    if (delay > 2_000_000_000) return;

    const timer = setTimeout(() => {
      this.timers.delete(rem.id);
      this.handleReminderFired(rem, false);
    }, delay);

    this.timers.set(rem.id, timer);
  }

  private handleReminderFired(rem: ReminderItem, fromNativeReceiver: boolean): void {
    if (rem.status === 'triggered') return;
    rem.status = 'triggered';
    this.saveToStorage();

    soundEffects.play('activate');

    // Show Web / System Notification if not already shown by Android BroadcastReceiver
    if (!fromNativeReceiver && typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'granted') {
          new Notification('JARVIS Reminder', {
            body: rem.title,
            icon: '/icon-192.png',
          });
        }
      } catch {}
    }

    const spokenMsg = `Boss, aapka reminder hai: ${rem.title}`;
    voiceManager.speak(spokenMsg);

    this.triggerListeners.forEach((cb) => {
      try {
        cb(rem);
      } catch {}
    });
  }

  public subscribe(cb: (items: ReminderItem[]) => void): () => void {
    this.listeners.push(cb);
    cb(this.getAllReminders());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  public onReminderTriggered(cb: (item: ReminderItem) => void): () => void {
    this.triggerListeners.push(cb);
    return () => {
      this.triggerListeners = this.triggerListeners.filter((l) => l !== cb);
    };
  }

  public subscribeTrigger(cb: (item: ReminderItem) => void): () => void {
    return this.onReminderTriggered(cb);
  }

  public formatReminderTime(triggerAt: number): string {
    const d = new Date(triggerAt);
    const now = new Date();
    const isToday =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return isToday ? `Today at ${timeStr}` : `${d.toLocaleDateString()} at ${timeStr}`;
  }

  public isReminderListQuery(rawPrompt: string): boolean {
    const lower = String(rawPrompt || '').toLowerCase();
    return (
      /\b(?:show\s+(?:my\s+)?reminders|list\s+reminders|active\s+reminders|mere\s+(?:active\s+)?reminders|reminders\s+dikhao|kaunse\s+reminder|मेरे\s+रिमाइंडर)\b/i.test(
        lower
      )
    );
  }

  public getAllReminders(): ReminderItem[] {
    return [...this.reminders].sort((a, b) => a.triggerAt - b.triggerAt);
  }

  public getActiveReminders(): ReminderItem[] {
    return this.getAllReminders().filter((r) => r.status === 'scheduled');
  }

  public canScheduleExactAlarms(): boolean {
    if (typeof window !== 'undefined' && (window as any).JarvisAndroid?.canScheduleExactAlarms) {
      try {
        return Boolean((window as any).JarvisAndroid.canScheduleExactAlarms());
      } catch {}
    }
    return true;
  }

  public openExactAlarmSettings(): void {
    if (typeof window !== 'undefined' && (window as any).JarvisAndroid?.openExactAlarmSettings) {
      try {
        (window as any).JarvisAndroid.openExactAlarmSettings();
      } catch {}
    }
  }

  public async scheduleReminder(
    rawTitle: string,
    triggerAtMillis: number
  ): Promise<{
    reminder: ReminderItem;
    duplicate: boolean;
    details: string;
  }> {
    const cleanTitle = (rawTitle || 'Scheduled Task').trim();
    const safeTrigger = Math.max(Date.now() + 3000, triggerAtMillis);
    const normTitle = cleanTitle.toLowerCase().replace(/\s+/g, ' ');

    // Prevent duplicate reminders with same title within a 2-minute window
    const duplicateExisting = this.reminders.find(
      (r) =>
        r.status === 'scheduled' &&
        r.title.toLowerCase().replace(/\s+/g, ' ') === normTitle &&
        Math.abs(r.triggerAt - safeTrigger) < 120_000
    );

    if (duplicateExisting) {
      return {
        reminder: duplicateExisting,
        duplicate: true,
        details: 'Duplicate reminder prevented; existing reminder is already scheduled.',
      };
    }

    // Request browser notification permission if in web environment
    if (
      typeof window !== 'undefined' &&
      !(window as any).JarvisAndroid &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      try {
        await Notification.requestPermission();
      } catch {}
    }

    const id = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let nativeScheduled = false;
    let exactAlarm = false;
    let details = 'Scheduled in-app notification & voice reminder timer.';

    if (
      typeof window !== 'undefined' &&
      (window as any).JarvisAndroid &&
      typeof (window as any).JarvisAndroid.scheduleNativeReminderJson === 'function'
    ) {
      try {
        const resJson = (window as any).JarvisAndroid.scheduleNativeReminderJson(
          id,
          cleanTitle,
          safeTrigger
        );
        const parsed = JSON.parse(resJson || '{}');
        if (parsed.success) {
          nativeScheduled = true;
          exactAlarm = Boolean(parsed.exact);
          details = parsed.details || 'Scheduled native Android AlarmManager notification.';
        }
      } catch (e) {
        console.warn('Native reminder schedule fallback:', e);
      }
    }

    const item: ReminderItem = {
      id,
      title: cleanTitle,
      triggerAt: safeTrigger,
      createdAt: Date.now(),
      status: 'scheduled',
      nativeScheduled,
      exactAlarm,
    };

    this.reminders.push(item);
    this.armForegroundTimer(item);
    this.saveToStorage();

    return {
      reminder: item,
      duplicate: false,
      details,
    };
  }

  public deleteReminder(id: string): boolean {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    if (
      typeof window !== 'undefined' &&
      (window as any).JarvisAndroid &&
      typeof (window as any).JarvisAndroid.cancelNativeReminder === 'function'
    ) {
      try {
        (window as any).JarvisAndroid.cancelNativeReminder(id);
      } catch {}
    }
    const before = this.reminders.length;
    this.reminders = this.reminders.filter((r) => r.id !== id);
    if (this.reminders.length !== before) {
      this.saveToStorage();
      return true;
    }
    return false;
  }

  public clearCompletedReminders(): void {
    this.reminders = this.reminders.filter((r) => r.status === 'scheduled');
    this.saveToStorage();
  }

  /**
   * Parses natural English, Hindi, or Hinglish reminder expressions into { title, triggerAt }
   * Examples:
   * - "Remind me in 10 minutes to drink water"
   * - "5 minute baad dawai lene ka reminder lagao"
   * - "Set a reminder at 7:30 PM to call Papa"
   */
  public parseNaturalReminder(input: string): { title: string; triggerAt: number } | null {
    const text = input
      .replace(/^(?:jarvis|hey jarvis|hello jarvis|ok jarvis)[,\s]*/i, '')
      .trim();

    const lower = text.toLowerCase();
    const isReminderIntent =
      /\b(?:remind\s+me|set\s+(?:a\s+)?reminder|reminder\s+laga(?:o|do|de)|reminder\s+set\s+kar(?:o|do)|yaad\s+dila(?:na|o))\b/i.test(
        lower
      );
    if (!isReminderIntent) return null;

    const now = Date.now();
    let triggerAt: number | null = null; // Never guess a reminder time
    let extractedTitle = text;

    // 1. Relative duration: "in 10 minutes", "5 minute baad", "after 2 hours", "30 seconds me"
    const relMatch = lower.match(
      /(?:in|after)?\s*(\d+)\s*(second|seconds|sec|secs|सेकंड|minute|minutes|min|mins|मिनट|hour|hours|hr|hrs|घंटे|घंटा)\s*(?:baad|me|mein|बाद|में)?/i
    );
    if (relMatch) {
      const amount = parseInt(relMatch[1], 10);
      const unit = relMatch[2].toLowerCase();
      if (unit.startsWith('sec') || unit === 'सेकंड') {
        triggerAt = now + amount * 1000;
      } else if (unit.startsWith('hour') || unit.startsWith('hr') || unit.startsWith('घंट')) {
        triggerAt = now + amount * 3600 * 1000;
      } else {
        triggerAt = now + amount * 60 * 1000;
      }
      extractedTitle = extractedTitle.replace(relMatch[0], ' ');
    } else {
      // 2. Clock time: "at 6:30 pm", "8 baje", "7:15 am par"
      const clockMatch = lower.match(
        /(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)?/i
      );
      if (clockMatch && (clockMatch[2] || clockMatch[3])) {
        let hours = parseInt(clockMatch[1], 10);
        const mins = clockMatch[2] ? parseInt(clockMatch[2], 10) : 0;
        const mer = (clockMatch[3] || '').toLowerCase();
        if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
        if (mer === 'pm' && hours < 12) hours += 12;
        if (mer === 'am' && hours === 12) hours = 0;
        if (mer === 'baje' || mer === 'बजे') {
          if (/shaam|raat|evening|night/i.test(lower) && hours < 12) {
            hours += 12;
          }
        }
        const targetDate = new Date();
        targetDate.setHours(hours, mins, 0, 0);
        if (targetDate.getTime() <= now) {
          targetDate.setDate(targetDate.getDate() + 1);
        }
        triggerAt = targetDate.getTime();
        extractedTitle = extractedTitle.replace(clockMatch[0], ' ');
      }
    }

    // Clean boilerplate reminder words from title
    extractedTitle = extractedTitle
      .replace(
        /\b(?:remind\s+me\s+to|remind\s+me|set\s+a\s+reminder\s+to|set\s+reminder\s+to|set\s+a\s+reminder|set\s+reminder|ka\s+reminder\s+laga(?:o|do|de)|ki\s+reminder\s+laga(?:o|do|de)|reminder\s+laga(?:o|do|de)|reminder\s+set\s+kar(?:o|do)|mujhe\s+yaad\s+dila(?:na|o)|yaad\s+dila(?:na|o)|for|to|ki|ka)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (!extractedTitle) {
      extractedTitle = 'JARVIS Scheduled Reminder';
    }

    // If the user did not provide a time, return null so JARVIS asks instead of
    // silently scheduling an arbitrary five-minute reminder.
    if (triggerAt === null || !Number.isFinite(triggerAt)) return null;

    return {
      title: extractedTitle,
      triggerAt,
    };
  }
}

export const reminderManager = new ReminderManager();
