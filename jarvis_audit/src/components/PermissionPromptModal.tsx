import React from 'react';
import { Mic, ShieldCheck, AlertTriangle, Settings, X } from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { permissionManager } from '../modules/PermissionManager';

export interface PermissionRequestConfig {
  featureKey: 'microphone' | 'wakeup_foreground';
  title: string;
  reasonHindi: string;
  reasonEnglish: string;
  deniedMessage?: string | null;
  onAllow: () => void;
  onCancel: () => void;
}

interface PermissionPromptModalProps {
  config: PermissionRequestConfig | null;
  isDark?: boolean;
}

export const PermissionPromptModal: React.FC<PermissionPromptModalProps> = ({
  config,
  isDark = true,
}) => {
  if (!config) return null;

  const isDeniedState = Boolean(config.deniedMessage);

  return (
    <div className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-black/65 backdrop-blur-md animate-fade-in select-none">
      <div
        className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl relative overflow-hidden ${
          isDark
            ? 'bg-slate-900/95 border-cyan-500/35 text-slate-100'
            : 'bg-white/95 border-sky-400/50 text-slate-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center border ${
                isDeniedState
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                  : 'bg-cyan-500/20 border-cyan-400/40 text-cyan-400'
              }`}
            >
              {isDeniedState ? (
                <AlertTriangle className="w-6 h-6" />
              ) : (
                <Mic className="w-6 h-6" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold">{config.title}</h3>
              <p className="text-[11px] text-cyan-400 font-mono">
                Android Runtime Permission Request
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              config.onCancel();
            }}
            className="p-2 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isDeniedState ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 leading-relaxed">
              {config.deniedMessage}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  permissionManager.openNativeAppSettings();
                  config.onCancel();
                }}
                className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Settings className="w-4 h-4" />
                <span>Try Again / App Settings</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  config.onCancel();
                }}
                className="py-3 px-4 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className={`p-3.5 rounded-2xl border text-xs space-y-2 leading-relaxed ${
                isDark
                  ? 'bg-slate-950/80 border-slate-800 text-slate-200'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <p className="font-medium text-cyan-400">Permission क्यों आवश्यक है:</p>
              <p>{config.reasonHindi}</p>
              <p className="text-[11px] text-slate-400">{config.reasonEnglish}</p>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>आपकी ऑडियो केवल आपकी कमांड समझने के लिए उपयोग होती है।</span>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('confirm');
                  config.onAllow();
                }}
                className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>Continue & Allow Permission</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  config.onCancel();
                }}
                className="py-3 px-4 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Not Now
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
