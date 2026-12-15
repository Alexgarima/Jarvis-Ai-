import React, { useState, useEffect } from 'react';
import { StructuredAction } from '../types/jarvis';
import { ShieldAlert, Check, X, MessageSquare, Phone, UserPlus, PlayCircle } from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';

interface ConfirmationModalProps {
  action: StructuredAction | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  action,
  onConfirm,
  onCancel,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  if (!action) return null;

  const getActionIcon = () => {
    switch (action.action) {
      case 'compose':
        return <MessageSquare className="w-6 h-6 text-emerald-400" />;
      case 'follow_and_dm':
      case 'follow':
        return <UserPlus className="w-6 h-6 text-pink-400" />;
      case 'call':
        return <Phone className="w-6 h-6 text-emerald-400" />;
      case 'play':
        return <PlayCircle className="w-6 h-6 text-red-400" />;
      default:
        return <ShieldAlert className="w-6 h-6 text-amber-400" />;
    }
  };

  const getActionTitle = () => {
    if (action.action === 'follow_and_dm') return 'Instagram Follow & DM';
    if (action.action === 'follow') return 'Instagram Follow Request';
    if (action.action === 'compose') return 'WhatsApp Message Send';
    return `${action.app} ${action.action.toUpperCase()}`;
  };

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-emerald-300' : 'text-emerald-700';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-[#050b09]/85' : 'bg-[#dce7e1]/75'
      } backdrop-blur-md`}
    >
      <div
        className={`w-full max-w-md liquid-glass-elevated border-2 border-amber-500/60 rounded-3xl flex flex-col overflow-hidden relative ${
          isDark ? 'text-white bg-[#07110e]' : 'text-slate-900'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header Alert Bar */}
        <div
          className={`relative z-10 px-6 py-4 liquid-glass-subtle border-b flex items-center justify-between ${
            isDark ? 'border-amber-500/30 bg-[#050b09]/90' : 'border-amber-400/50'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-400 animate-pulse" />
            <span className={`font-bold text-sm tracking-wide ${isDark ? 'text-amber-200' : 'text-amber-700'}`}>
              Action Confirmation Required
            </span>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onCancel();
            }}
            className={`w-8 h-8 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="relative z-10 p-6 space-y-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl liquid-glass-subtle border border-amber-500/30 flex items-center justify-center">
              {getActionIcon()}
            </div>
            <div>
              <span className={`text-[11px] uppercase tracking-wider block font-semibold ${textMuted}`}>
                Target Application: {action.app}
              </span>
              <span className={`text-lg font-bold tracking-wide ${textPrimary}`}>
                {getActionTitle()}
              </span>
            </div>
          </div>

          {/* Action Details */}
          <div className="liquid-glass rounded-2xl p-4 space-y-2.5 text-xs">
            {action.recipient && (
              <div className={`flex justify-between items-center py-1 border-b ${isDark ? 'border-white/10' : 'border-slate-300/60'}`}>
                <span className={`font-medium ${textMuted}`}>Recipient / Contact:</span>
                <span className={`font-bold text-sm ${accentText}`}>{action.recipient}</span>
              </div>
            )}
            {action.text && (
              <div className="py-1">
                <span className={`font-medium block mb-1 ${textMuted}`}>
                  {action.action.includes('follow') ? 'Target Profile:' : 'Message Content:'}
                </span>
                <div className={`liquid-glass-subtle p-3 rounded-xl font-mono text-xs ${textPrimary}`}>
                  {action.text}
                </div>
              </div>
            )}
            {action.additionalMessage && (
              <div className="py-1">
                <span className={`font-medium block mb-1 ${textMuted}`}>DM Message:</span>
                <div className={`liquid-glass-subtle p-3 rounded-xl font-mono text-xs italic ${accentText}`}>
                  &ldquo;{action.additionalMessage}&rdquo;
                </div>
              </div>
            )}
          </div>

          <p className={`text-xs text-center leading-relaxed ${textSecondary}`}>
            Boss, should I proceed with executing this action? You can say{' '}
            <span className={`font-bold ${textPrimary}`}>&ldquo;Yes&rdquo;</span> or tap proceed.
          </p>
        </div>

        {/* Footer Actions */}
        <div
          className={`relative z-10 px-6 py-4 liquid-glass-subtle border-t flex items-center gap-3 ${
            isDark ? 'border-white/12' : 'border-white/70'
          }`}
        >
          <button
            onClick={() => {
              soundEffects.play('click');
              onCancel();
            }}
            className={`flex-1 py-3 rounded-2xl liquid-circle-btn text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${textSecondary}`}
          >
            <X className="w-4 h-4 text-rose-400" />
            <span>Cancel</span>
          </button>

          <button
            onClick={() => {
              soundEffects.play('confirm');
              onConfirm();
            }}
            className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-bold shadow-[0_0_20px_rgba(245,158,11,0.4)] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Yes, Proceed</span>
          </button>
        </div>
      </div>
    </div>
  );
};
