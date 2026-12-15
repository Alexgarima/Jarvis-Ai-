import React, { useState, useEffect } from 'react';
import {
  Shield,
  Mail,
  Phone,
  AlertCircle,
  Sparkles,
  WifiOff,
  Fingerprint,
  ScanFace,
} from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  authManager,
  CustomEmailUser,
} from '../modules/AuthManager';
import { soundEffects } from '../modules/SoundEffects';

interface LoginScreenProps {
  onLoginSuccess: (user: FirebaseUser | CustomEmailUser) => void;
  isDark?: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  isDark = true,
}) => {
  const [authTab, setAuthTab] = useState<'google' | 'mobile'>('google');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [rememberedUser, setRememberedUser] = useState<CustomEmailUser | null>(() =>
    authManager.getRememberedUser()
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleBiometricUnlock = async () => {
    soundEffects.play('click');
    setErrorMsg(null);
    setLoading(true);
    try {
      const user = await authManager.authenticateWithBiometrics();
      soundEffects.play('confirm');
      onLoginSuccess(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Biometric authentication was not completed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    soundEffects.play('click');
    setErrorMsg(null);

    if (isOffline) {
      setErrorMsg('No internet connection available. Please check your network.');
      return;
    }

    setLoading(true);
    try {
      const user = await authManager.signInWithGoogle();
      soundEffects.play('confirm');
      onLoginSuccess(user);
    } catch (err: any) {
      const msg = String(err?.message || '');
      setErrorMsg(msg || 'Google OAuth sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center p-4 overflow-y-auto select-none ${
        isDark
          ? 'bg-black text-slate-100'
          : 'bg-black text-slate-100'
      }`}
    >
      {/* Ambient Glow - only in non-pure-black states */}
      {!isDark && (
        <div className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[420px] h-[420px] rounded-full bg-cyan-500/10 blur-[110px]" />
        </div>
      )}

      <div className="relative w-full max-w-md rounded-3xl border border-white/15 bg-black shadow-[0_0_70px_rgba(6,182,212,0.18)] overflow-hidden my-auto">
        {/* Header with Animated JARVIS Core Badge */}
        <div className="px-6 pt-7 pb-5 text-center border-b border-white/10 bg-black">
          <div className="relative mx-auto mb-3.5 flex h-16 w-16 items-center justify-center rounded-2xl border border-cyan-400/40 bg-cyan-500/10 shadow-[0_0_30px_rgba(34,211,238,0.25)]">
            <div className="absolute inset-1 rounded-xl border border-cyan-300/20 animate-pulse" />
            <Sparkles className="h-8 w-8 text-cyan-400" />
          </div>
          <h1 className="text-xl font-bold tracking-wider text-white">
            J.A.R.V.I.S. AI ASSISTANT
          </h1>
          <p className="mt-1 text-xs text-cyan-300/80">
            Secure Biometric &amp; Identity Authentication Required
          </p>
        </div>

        {/* Network Offline Warning */}
        {isOffline && (
          <div className="mx-6 mt-4 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
            <span>No internet connection. Please turn on internet to sign in.</span>
          </div>
        )}

        {/* Auth Mode Switcher Tabs */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-black p-1">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setAuthTab('google');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                authTab === 'google'
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 shadow-[0_0_20px_rgba(6,182,212,0.35)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Google / Gmail
            </button>
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setAuthTab('mobile');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                authTab === 'mobile'
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 shadow-[0_0_20px_rgba(6,182,212,0.35)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Phone className="h-3.5 w-3.5" />
              Mobile (+91 OTP)
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed whitespace-pre-line">{errorMsg}</div>
            </div>
          )}

          {authTab === 'google' ? (
            <div className="space-y-4">
              {/* Biometric / Face ID Quick Unlock for Remembered Account */}
              {rememberedUser && (
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-cyan-950/40 to-blue-950/40 border border-cyan-400/40 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] font-mono text-cyan-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <ScanFace className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Biometric &amp; Fast Unlock</span>
                    </span>
                    <span className="text-[10px] text-emerald-400 font-mono">Enrolled</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleBiometricUnlock}
                    disabled={loading}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2.5 shadow-[0_0_20px_rgba(6,182,212,0.3)] transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Fingerprint className="w-4 h-4" />
                    <span>
                      {loading
                        ? 'Verifying Biometrics...'
                        : `Unlock as ${rememberedUser.displayName || 'Boss'}`}
                    </span>
                  </button>
                </div>
              )}

              {/* Official Google OAuth 2.0 Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 rounded-2xl bg-white hover:bg-slate-100 text-slate-900 font-semibold py-3.5 px-4 text-sm shadow-lg transition-all disabled:opacity-50 cursor-pointer"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                {loading ? 'Authenticating with Google OAuth...' : 'Continue with Google (Gmail)'}
              </button>

              <p className="text-[11px] text-center text-slate-400 leading-relaxed">
                Uses official Google OAuth 2.0 authentication. JARVIS never sees or stores your Google password.
              </p>
            </div>
          ) : (
            /* MOBILE NUMBER (+91 INDIA) SMS OTP LOGIN (Currently Disabled) */
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="flex-1 leading-relaxed">
                  Mobile OTP login is currently unavailable. Please use Google Sign-In.
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  setAuthTab('google');
                  setErrorMsg(null);
                }}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold py-3 px-4 text-xs shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>Use Google Sign-In</span>
              </button>
            </div>
          )}

          {/* Security Footer */}
          <div className="pt-2 border-t border-white/10 flex items-center justify-center gap-2 text-[11px] text-slate-400">
            <Shield className="w-3.5 h-3.5 text-cyan-400" />
            <span>Encrypted Session Persistence • Auto-Login Enabled</span>
          </div>
        </div>
      </div>
    </div>
  );
};

