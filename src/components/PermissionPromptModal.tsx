import React from 'react';
import { Mic, Phone, ShieldCheck, AlertTriangle, Settings, X } from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { permissionManager } from '../modules/PermissionManager';

export interface PermissionRequestConfig {
  featureKey: 'microphone' | 'wakeup_foreground' | 'call_phone' | 'contacts_call';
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
  const isCallFeature = config.featureKey === 'call_phone' || config.featureKey === 'contacts_call';
  const FeatureIcon = isCallFeature ? Phone : Mic;

  return (
    <div className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-[#050b09]/75 backdrop-blur-md animate-fade-in select-none">
      <div
        className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl relative overflow-hidden ${
          isDark
            ? 'bg-[#07110e]/95 border-emerald-500/35 text-slate-100'
            : 'bg-white/95 border-emerald-500/45 text-slate-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center border ${
                isDeniedState
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                  : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-400'
              }`}
            >
              {isDeniedState ? (
                <AlertTriangle className="w-6 h-6" />
              ) : (
                <FeatureIcon className="w-6 h-6" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold">{config.title}</h3>
              <p className="text-[11px] text-emerald-400 font-mono">
                {isCallFeature ? 'Phone Call & Contacts Permission' : 'Android Runtime Permission Request'}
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
            <div
              className={`p-3.5 rounded-2xl border text-xs leading-relaxed ${
                isDark
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                  : 'bg-rose-50 border-rose-300 text-rose-800'
              }`}
            >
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
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl liquid-send-btn text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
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
                className={`min-h-[44px] py-2.5 px-4 rounded-xl border text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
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
                  ? 'bg-[#050b09]/85 border-emerald-900/50 text-slate-200'
                  : 'bg-emerald-50/50 border-emerald-200 text-slate-700'
              }`}
            >
              <p className={`font-medium ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                Permission क्यों आवश्यक है:
              </p>
              <p>{config.reasonHindi}</p>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {config.reasonEnglish}
              </p>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-emerald-500">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {isCallFeature
                  ? 'Aapke bina confirmation ke JARVIS koi outbound call nahi karega.'
                  : 'आपकी ऑडियो केवल आपकी कमांड समझने के लिए उपयोग होती है।'}
              </span>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('confirm');
                  config.onAllow();
                }}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl liquid-send-btn text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <FeatureIcon className="w-4 h-4" />
                <span>{isCallFeature ? 'Allow Call Permission' : 'Continue & Allow Permission'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  config.onCancel();
                }}
                className={`min-h-[44px] py-2.5 px-4 rounded-xl border text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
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
