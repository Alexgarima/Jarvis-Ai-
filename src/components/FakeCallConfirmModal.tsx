import React, { useState, useEffect, useRef } from 'react';
import {
  PhoneCall,
  PhoneOff,
  User,
  Shield,
  X,
  AlertTriangle,
  Sparkles,
  MessageSquare,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';

interface FakeCallConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmStart: (target: {
    name: string;
    number: string;
    spokenMessage?: string;
  }) => void;
  initialName?: string;
  initialNumber?: string;
  initialMessage?: string;
}

const PRESET_CALLERS = [
  { name: 'Papa', number: '+919876543210' },
  { name: 'Mummy', number: '+919876543211' },
  { name: 'Boss (Office)', number: '+919887290000' },
  { name: 'Friend (Aman)', number: '+919829012345' },
];

export const FakeCallConfirmModal: React.FC<FakeCallConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirmStart,
  initialName = 'Papa',
  initialNumber = '+919876543210',
  initialMessage = 'Aaj Mohit ghar hi rahega, vo nahi aa sakta uski tabiyat kharab hai. Ok thik hai.',
}) => {
  const [callerName, setCallerName] = useState<string>(initialName);
  const [phoneNumber, setPhoneNumber] = useState<string>(initialNumber);
  const [scriptMessage, setScriptMessage] = useState<string>(initialMessage);
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const startingLockRef = useRef<boolean>(false);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      setCallerName(initialName);
      setPhoneNumber(initialNumber);
      setScriptMessage(initialMessage);
      setIsStarting(false);
      startingLockRef.current = false;
    }
  }, [isOpen, initialName, initialNumber, initialMessage]);

  if (!isOpen) return null;

  const handleCancel = () => {
    soundEffects.play('click');
    startingLockRef.current = false;
    setIsStarting(false);
    onClose();
  };

  const handleStartCall = () => {
    // Prevent accidental repeated taps from starting multiple fake calls
    if (startingLockRef.current || isStarting) return;
    startingLockRef.current = true;
    setIsStarting(true);
    soundEffects.play('confirm');

    onConfirmStart({
      name: callerName.trim() || 'Papa',
      number: phoneNumber.trim() || '+919876543210',
      spokenMessage: scriptMessage.trim(),
    });
  };

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-[#050b09]/80' : 'bg-[#dce7e1]/75'
      } backdrop-blur-md`}
    >
      <div
        className={`w-full max-w-md liquid-glass-elevated border-2 rounded-3xl flex flex-col overflow-hidden relative shadow-2xl ${
          isDark
            ? 'border-emerald-500/40 text-white'
            : 'border-emerald-500/50 text-slate-900'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header Alert Bar */}
        <div
          className={`relative z-10 px-5 py-4 liquid-glass-subtle border-b flex items-center justify-between ${
            isDark ? 'border-emerald-500/30' : 'border-emerald-500/40'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <PhoneCall className="w-4 h-4" />
            </div>
            <div>
              <span className={`font-bold text-sm block ${textPrimary}`}>
                Start Simulated Fake Call
              </span>
              <span className={`text-[10px] block ${textMuted}`}>
                In-App Safety & Exit Simulation
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            className={`w-8 h-8 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer transition-colors ${
              isDark
                ? 'text-slate-300 hover:text-white'
                : 'text-slate-700 hover:text-slate-950'
            }`}
            title="Cancel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="relative z-10 p-5 space-y-4 text-xs">
          {/* Simulation Notice Disclaimer */}
          <div
            className={`p-3 rounded-2xl border flex items-start gap-2.5 ${
              isDark
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                : 'bg-emerald-50 border-emerald-300 text-emerald-900'
            }`}
          >
            <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-[11px] leading-relaxed">
              <p className="font-semibold">Simulated Call Protection</p>
              <p className={isDark ? 'text-emerald-300/80' : 'text-emerald-800'}>
                This will trigger an authentic in-app fake call screen with ringtones and simulated speech. It is <strong>NOT</strong> a real cellular phone call and will not dial emergency services.
              </p>
            </div>
          </div>

          {/* Quick Caller Selection */}
          <div className="space-y-1.5">
            <label className={`font-semibold block ${textMuted}`}>
              Quick Presets:
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PRESET_CALLERS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setCallerName(preset.name);
                    setPhoneNumber(preset.number);
                  }}
                  className={`p-2 rounded-xl text-left border transition-all cursor-pointer ${
                    callerName === preset.name
                      ? isDark
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : 'bg-emerald-500/20 border-emerald-500 text-emerald-800 font-semibold'
                      : isDark
                      ? 'liquid-glass-subtle border-white/10 text-slate-300 hover:border-emerald-400/40'
                      : 'liquid-glass-subtle border-slate-300/60 text-slate-700 hover:border-emerald-500/40'
                  }`}
                >
                  <span className="block font-semibold truncate text-[11px]">
                    {preset.name}
                  </span>
                  <span className={`block text-[10px] truncate ${textMuted}`}>
                    {preset.number}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Caller Details Input */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={`font-semibold block mb-1 ${textMuted}`}>
                Caller Name:
              </label>
              <input
                type="text"
                value={callerName}
                onChange={(e) => setCallerName(e.target.value)}
                placeholder="Papa"
                className={`w-full px-3 py-2 rounded-xl liquid-glass-subtle outline-none border focus:border-emerald-400 text-xs ${
                  isDark ? 'border-white/10' : 'border-slate-300/80'
                }`}
              />
            </div>
            <div>
              <label className={`font-semibold block mb-1 ${textMuted}`}>
                Phone Number:
              </label>
              <input
                type="text"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+919876543210"
                className={`w-full px-3 py-2 rounded-xl liquid-glass-subtle outline-none border focus:border-emerald-400 text-xs ${
                  isDark ? 'border-white/10' : 'border-slate-300/80'
                }`}
              />
            </div>
          </div>

          {/* Spoken Script on Call */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className={`font-semibold flex items-center gap-1.5 ${textMuted}`}>
                <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                <span>Simulated Spoken Dialogue:</span>
              </label>
              <span className={`text-[10px] ${textMuted}`}>
                Spoken aloud once call connects
              </span>
            </div>
            <textarea
              rows={2}
              value={scriptMessage}
              onChange={(e) => setScriptMessage(e.target.value)}
              placeholder="Aaj Mohit ghar hi rahega..."
              className={`w-full px-3 py-2 rounded-xl liquid-glass-subtle outline-none border focus:border-emerald-400 text-xs resize-none ${
                isDark ? 'border-white/10' : 'border-slate-300/80'
              }`}
            />
          </div>
        </div>

        {/* Footer Buttons: Cancel vs Start Fake Call */}
        <div
          className={`relative z-10 px-5 py-4 border-t liquid-glass-subtle flex items-center justify-end gap-3 ${
            isDark ? 'border-emerald-500/20' : 'border-emerald-500/30'
          }`}
        >
          <button
            type="button"
            onClick={handleCancel}
            disabled={isStarting}
            className={`px-4 py-2.5 rounded-2xl liquid-glass-subtle border border-slate-400/20 font-medium text-xs cursor-pointer transition-all hover:bg-slate-500/10 ${
              isDark ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleStartCall}
            disabled={isStarting}
            className={`px-5 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-2 cursor-pointer transition-all shadow-lg text-white ${
              isStarting
                ? 'bg-emerald-600/50 cursor-not-allowed opacity-75'
                : 'bg-emerald-600 hover:bg-emerald-500 active:scale-95 shadow-emerald-500/30'
            }`}
          >
            <PhoneCall className={`w-4 h-4 ${isStarting ? 'animate-bounce' : ''}`} />
            <span>{isStarting ? 'Starting Call...' : 'Start Fake Call'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
