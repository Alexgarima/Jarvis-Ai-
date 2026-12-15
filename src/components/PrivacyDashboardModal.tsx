// PrivacyDashboardModal.tsx — Privacy Dashboard, Permission Auditor, Memory Review & Data Export
import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  Trash2,
  X,
  CheckCircle2,
  XCircle,
  FileDown,
} from 'lucide-react';
import { personalMemoryManager, PersonalMemoryItem } from '../modules/PersonalMemoryManager';
import { permissionManager } from '../modules/PermissionManager';
import { productivityVaultManager } from '../modules/ProductivityVaultManager';
import { themeManager } from '../modules/ThemeManager';
import { AppPermission } from '../types/jarvis';

interface PrivacyDashboardModalProps {
  onClose: () => void;
}

export const PrivacyDashboardModal: React.FC<PrivacyDashboardModalProps> = ({ onClose }) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [memories, setMemories] = useState<PersonalMemoryItem[]>(() =>
    personalMemoryManager.getAllMemories()
  );
  const [permissions, setPermissions] = useState<AppPermission[]>(() => permissionManager.getAll());
  const [isMemoryEnabled, setIsMemoryEnabled] = useState<boolean>(() =>
    personalMemoryManager.isMemoryEnabled()
  );
  const [confirmSensitiveActions, setConfirmSensitiveActions] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_confirm_sensitive_actions') !== 'false';
    } catch {
      return true;
    }
  });
  const [confirmWipeMemories, setConfirmWipeMemories] = useState(false);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    const unsubMem = personalMemoryManager.subscribe((items, enabled) => {
      setMemories(items);
      setIsMemoryEnabled(enabled);
    });
    const unsubPerm = permissionManager.subscribe(() => {
      setPermissions(permissionManager.getAll());
    });

    return () => {
      unsubMem();
      unsubPerm();
    };
  }, []);

  const handleToggleConfirmSensitive = (val: boolean) => {
    setConfirmSensitiveActions(val);
    try {
      localStorage.setItem('jarvis_confirm_sensitive_actions', String(val));
    } catch {}
  };

  const handleToggleMemoryEnabled = (val: boolean) => {
    personalMemoryManager.setMemoryEnabled(val);
    setIsMemoryEnabled(val);
  };

  const handleDeleteMemory = (id: string) => {
    personalMemoryManager.deleteMemory(id);
  };

  const handleWipeAllMemories = () => {
    personalMemoryManager.clearAllMemories();
    setConfirmWipeMemories(false);
  };

  const handleExportData = () => {
    const data = {
      exportTimestamp: new Date().toISOString(),
      personalMemories: personalMemoryManager.getAllMemories(),
      vaultNotes: productivityVaultManager.getNotes(),
      expenses: productivityVaultManager.getExpenses(),
      habits: productivityVaultManager.getHabits(),
      goals: productivityVaultManager.getGoals(),
      meetings: productivityVaultManager.getMeetings(),
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis_privacy_data_export_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const bgSurface = isDark ? 'bg-[#0d0d0d] text-zinc-100' : 'bg-white text-zinc-900';
  const bgGroup = isDark ? 'bg-[#171717]' : 'bg-zinc-50';
  const borderSubtle = isDark ? 'border-white/[0.08]' : 'border-zinc-200';
  const textPrimary = isDark ? 'text-zinc-100' : 'text-zinc-900';
  const textMuted = isDark ? 'text-zinc-400' : 'text-zinc-500';

  return (
    <div className={`fixed inset-0 z-50 flex flex-col overflow-hidden font-sans ${bgSurface}`}>
      <header
        className={`flex items-center justify-between px-4 sm:px-6 h-14 border-b shrink-0 ${borderSubtle}`}
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#10a37f]" />
          <div>
            <h1 className={`text-[15px] font-semibold tracking-tight ${textPrimary}`}>
              Privacy & Security Auditor
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            isDark ? 'hover:bg-white/[0.06] text-zinc-400' : 'hover:bg-zinc-100 text-zinc-500'
          }`}
          aria-label="Close Privacy Dashboard"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 max-w-3xl mx-auto w-full space-y-5">
        <div className={`p-4 rounded-2xl border space-y-1.5 ${bgGroup} ${borderSubtle}`}>
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#10a37f]" />
            <h2 className={`text-sm font-semibold ${textPrimary}`}>Local-First Data Transparency</h2>
          </div>
          <p className={`text-xs leading-relaxed ${textMuted}`}>
            JARVIS does not run covert background recording or hidden tracking. Your personal
            memories and notes remain stored locally on this device and can be exported or cleared
            anytime.
          </p>
        </div>

        <section
          className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${
            isDark ? 'divide-white/[0.06]' : 'divide-zinc-200'
          }`}
        >
          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className={`text-sm font-medium ${textPrimary}`}>Personal Memory</div>
              <p className={`text-xs ${textMuted}`}>
                Remember user-approved preferences and explicit facts
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isMemoryEnabled}
              onClick={() => handleToggleMemoryEnabled(!isMemoryEnabled)}
              className={`w-11 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer shrink-0 ${
                isMemoryEnabled ? 'bg-[#10a37f]' : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  isMemoryEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className={`text-sm font-medium ${textPrimary}`}>
                Confirm Sensitive Operations
              </div>
              <p className={`text-xs ${textMuted}`}>
                Ask before dialing calls, sending emails, or deleting data
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={confirmSensitiveActions}
              onClick={() => handleToggleConfirmSensitive(!confirmSensitiveActions)}
              className={`w-11 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer shrink-0 ${
                confirmSensitiveActions
                  ? 'bg-[#10a37f]'
                  : isDark
                  ? 'bg-zinc-700'
                  : 'bg-zinc-300'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  confirmSensitiveActions ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>

        <section className={`p-4 rounded-2xl border space-y-3 ${bgGroup} ${borderSubtle}`}>
          <div className="flex items-center justify-between">
            <h2 className={`text-sm font-semibold ${textPrimary}`}>Permission Auditor</h2>
            <span className={`text-xs ${textMuted}`}>Android 12 · Vivo V2065</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {permissions.map((perm) => (
              <div
                key={perm.key}
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${borderSubtle}`}
              >
                <div className="min-w-0">
                  <div className={`font-medium truncate ${textPrimary}`}>{perm.title}</div>
                  <div className={`text-[11px] truncate ${textMuted}`}>{perm.description}</div>
                </div>
                <div className="shrink-0 flex items-center gap-1">
                  {perm.granted ? (
                    <span className="text-[#10a37f] flex items-center gap-1 text-[11px] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Granted
                    </span>
                  ) : (
                    <span className={`flex items-center gap-1 text-[11px] ${textMuted}`}>
                      <XCircle className="w-3.5 h-3.5" />
                      Off
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className={`p-4 rounded-2xl border space-y-3 ${bgGroup} ${borderSubtle}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className={`text-sm font-semibold ${textPrimary}`}>
                Stored Memories ({memories.length})
              </h2>
              <p className={`text-xs ${textMuted}`}>Facts saved by your explicit command</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportData}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs flex items-center gap-1.5 cursor-pointer ${borderSubtle} ${textPrimary}`}
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
              {memories.length > 0 &&
                (!confirmWipeMemories ? (
                  <button
                    type="button"
                    onClick={() => setConfirmWipeMemories(true)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-500/35 text-xs text-rose-400 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Wipe All</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleWipeAllMemories}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-600 text-xs text-white font-medium cursor-pointer"
                    >
                      Confirm Wipe
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipeMemories(false)}
                      className={`min-h-[36px] px-2 text-xs ${textMuted} cursor-pointer`}
                    >
                      Cancel
                    </button>
                  </div>
                ))}
            </div>
          </div>

          <div className="space-y-2">
            {memories.length === 0 ? (
              <div className={`p-4 text-center text-xs ${textMuted}`}>
                No personal memories stored.
              </div>
            ) : (
              memories.map((mem) => (
                <div
                  key={mem.id}
                  className={`p-3 rounded-xl border flex items-start justify-between gap-3 text-xs ${borderSubtle}`}
                >
                  <div>
                    <div className={textPrimary}>{mem.content}</div>
                    <div className={`text-[11px] mt-1 ${textMuted}`}>
                      {mem.category} · {new Date(mem.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteMemory(mem.id)}
                    className="text-rose-400 hover:bg-rose-500/10 rounded-lg p-1.5 shrink-0 cursor-pointer"
                    aria-label="Delete memory item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
