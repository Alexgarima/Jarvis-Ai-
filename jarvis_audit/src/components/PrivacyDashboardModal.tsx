// PrivacyDashboardModal.tsx — Privacy Dashboard, Permission Auditor, Memory Review & Data Export
import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  Trash2,
  Download,
  AlertCircle,
  X,
  CheckCircle2,
  XCircle,
  Eye,
  Sliders,
  FileDown,
} from 'lucide-react';
import { personalMemoryManager, PersonalMemoryItem } from '../modules/PersonalMemoryManager';
import { permissionManager } from '../modules/PermissionManager';
import { productivityVaultManager } from '../modules/ProductivityVaultManager';
import { AppPermission } from '../types/jarvis';

interface PrivacyDashboardModalProps {
  onClose: () => void;
}

export const PrivacyDashboardModal: React.FC<PrivacyDashboardModalProps> = ({ onClose }) => {
  const [memories, setMemories] = useState<PersonalMemoryItem[]>(() => personalMemoryManager.getAllMemories());
  const [permissions, setPermissions] = useState<AppPermission[]>(() => permissionManager.getAll());
  const [isMemoryEnabled, setIsMemoryEnabled] = useState<boolean>(() => personalMemoryManager.isMemoryEnabled());
  const [confirmSensitiveActions, setConfirmSensitiveActions] = useState<boolean>(() => {
    return localStorage.getItem('jarvis_confirm_sensitive_actions') !== 'false';
  });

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
    localStorage.setItem('jarvis_confirm_sensitive_actions', String(val));
  };

  const handleToggleMemoryEnabled = (val: boolean) => {
    personalMemoryManager.setMemoryEnabled(val);
    setIsMemoryEnabled(val);
  };

  const handleDeleteMemory = (id: string) => {
    personalMemoryManager.deleteMemory(id);
  };

  const handleWipeAllMemories = () => {
    if (window.confirm('Kya aap sach mein saari stored personal memories wipe karna chahte hain?')) {
      personalMemoryManager.clearAllMemories();
    }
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

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white backdrop-blur-xl overflow-hidden font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">Privacy & Security Dashboard</h1>
            <p className="text-[11px] text-slate-400">Permissions, Stored Memories & Local Data Governance</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          aria-label="Close Privacy Dashboard"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Body */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 max-w-4xl mx-auto w-full space-y-5">
        {/* Transparency Banner */}
        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Zero Covert Activity Guarantee</h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            JARVIS koi bhi background recording, hidden tracking ya unauthorized data transmission nahi karta.
            Aapka personal data local storage mein surakshit rehta hai aur aap kisi bhi waqt ise review, edit, wipe ya export kar sakte hain.
          </p>
        </div>

        {/* Security Controls */}
        <section className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-white">Security & Confirmation Policies</h2>

          <div className="flex items-center justify-between py-2 border-b border-white/5">
            <div>
              <div className="text-xs font-semibold text-white">Personal Conversation Memory</div>
              <p className="text-[11px] text-slate-400">
                Remember user-approved preferences, routines and past context
              </p>
            </div>
            <button
              onClick={() => handleToggleMemoryEnabled(!isMemoryEnabled)}
              className={`w-11 h-6 rounded-full transition-colors relative ${
                isMemoryEnabled ? 'bg-sky-500' : 'bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  isMemoryEnabled ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between py-2">
            <div>
              <div className="text-xs font-semibold text-white">Confirm Sensitive Operations</div>
              <p className="text-[11px] text-slate-400">
                Show explicit confirmation before dialing calls, sending emails, or deleting data
              </p>
            </div>
            <button
              onClick={() => handleToggleConfirmSensitive(!confirmSensitiveActions)}
              className={`w-11 h-6 rounded-full transition-colors relative ${
                confirmSensitiveActions ? 'bg-sky-500' : 'bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  confirmSensitiveActions ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Permission Auditor */}
        <section className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Installed Permission Auditor</h2>
            <span className="text-xs text-slate-500">Android 12 · Vivo V2065</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {permissions.map((perm) => (
              <div
                key={perm.key}
                className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-medium text-white">{perm.title}</div>
                  <div className="text-[10px] text-slate-400 truncate max-w-[200px]">{perm.description}</div>
                </div>
                <div className="shrink-0 flex items-center gap-1">
                  {perm.granted ? (
                    <span className="text-emerald-400 flex items-center gap-1 text-[11px] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Granted
                    </span>
                  ) : (
                    <span className="text-slate-500 flex items-center gap-1 text-[11px]">
                      <XCircle className="w-3.5 h-3.5" />
                      Standby
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Stored Memory Review & Wipe */}
        <section className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Stored Personal Memories ({memories.length})</h2>
              <p className="text-[11px] text-slate-400">Facts and preferences remembered by JARVIS</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleExportData}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
              {memories.length > 0 && (
                <button
                  onClick={handleWipeAllMemories}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/40 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Wipe All</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {memories.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                Koi personal memories stored nahi hain.
              </div>
            ) : (
              memories.map((mem) => (
                <div
                  key={mem.id}
                  className="p-3 rounded-xl bg-white/[0.02] border border-white/10 flex items-start justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="text-slate-200">{mem.content}</div>
                    <div className="text-[10px] text-slate-500 mt-1 uppercase font-mono">
                      Category: {mem.category} · {new Date(mem.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteMemory(mem.id)}
                    className="text-slate-500 hover:text-rose-400 p-1 shrink-0 transition-colors"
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
