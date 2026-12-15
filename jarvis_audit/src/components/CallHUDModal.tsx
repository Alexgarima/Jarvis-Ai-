import React, { useState, useEffect } from 'react';
import {
  Phone,
  PhoneCall,
  PhoneOff,
  User,
  X,
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { callManager, Contact } from '../modules/CallManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';

interface CallHUDModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetContactName?: string;
  targetPhoneNumber?: string;
  onCallInitiated?: (number: string) => void;
}

export const CallHUDModal: React.FC<CallHUDModalProps> = ({
  isOpen,
  onClose,
  targetContactName = '',
  targetPhoneNumber = '',
  onCallInitiated,
}) => {
  const [activeNumber, setActiveNumber] = useState<string>(targetPhoneNumber);
  const [activeName, setActiveName] = useState<string>(targetContactName);
  const [copied, setCopied] = useState<boolean>(false);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const nextNumber = targetPhoneNumber || '';
    const nextName = targetContactName || (nextNumber ? nextNumber : 'Contact');
    setActiveNumber(nextNumber);
    setActiveName(nextName);

    // Automatically trigger real native phone dialer when HUD opens if number is valid
    if (nextNumber && nextNumber.replace(/[^0-9]/g, '').length >= 3) {
      handleTriggerRealCall(nextNumber);
    }
  }, [targetPhoneNumber, targetContactName, isOpen]);

  if (!isOpen) return null;

  const handleTriggerRealCall = (numberToDial: string) => {
    soundEffects.play('confirm');
    const res = callManager.makeCall(numberToDial);
    onCallInitiated?.(numberToDial);
  };

  const handleCopyNumber = () => {
    soundEffects.play('click');
    try {
      navigator.clipboard.writeText(activeNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const contacts = callManager.getContacts();
  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-cyan-300' : 'text-blue-600';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in select-none bg-black/85 backdrop-blur-md">
      <div
        className={`liquid-glass-elevated rounded-3xl w-full max-w-sm overflow-hidden relative border shadow-2xl ${
          isDark ? 'text-white border-cyan-500/30 bg-black/90' : 'text-slate-900 border-white/80 bg-white/95'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Top Header */}
        <div
          className={`relative z-10 px-5 py-4 border-b flex items-center justify-between ${
            isDark ? 'border-white/10 bg-black/40' : 'border-slate-200 bg-white/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <PhoneCall className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <h3 className={`font-['Orbitron'] text-xs font-bold tracking-wider uppercase ${textPrimary}`}>
                Real Phone Call
              </h3>
              <p className={`text-[10px] font-mono flex items-center gap-1 text-emerald-400`}>
                <ShieldCheck className="w-3 h-3" /> Android Phone Dialer
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              isDark ? 'text-slate-400 hover:text-white bg-white/5' : 'text-slate-600 hover:text-black bg-slate-200/50'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Caller Profile Body */}
        <div className="relative z-10 p-6 flex flex-col items-center text-center space-y-4">
          <div className="relative">
            <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-cyan-500/20 to-emerald-500/20 border-2 border-emerald-400/50 flex items-center justify-center shadow-[0_0_25px_rgba(16,185,129,0.25)]">
              <User className="w-10 h-10 text-emerald-400" />
            </div>
            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center text-black">
              <Phone className="w-3 h-3" />
            </div>
          </div>

          <div>
            <h2 className={`font-bold text-lg ${textPrimary}`}>{activeName || 'Unknown Contact'}</h2>
            <div className="flex items-center justify-center gap-2 mt-1">
              <span className={`font-mono text-xs px-2.5 py-0.5 rounded-full liquid-glass-subtle border ${
                activeNumber ? 'border-emerald-500/30 text-emerald-300' : 'border-amber-500/30 text-amber-300'
              }`}>
                {activeNumber || 'No Phone Number'}
              </span>
              {activeNumber && (
                <button
                  onClick={handleCopyNumber}
                  className="p-1 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
                  title="Copy Number"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>

          <p className={`text-xs font-mono max-w-xs ${textMuted}`}>
            {activeNumber
              ? 'JARVIS has dispatched this real phone call to your Android Phone Dialer.'
              : 'Boss, is contact ka real phone number set nahi hai. Kripya number configure karein ya phone contacts sync karein.'}
          </p>

          {/* Action Buttons */}
          <div className="w-full space-y-2 pt-2">
            {activeNumber ? (
              <a
                href={`tel:${activeNumber.replace(/[^0-9+*#]/g, '')}`}
                onClick={() => handleTriggerRealCall(activeNumber)}
                className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(16,185,129,0.3)] transition-all cursor-pointer active:scale-95"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Open Phone Dialer Now</span>
              </a>
            ) : (
              <button
                onClick={() => {
                  onClose();
                  // Notify user or open Contacts
                  const event = new CustomEvent('open-contacts-modal');
                  window.dispatchEvent(event);
                }}
                className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-all cursor-pointer active:scale-95"
              >
                <Phone className="w-4 h-4" />
                <span>Configure Real Number</span>
              </button>
            )}

            <button
              onClick={() => {
                soundEffects.play('hangup');
                onClose();
              }}
              className="w-full py-2.5 px-4 rounded-2xl liquid-glass-subtle hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 font-semibold text-xs tracking-wide flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Close / Done</span>
            </button>
          </div>

          {/* Quick Contact Switcher */}
          {contacts.length > 1 && (
            <div className="w-full pt-3 border-t border-white/10 text-left">
              <span className={`text-[10px] font-mono block mb-2 uppercase tracking-wider ${textMuted}`}>
                Quick Switch Contact:
              </span>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
                {contacts.slice(0, 5).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setActiveName(c.name);
                      setActiveNumber(c.phoneNumber);
                      handleTriggerRealCall(c.phoneNumber);
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono shrink-0 transition-all cursor-pointer flex items-center gap-1.5 ${
                      activeNumber === c.phoneNumber
                        ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-300'
                        : 'liquid-glass-subtle text-slate-300 hover:text-white'
                    }`}
                  >
                    <span>{c.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
