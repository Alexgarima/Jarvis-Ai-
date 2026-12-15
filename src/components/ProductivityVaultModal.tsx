// ProductivityVaultModal.tsx — Knowledge Vault, Expense Tracker, Habits, Goals, Calculator & Meeting Assistant
import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  BookOpen,
  DollarSign,
  CheckCircle2,
  Target,
  Calculator,
  Mic,
  Plus,
  Trash2,
  Search,
  X,
  Copy,
  Check,
  TrendingUp,
  Flame,
  ArrowRightLeft,
  FileText,
} from 'lucide-react';
import {
  productivityVaultManager,
  VaultNote,
  ExpenseItem,
  HabitItem,
  GoalItem,
  MeetingSession,
} from '../modules/ProductivityVaultManager';

interface ProductivityVaultModalProps {
  onClose: () => void;
  onSpeak: (text: string) => void;
}

export const ProductivityVaultModal: React.FC<ProductivityVaultModalProps> = ({ onClose, onSpeak }) => {
  const [activeTab, setActiveTab] = useState<'vault' | 'expenses' | 'habits' | 'goals' | 'calc' | 'meetings'>('vault');

  // Vault Notes State
  const [notes, setNotes] = useState<VaultNote[]>(() => productivityVaultManager.getNotes());
  const [noteSearch, setNoteSearch] = useState('');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [newNoteCat, setNewNoteCat] = useState<VaultNote['category']>('idea');

  // Expenses State
  const [expenses, setExpenses] = useState<ExpenseItem[]>(() => productivityVaultManager.getExpenses());
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseItem['category']>('food');

  // Habits State
  const [habits, setHabits] = useState<HabitItem[]>(() => productivityVaultManager.getHabits());
  const [newHabitTitle, setNewHabitTitle] = useState('');

  // Goals State
  const [goals, setGoals] = useState<GoalItem[]>(() => productivityVaultManager.getGoals());

  // Calculator State
  const [calcInput, setCalcInput] = useState('');
  const [calcOutput, setCalcOutput] = useState<string | null>(null);
  const [convertVal, setConvertVal] = useState('10');
  const [convertFrom, setConvertFrom] = useState('km');
  const [convertTo, setConvertTo] = useState('mile');
  const [convertResult, setConvertResult] = useState('');

  // Meeting Assistant State
  const [meetings, setMeetings] = useState<MeetingSession[]>(() => productivityVaultManager.getMeetings());
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingTranscript, setMeetingTranscript] = useState('');
  const [meetingConsent, setMeetingConsent] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = productivityVaultManager.subscribe(() => {
      setNotes(productivityVaultManager.getNotes());
      setExpenses(productivityVaultManager.getExpenses());
      setHabits(productivityVaultManager.getHabits());
      setGoals(productivityVaultManager.getGoals());
      setMeetings(productivityVaultManager.getMeetings());
    });
    return () => unsub();
  }, []);

  // Handlers
  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim()) return;
    productivityVaultManager.addNote({
      title: newNoteTitle.trim(),
      content: newNoteContent.trim(),
      category: newNoteCat,
      tags: [newNoteCat],
      pinned: false,
    });
    setNewNoteTitle('');
    setNewNoteContent('');
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(expAmount);
    if (!val || isNaN(val)) return;
    productivityVaultManager.addExpense(val, expCategory, expDesc.trim() || 'Expense');
    setExpAmount('');
    setExpDesc('');
  };

  const handleAddHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHabitTitle.trim()) return;
    productivityVaultManager.addHabit(newHabitTitle.trim());
    setNewHabitTitle('');
  };

  const handleRunCalc = (e: React.FormEvent) => {
    e.preventDefault();
    const res = productivityVaultManager.calculateQuickMath(calcInput);
    setCalcOutput(res.formatted);
  };

  const handleRunConvert = () => {
    const v = parseFloat(convertVal) || 0;
    const res = productivityVaultManager.convertUnits(v, convertFrom, convertTo);
    setConvertResult(res.label);
  };

  const handleSaveMeeting = (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingTitle.trim() || !meetingConsent) return;

    // Generate basic summary & action items
    const lines = meetingTranscript.split('\n').filter((l) => l.trim().length > 0);
    const summary = lines.slice(0, 3).join('. ') || 'Meeting transcription captured successfully.';
    const actionItems = lines
      .filter((l) => /action|task|karna|do|next|assign/i.test(l))
      .map((l) => l.trim());

    productivityVaultManager.saveMeeting({
      title: meetingTitle.trim(),
      consentGranted: true,
      rawTranscript: meetingTranscript,
      summary,
      actionItems: actionItems.length > 0 ? actionItems : ['Review notes and align with team.'],
    });

    setMeetingTitle('');
    setMeetingTranscript('');
    setMeetingConsent(false);
  };

  const filteredNotes = notes.filter((n) => {
    const q = noteSearch.toLowerCase().trim();
    if (!q) return true;
    return n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q) || n.category.includes(q);
  });

  const expenseSummary = productivityVaultManager.getExpenseSummary();

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#050b09]/95 text-white backdrop-blur-xl overflow-hidden font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-emerald-900/50 bg-[#07110e]/80 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-amber-400" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">Knowledge Vault & Tools</h1>
            <p className="text-[11px] text-slate-400">Notes, Expenses, Habits, Goals & Meetings</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          aria-label="Close Vault"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Tab Navigation */}
      <div className="flex items-center gap-1 px-4 sm:px-6 py-2 border-b border-white/10 bg-white/[0.02] overflow-x-auto">
        {(
          [
            { id: 'vault', label: 'Vault Notes', icon: BookOpen },
            { id: 'expenses', label: 'Expense Tracker', icon: DollarSign },
            { id: 'habits', label: 'Habit Coach', icon: Flame },
            { id: 'goals', label: 'Goals', icon: Target },
            { id: 'calc', label: 'Calculator & Convert', icon: Calculator },
            { id: 'meetings', label: 'Meeting Assistant', icon: Mic },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 max-w-4xl mx-auto w-full space-y-4">
        {/* VAULT NOTES TAB */}
        {activeTab === 'vault' && (
          <div className="space-y-4">
            {/* Search Bar */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
              <input
                type="text"
                value={noteSearch}
                onChange={(e) => setNoteSearch(e.target.value)}
                placeholder="Search notes, ideas, links..."
                className="w-full pl-9 pr-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Create Note Card */}
            <form onSubmit={handleAddNote} className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
              <h3 className="text-xs font-semibold text-white">Save Quick Note or Idea</h3>
              <input
                type="text"
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                placeholder="Title..."
                className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
              <textarea
                value={newNoteContent}
                onChange={(e) => setNewNoteContent(e.target.value)}
                placeholder="Write note or details here..."
                rows={2}
                className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
              <div className="flex items-center justify-between">
                <select
                  value={newNoteCat}
                  onChange={(e) => setNewNoteCat(e.target.value as any)}
                  className="px-2.5 py-1.5 bg-[#07110e] border border-white/10 rounded-lg text-xs text-white"
                >
                  <option value="idea">💡 Idea</option>
                  <option value="snippet">💻 Snippet</option>
                  <option value="link">🔗 Link</option>
                  <option value="project">📁 Project</option>
                  <option value="study">📚 Study</option>
                </select>
                <button
                  type="submit"
                  disabled={!newNoteTitle.trim()}
                  className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white rounded-lg text-xs font-medium transition-colors"
                >
                  Save Note
                </button>
              </div>
            </form>

            {/* Notes List */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredNotes.map((n) => (
                <div key={n.id} className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10 flex flex-col justify-between space-y-2">
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">{n.title}</span>
                      <span className="text-[10px] text-slate-500 uppercase font-mono">{n.category}</span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1 line-clamp-3">{n.content}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/5 text-[11px] text-slate-500">
                    <span>{new Date(n.updatedAt).toLocaleDateString()}</span>
                    <button
                      onClick={() => productivityVaultManager.deleteNote(n.id)}
                      className="hover:text-rose-400 p-1 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* EXPENSES TAB */}
        {activeTab === 'expenses' && (
          <div className="space-y-4">
            {/* Summary Widget */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/40 to-slate-900 border border-emerald-500/30 flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-400">Total Recorded Expenses</span>
                <div className="text-2xl font-bold text-white tabular-nums mt-0.5">
                  ₹{expenseSummary.total.toLocaleString()}
                </div>
              </div>
              <TrendingUp className="w-6 h-6 text-emerald-400" />
            </div>

            {/* Add Expense Form */}
            <form onSubmit={handleAddExpense} className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
              <h3 className="text-xs font-semibold text-white">Log Expense</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Amount (₹)"
                  className="px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as any)}
                  className="px-3 py-2 bg-[#07110e] border border-white/10 rounded-xl text-xs text-white"
                >
                  <option value="food">🍔 Food</option>
                  <option value="travel">🚕 Travel</option>
                  <option value="shopping">🛍️ Shopping</option>
                  <option value="tech">💻 Tech</option>
                  <option value="bills">⚡ Bills</option>
                  <option value="other">📦 Other</option>
                </select>
                <input
                  type="text"
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Description..."
                  className="px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="submit"
                disabled={!expAmount}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-medium transition-colors"
              >
                Add Expense
              </button>
            </form>

            {/* Expenses List */}
            <div className="space-y-1.5">
              {expenses.map((exp) => (
                <div key={exp.id} className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-white">{exp.description}</span>
                    <span className="text-[10px] text-slate-500 ml-2 uppercase font-mono">{exp.category}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-emerald-400 tabular-nums">₹{exp.amount}</span>
                    <button
                      onClick={() => productivityVaultManager.deleteExpense(exp.id)}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* HABIT COACH TAB */}
        {activeTab === 'habits' && (
          <div className="space-y-4">
            <form onSubmit={handleAddHabit} className="flex gap-2">
              <input
                type="text"
                value={newHabitTitle}
                onChange={(e) => setNewHabitTitle(e.target.value)}
                placeholder="New habit (e.g. Read 20 mins, Drink 3L water)..."
                className="flex-1 px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={!newHabitTitle.trim()}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white rounded-xl text-xs font-medium transition-colors shrink-0"
              >
                Add Habit
              </button>
            </form>

            <div className="space-y-2">
              {habits.map((h) => {
                const today = new Date().toISOString().split('T')[0];
                const isCompletedToday = h.lastCompletedDate === today;
                return (
                  <div key={h.id} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-xl">{h.icon}</span>
                      <div>
                        <div className="text-xs font-semibold text-white">{h.title}</div>
                        <div className="text-[11px] text-amber-400 flex items-center gap-1 mt-0.5">
                          <Flame className="w-3 h-3" />
                          <span>{h.streak} Day Streak</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => productivityVaultManager.toggleHabitToday(h.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                          isCompletedToday
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                            : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isCompletedToday ? 'Done Today' : 'Mark Done'}</span>
                      </button>
                      <button
                        onClick={() => productivityVaultManager.deleteHabit(h.id)}
                        className="text-slate-500 hover:text-rose-400 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* GOALS TAB */}
        {activeTab === 'goals' && (
          <div className="space-y-3">
            {goals.map((g) => (
              <div key={g.id} className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-white">{g.title}</h3>
                    <span className="text-xs text-slate-500">Target: {g.targetDate}</span>
                  </div>
                  <span className="text-xs font-bold text-emerald-400 tabular-nums">{g.progressPercent}%</span>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-white/10 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-emerald-400 h-full rounded-full transition-all duration-300"
                    style={{ width: `${g.progressPercent}%` }}
                  />
                </div>

                {/* Milestones */}
                <div className="space-y-1.5 pt-1">
                  {g.milestones.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => productivityVaultManager.toggleMilestone(g.id, m.id)}
                      className="w-full flex items-center gap-2 text-xs text-left p-1.5 rounded-lg hover:bg-white/5 transition-colors"
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 ${m.completed ? 'text-emerald-400' : 'text-slate-600'}`}
                      />
                      <span className={m.completed ? 'line-through text-slate-500' : 'text-slate-200'}>
                        {m.title}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* CALCULATOR & CONVERTER TAB */}
        {activeTab === 'calc' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Quick Math */}
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <h3 className="text-xs font-semibold text-white">Voice & Quick Calculator</h3>
              <form onSubmit={handleRunCalc} className="space-y-2">
                <input
                  type="text"
                  value={calcInput}
                  onChange={(e) => setCalcInput(e.target.value)}
                  placeholder="e.g. (450 * 18%) + 1200"
                  className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                />
                <button
                  type="submit"
                  className="w-full py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-medium transition-colors"
                >
                  Calculate
                </button>
              </form>
              {calcOutput && (
                <div className="p-3 rounded-xl bg-white/[0.02] border border-white/10 text-xs text-amber-300 font-mono">
                  {calcOutput}
                </div>
              )}
            </div>

            {/* Unit Converter */}
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <h3 className="text-xs font-semibold text-white">Unit & Currency Converter</h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  value={convertVal}
                  onChange={(e) => setConvertVal(e.target.value)}
                  className="px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white focus:outline-none focus:border-amber-400 font-mono"
                />
                <select
                  value={convertFrom}
                  onChange={(e) => setConvertFrom(e.target.value)}
                  className="px-2 py-2 bg-[#07110e] border border-white/10 rounded-xl text-xs text-white"
                >
                  <option value="km">KM</option>
                  <option value="mile">Miles</option>
                  <option value="kg">KG</option>
                  <option value="lb">LBS</option>
                  <option value="usd">USD ($)</option>
                  <option value="inr">INR (₹)</option>
                  <option value="c">°Celsius</option>
                  <option value="f">°Fahrenheit</option>
                </select>
                <select
                  value={convertTo}
                  onChange={(e) => setConvertTo(e.target.value)}
                  className="px-2 py-2 bg-[#07110e] border border-white/10 rounded-xl text-xs text-white"
                >
                  <option value="mile">Miles</option>
                  <option value="km">KM</option>
                  <option value="lb">LBS</option>
                  <option value="kg">KG</option>
                  <option value="inr">INR (₹)</option>
                  <option value="usd">USD ($)</option>
                  <option value="f">°Fahrenheit</option>
                  <option value="c">°Celsius</option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleRunConvert}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-medium transition-colors"
              >
                Convert Units
              </button>
              {convertResult && (
                <div className="p-3 rounded-xl bg-white/[0.02] border border-white/10 text-xs text-emerald-300 font-mono">
                  {convertResult}
                </div>
              )}
            </div>
          </div>
        )}

        {/* MEETING ASSISTANT TAB */}
        {activeTab === 'meetings' && (
          <div className="space-y-4">
            <form onSubmit={handleSaveMeeting} className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <h3 className="text-xs font-semibold text-white">Record & Transcribe Meeting</h3>
              <input
                type="text"
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="Meeting Title / Context..."
                className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
              />
              <textarea
                value={meetingTranscript}
                onChange={(e) => setMeetingTranscript(e.target.value)}
                placeholder="Paste or live dictate meeting conversation..."
                rows={3}
                className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
              />
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  id="consentCheck"
                  checked={meetingConsent}
                  onChange={(e) => setMeetingConsent(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-500"
                />
                <label htmlFor="consentCheck">
                  All meeting participants have granted explicit consent for audio transcription.
                </label>
              </div>
              <button
                type="submit"
                disabled={!meetingTitle.trim() || !meetingConsent}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-medium transition-colors"
              >
                Save & Generate Action Items
              </button>
            </form>

            <div className="space-y-3">
              {meetings.map((m) => (
                <div key={m.id} className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-white">{m.title}</h4>
                    <span className="text-[10px] text-slate-500">{new Date(m.recordedAt).toLocaleDateString()}</span>
                  </div>
                  <p className="text-xs text-slate-300">{m.summary}</p>
                  {m.actionItems.length > 0 && (
                    <div className="pt-1.5 border-t border-white/5 space-y-1">
                      <span className="text-[10px] text-emerald-400 font-medium">Action Items:</span>
                      {m.actionItems.map((act, i) => (
                        <div key={i} className="text-xs text-slate-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span>{act}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
