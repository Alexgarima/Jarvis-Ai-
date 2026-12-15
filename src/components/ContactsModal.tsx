import React, { useState, useEffect } from 'react';
import { Phone, Plus, Trash2, X, User, PhoneCall, RefreshCw, ShieldCheck } from 'lucide-react';
import { callManager, Contact } from '../modules/CallManager';
import { permissionManager } from '../modules/PermissionManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';

interface ContactsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDirectCall: (contact: Contact) => void;
}

export const ContactsModal: React.FC<ContactsModalProps> = ({
  isOpen,
  onClose,
  onDirectCall,
}) => {
  const [contacts, setContacts] = useState<Contact[]>(callManager.getContacts());
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [relation, setRelation] = useState<string>('');
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());

  const [callPermGranted, setCallPermGranted] = useState<boolean>(
    () => permissionManager.isGranted('call_phone') || callManager.hasDirectCallPermission()
  );

  useEffect(() => {
    if (isOpen) {
      setContacts(callManager.getContacts());
      setCallPermGranted(permissionManager.isGranted('call_phone') || callManager.hasDirectCallPermission());
    }
  }, [isOpen]);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  if (!isOpen) return null;

  const handleRequestCallPermission = async () => {
    soundEffects.play('confirm');
    const w = typeof window !== 'undefined' ? (window as any) : {};
    if (w.JarvisAndroid) {
      const res = await permissionManager.ensureCallPermission();
      setCallPermGranted(res.granted);
      setSyncMessage(
        res.granted
          ? 'Phone Call (CALL_PHONE) & Contacts permission granted!'
          : res.message || 'Android App Settings mein Phone permission Allow karein.'
      );
    } else {
      permissionManager.setPermission('call_phone', true);
      setCallPermGranted(true);
      setSyncMessage('Call permission enabled! Real calls ke liye confirmation ke baad dialer open hoga.');
    }
  };

  const handleSyncDeviceContacts = async () => {
    setIsSyncing(true);
    setSyncMessage('');
    try {
      const res = await callManager.syncWithDeviceContactsWithPermission();
      setContacts(callManager.getContacts());
      if (!res.permissionGranted) {
        setSyncMessage('Contacts permission required.');
      } else {
        setSyncMessage(`Synced ${res.contacts.length} contacts.`);
        soundEffects.play('confirm');
      }
    } catch {
      setSyncMessage('Could not sync device contacts.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;

    soundEffects.play('confirm');
    callManager.addContact({
      name: name.trim(),
      phoneNumber: phone.trim(),
      relation: relation.trim() || 'Contact',
    });
    setContacts(callManager.getContacts());
    setName('');
    setPhone('');
    setRelation('');
    setIsAdding(false);
  };

  const handleDelete = (id: string) => {
    soundEffects.play('click');
    callManager.deleteContact(id);
    setContacts(callManager.getContacts());
  };

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-emerald-300' : 'text-emerald-700';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in select-none ${
        isDark ? 'bg-[#050b09]/85' : 'bg-[#dce7e1]/75'
      } backdrop-blur-md`}
    >
      <div
        className={`liquid-glass-elevated rounded-3xl w-full max-w-md overflow-hidden relative ${
          isDark ? 'text-white border-emerald-500/20 bg-[#07110e]' : 'text-slate-900 border-emerald-900/15'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header */}
        <div
          className={`relative z-10 px-6 py-4 border-b liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-white/12 bg-[#050b09]/90' : 'border-emerald-900/10'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <Phone className="w-4 h-4" />
            </div>
            <div>
              <h2 className={`font-['Orbitron'] text-base font-bold tracking-wide flex items-center gap-1.5 ${textPrimary}`}>
                SPEED DIAL & CALLS
              </h2>
              <p className={`text-[11px] font-mono ${accentText}`}>
                Voice Calling Contacts Directory
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="relative z-10 p-6 space-y-4">
          {/* Permission & Sync Banner */}
          <div className={`p-3 rounded-2xl liquid-glass border flex items-center justify-between gap-3 shadow-md ${
            isDark ? 'border-emerald-500/35 bg-emerald-950/30' : 'border-emerald-600/25 bg-emerald-50/70'
          }`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className={`text-xs font-bold font-mono truncate ${accentText}`}>
                  Phone Contacts Permission
                </p>
                <p className={`text-[10px] truncate ${textSecondary}`}>
                  Real numbers sync karne ke liye Allow karein
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {!callPermGranted && (
                <button
                  type="button"
                  onClick={handleRequestCallPermission}
                  className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 font-bold text-xs cursor-pointer"
                >
                  Allow Call
                </button>
              )}
              <button
                onClick={handleSyncDeviceContacts}
                disabled={isSyncing}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-md shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-50 active:scale-95"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Contacts'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs font-mono ${accentText}`}>
              Real Phone Call: &quot;Call [Name]&quot;
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleSyncDeviceContacts}
                disabled={isSyncing}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl liquid-glass-subtle text-xs font-mono transition-all cursor-pointer disabled:opacity-50 hover:border-emerald-400 ${accentText}`}
                title="Sync from Phone Contacts"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Sync Phone</span>
              </button>
              <button
                onClick={() => setIsAdding(!isAdding)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-mono transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAdding ? 'Cancel' : 'Add'}</span>
              </button>
            </div>
          </div>

          {syncMessage && (
            <div className={`text-[11px] font-mono px-3 py-1.5 rounded-xl liquid-glass-subtle ${accentText}`}>
              {syncMessage}
            </div>
          )}

          {/* Quick Analysis Overview */}
          {(() => {
            const analysis = callManager.analyzeContacts();
            return (
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="p-2 rounded-xl liquid-glass-subtle border border-emerald-500/20">
                  <span className="block text-xs font-bold text-emerald-400 font-mono">{analysis.total}</span>
                  <span className={`text-[9px] uppercase tracking-wider block ${textMuted}`}>Total</span>
                </div>
                <div className="p-2 rounded-xl liquid-glass-subtle border border-teal-500/20">
                  <span className="block text-xs font-bold text-teal-400 font-mono">{analysis.family.length}</span>
                  <span className={`text-[9px] uppercase tracking-wider block ${textMuted}`}>Family</span>
                </div>
                <div className="p-2 rounded-xl liquid-glass-subtle border border-amber-500/20">
                  <span className="block text-xs font-bold text-amber-400 font-mono">{analysis.work.length}</span>
                  <span className={`text-[9px] uppercase tracking-wider block ${textMuted}`}>Work</span>
                </div>
                <div className="p-2 rounded-xl liquid-glass-subtle border border-emerald-500/20">
                  <span className="block text-xs font-bold text-emerald-300 font-mono">{analysis.friends.length}</span>
                  <span className={`text-[9px] uppercase tracking-wider block ${textMuted}`}>Friends</span>
                </div>
              </div>
            );
          })()}

          {/* Add form */}
          {isAdding && (
            <form onSubmit={handleAddContact} className="p-4 rounded-2xl liquid-glass space-y-3">
              <div>
                <label className={`text-[11px] font-mono block mb-1 ${textSecondary}`}>Name</label>
                <input
                  type="text"
                  placeholder="e.g. Papa, Rohit, Bhai"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl liquid-glass-subtle text-xs font-mono focus:border-emerald-400 focus:outline-none ${textPrimary}`}
                  required
                />
              </div>
              <div>
                <label className={`text-[11px] font-mono block mb-1 ${textSecondary}`}>Phone Number</label>
                <input
                  type="tel"
                  placeholder="e.g. 98XXXXXXXX or +9198XXXXXXXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl liquid-glass-subtle text-xs font-mono focus:border-emerald-400 focus:outline-none ${textPrimary}`}
                  required
                />
              </div>
              <div>
                <label className={`text-[11px] font-mono block mb-1 ${textSecondary}`}>Relation / Label (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Father, Friend, Home"
                  value={relation}
                  onChange={(e) => setRelation(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl liquid-glass-subtle text-xs font-mono focus:border-emerald-400 focus:outline-none ${textPrimary}`}
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl liquid-send-btn text-white font-bold text-xs uppercase tracking-wider transition-all cursor-pointer"
              >
                Save Contact
              </button>
            </form>
          )}

          {/* Contacts List */}
          <div className="max-h-56 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
            {contacts.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between p-3 rounded-2xl liquid-glass transition-all hover:border-emerald-500/35"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
                    <User className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-semibold ${textPrimary}`}>{c.name}</span>
                      {c.relation && (
                        <span className={`text-[10px] px-2 py-0.5 rounded-full liquid-glass-subtle font-mono ${accentText}`}>
                          {c.relation}
                        </span>
                      )}
                    </div>
                    <span className={`text-xs font-mono ${textMuted}`}>{c.phoneNumber}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      soundEffects.play('confirm');
                      onDirectCall(c);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/30 transition-colors cursor-pointer text-xs font-mono"
                    title={`Real Call to ${c.name}`}
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    <span>Real Call</span>
                  </button>
                  <button
                    onClick={() => handleDelete(c.id)}
                    className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 transition-colors cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
