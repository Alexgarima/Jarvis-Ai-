// ProductivityVaultManager.ts — Personal Knowledge Vault, Expense Tracker, Habit Coach, Goals, Calculator & Meeting Assistant

export interface VaultNote {
  id: string;
  title: string;
  content: string;
  category: 'idea' | 'snippet' | 'link' | 'project' | 'study';
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ExpenseItem {
  id: string;
  amount: number;
  category: 'food' | 'travel' | 'shopping' | 'tech' | 'bills' | 'other';
  description: string;
  timestamp: number;
}

export interface HabitItem {
  id: string;
  title: string;
  streak: number;
  lastCompletedDate: string; // YYYY-MM-DD
  frequency: 'daily' | 'weekdays';
  icon: string;
}

export interface GoalItem {
  id: string;
  title: string;
  targetDate: string;
  progressPercent: number;
  milestones: Array<{ id: string; title: string; completed: boolean }>;
}

export interface MeetingSession {
  id: string;
  title: string;
  recordedAt: number;
  consentGranted: boolean;
  rawTranscript: string;
  summary: string;
  actionItems: string[];
}

const VAULT_NOTES_KEY = 'jarvis_vault_notes_v1';
const EXPENSES_KEY = 'jarvis_expenses_v1';
const HABITS_KEY = 'jarvis_habits_v1';
const GOALS_KEY = 'jarvis_goals_v1';
const MEETINGS_KEY = 'jarvis_meetings_v1';

class ProductivityVaultManager {
  private notes: VaultNote[] = [];
  private expenses: ExpenseItem[] = [];
  private habits: HabitItem[] = [];
  private goals: GoalItem[] = [];
  private meetings: MeetingSession[] = [];
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const n = localStorage.getItem(VAULT_NOTES_KEY);
      if (n) this.notes = JSON.parse(n);
      else {
        this.notes = [
          {
            id: 'note_demo',
            title: 'JARVIS Project Roadmap & Architecture',
            content: 'High-speed AI assistant running on Android 12 (Vivo V2065), dark OLED theme, fast multi-store price check & voice HUD.',
            category: 'project',
            tags: ['jarvis', 'android', 'ai'],
            pinned: true,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ];
        this.saveNotes();
      }

      const exp = localStorage.getItem(EXPENSES_KEY);
      if (exp) this.expenses = JSON.parse(exp);

      const h = localStorage.getItem(HABITS_KEY);
      if (h) this.habits = JSON.parse(h);
      else {
        this.habits = [
          { id: 'h1', title: 'Daily Workout & Exercise', streak: 5, lastCompletedDate: '', frequency: 'daily', icon: '💪' },
          { id: 'h2', title: 'Drink 3L Water', streak: 8, lastCompletedDate: '', frequency: 'daily', icon: '💧' },
          { id: 'h3', title: 'Tech Reading (20 mins)', streak: 3, lastCompletedDate: '', frequency: 'daily', icon: '📖' },
        ];
        this.saveHabits();
      }

      const g = localStorage.getItem(GOALS_KEY);
      if (g) this.goals = JSON.parse(g);
      else {
        this.goals = [
          {
            id: 'g1',
            title: 'Master Mobile AI Assistant Architecture',
            targetDate: '2026-12-31',
            progressPercent: 65,
            milestones: [
              { id: 'm1', title: 'Speech engine & zero-delay audio', completed: true },
              { id: 'm2', title: 'Live price comparison across Indian retailers', completed: true },
              { id: 'm3', title: 'Visual Automation & Hardware Control', completed: true },
              { id: 'm4', title: 'Production App release', completed: false },
            ],
          },
        ];
        this.saveGoals();
      }

      const m = localStorage.getItem(MEETINGS_KEY);
      if (m) this.meetings = JSON.parse(m);
    } catch {}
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

  // --- Notes & Vault ---
  public getNotes(): VaultNote[] {
    return [...this.notes].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt);
  }

  public addNote(note: Omit<VaultNote, 'id' | 'createdAt' | 'updatedAt'>): VaultNote {
    const newNote: VaultNote = {
      ...note,
      id: 'vault_' + Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.notes.unshift(newNote);
    this.saveNotes();
    return newNote;
  }

  public updateNote(id: string, updates: Partial<VaultNote>): void {
    const idx = this.notes.findIndex((n) => n.id === id);
    if (idx !== -1) {
      this.notes[idx] = { ...this.notes[idx], ...updates, updatedAt: Date.now() };
      this.saveNotes();
    }
  }

  public deleteNote(id: string): void {
    this.notes = this.notes.filter((n) => n.id !== id);
    this.saveNotes();
  }

  private saveNotes(): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(VAULT_NOTES_KEY, JSON.stringify(this.notes));
    }
    this.notify();
  }

  // --- Expenses ---
  public getExpenses(): ExpenseItem[] {
    return [...this.expenses].sort((a, b) => b.timestamp - a.timestamp);
  }

  public addExpense(amount: number, category: ExpenseItem['category'], description: string): ExpenseItem {
    const exp: ExpenseItem = {
      id: 'exp_' + Date.now(),
      amount: Math.abs(amount),
      category,
      description: description.trim(),
      timestamp: Date.now(),
    };
    this.expenses.unshift(exp);
    this.saveExpenses();
    return exp;
  }

  public deleteExpense(id: string): void {
    this.expenses = this.expenses.filter((e) => e.id !== id);
    this.saveExpenses();
  }

  public getExpenseSummary(): { total: number; byCategory: Record<string, number> } {
    let total = 0;
    const byCategory: Record<string, number> = {};
    for (const item of this.expenses) {
      total += item.amount;
      byCategory[item.category] = (byCategory[item.category] || 0) + item.amount;
    }
    return { total, byCategory };
  }

  private saveExpenses(): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(EXPENSES_KEY, JSON.stringify(this.expenses));
    }
    this.notify();
  }

  // --- Habits ---
  public getHabits(): HabitItem[] {
    return [...this.habits];
  }

  public toggleHabitToday(id: string): boolean {
    const today = new Date().toISOString().split('T')[0];
    const h = this.habits.find((item) => item.id === id);
    if (!h) return false;

    if (h.lastCompletedDate === today) {
      // Uncheck today
      h.lastCompletedDate = '';
      h.streak = Math.max(0, h.streak - 1);
    } else {
      // Check today
      h.lastCompletedDate = today;
      h.streak += 1;
    }
    this.saveHabits();
    return true;
  }

  public addHabit(title: string, icon: string = '✨'): HabitItem {
    const h: HabitItem = {
      id: 'habit_' + Date.now(),
      title: title.trim(),
      streak: 0,
      lastCompletedDate: '',
      frequency: 'daily',
      icon,
    };
    this.habits.push(h);
    this.saveHabits();
    return h;
  }

  public deleteHabit(id: string): void {
    this.habits = this.habits.filter((h) => h.id !== id);
    this.saveHabits();
  }

  private saveHabits(): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(HABITS_KEY, JSON.stringify(this.habits));
    }
    this.notify();
  }

  // --- Goals ---
  public getGoals(): GoalItem[] {
    return [...this.goals];
  }

  public toggleMilestone(goalId: string, milestoneId: string): void {
    const g = this.goals.find((goal) => goal.id === goalId);
    if (!g) return;
    const m = g.milestones.find((ms) => ms.id === milestoneId);
    if (m) {
      m.completed = !m.completed;
      const completedCount = g.milestones.filter((item) => item.completed).length;
      g.progressPercent = Math.round((completedCount / g.milestones.length) * 100);
      this.saveGoals();
    }
  }

  private saveGoals(): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(GOALS_KEY, JSON.stringify(this.goals));
    }
    this.notify();
  }

  // --- Meeting Assistant ---
  public getMeetings(): MeetingSession[] {
    return [...this.meetings].sort((a, b) => b.recordedAt - a.recordedAt);
  }

  public saveMeeting(session: Omit<MeetingSession, 'id' | 'recordedAt'>): MeetingSession {
    const newSession: MeetingSession = {
      ...session,
      id: 'meeting_' + Date.now(),
      recordedAt: Date.now(),
    };
    this.meetings.unshift(newSession);
    if (typeof window !== 'undefined') {
      localStorage.setItem(MEETINGS_KEY, JSON.stringify(this.meetings));
    }
    this.notify();
    return newSession;
  }

  // --- Offline Quick Calculator & Unit Converter ---
  private evaluateSafeArithmetic(expr: string): number {
    const tokens = expr.match(/\d+(?:\.\d+)?|\.\d+|[+\-*/()%]/g);
    if (!tokens || tokens.join('') !== expr.replace(/\s+/g, '')) {
      throw new Error('Invalid tokens');
    }
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpression = (): number => {
      let left = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parseFactor();
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = consume();
        const right = parseFactor();
        if (op === '*') left *= right;
        else if (op === '/') {
          if (right === 0) throw new Error('Division by zero');
          left /= right;
        } else {
          if (right === 0) throw new Error('Modulo by zero');
          left %= right;
        }
      }
      return left;
    };

    const parseFactor = (): number => {
      const tok = peek();
      if (tok === '+' || tok === '-') {
        consume();
        const val = parseFactor();
        return tok === '-' ? -val : val;
      }
      if (tok === '(') {
        consume();
        const val = parseExpression();
        if (consume() !== ')') throw new Error('Mismatched parenthesis');
        return val;
      }
      if (tok !== undefined && /^\d*(?:\.\d+)?$/.test(tok) && tok !== '' && tok !== '.') {
        consume();
        return Number(tok);
      }
      throw new Error('Unexpected token');
    };

    const result = parseExpression();
    if (pos !== tokens.length) throw new Error('Trailing tokens');
    return result;
  }

  public calculateQuickMath(expression: string): { result: string | null; formatted: string } {
    try {
      const sanitized = expression.replace(/[^0-9+\-*/().% ]/g, '').trim();
      if (!sanitized) return { result: null, formatted: 'Invalid expression' };

      const evalResult = this.evaluateSafeArithmetic(sanitized);
      if (typeof evalResult === 'number' && !isNaN(evalResult) && isFinite(evalResult)) {
        return {
          result: String(evalResult),
          formatted: `${sanitized} = ${evalResult}`,
        };
      }
    } catch {}
    return { result: null, formatted: 'Could not compute' };
  }

  public convertUnits(value: number, from: string, to: string): { converted: number; label: string } {
    const f = from.toLowerCase().trim();
    const t = to.toLowerCase().trim();

    // Length
    if ((f === 'km' || f === 'kilometer') && (t === 'mile' || t === 'miles')) {
      return { converted: Math.round(value * 0.621371 * 100) / 100, label: `${value} km = ${(value * 0.621371).toFixed(2)} miles` };
    }
    if ((f === 'mile' || f === 'miles') && (t === 'km' || t === 'kilometer')) {
      return { converted: Math.round(value * 1.60934 * 100) / 100, label: `${value} miles = ${(value * 1.60934).toFixed(2)} km` };
    }

    // Weight
    if ((f === 'kg' || f === 'kilogram') && (t === 'lb' || t === 'lbs' || t === 'pound')) {
      return { converted: Math.round(value * 2.20462 * 100) / 100, label: `${value} kg = ${(value * 2.20462).toFixed(2)} lbs` };
    }
    if ((f === 'lb' || f === 'lbs' || f === 'pound') && (t === 'kg' || t === 'kilogram')) {
      return { converted: Math.round((value / 2.20462) * 100) / 100, label: `${value} lbs = ${(value / 2.20462).toFixed(2)} kg` };
    }

    // Temperature
    if (f === 'c' || f === 'celsius') {
      const fahr = (value * 9) / 5 + 32;
      return { converted: Math.round(fahr * 10) / 10, label: `${value}°C = ${fahr.toFixed(1)}°F` };
    }
    if (f === 'f' || f === 'fahrenheit') {
      const cel = ((value - 32) * 5) / 9;
      return { converted: Math.round(cel * 10) / 10, label: `${value}°F = ${cel.toFixed(1)}°C` };
    }

    // Currency approximate standard (USD / INR / EUR)
    if (f === 'usd' && t === 'inr') {
      return { converted: Math.round(value * 86.8), label: `$${value} USD ≈ ₹${Math.round(value * 86.8)} INR` };
    }
    if (f === 'inr' && t === 'usd') {
      return { converted: Math.round((value / 86.8) * 100) / 100, label: `₹${value} INR ≈ $${(value / 86.8).toFixed(2)} USD` };
    }

    return { converted: value, label: `${value} ${from} = ${value} ${to}` };
  }
}

export const productivityVaultManager = new ProductivityVaultManager();
