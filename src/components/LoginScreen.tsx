import React, { useState, useEffect } from 'react';
import {
  Shield,
  Mail,
  Phone,
  AlertCircle,
  WifiOff,
  Fingerprint,
  ScanFace,
  Sun,
  Moon,
  Server,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  X,
} from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  authManager,
  CustomEmailUser,
  isAndroidNativeEnvironment,
} from '../modules/AuthManager';
import {
  getDefaultRemoteApiOrigin,
  getRemoteApiOrigin,
  hasCustomApiOriginOverride,
  probeServerHealth,
  ServerHealthProbeResult,
  setCustomApiOrigin,
} from '../utils/apiOrigin';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { JarvisAvatar } from './AIFaceHero';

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
  const [rememberedUser] = useState<CustomEmailUser | null>(() =>
    authManager.getRememberedUser()
  );
  const isAndroidApk = isAndroidNativeEnvironment();
  const [showServerPanel, setShowServerPanel] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState<string>(() => getRemoteApiOrigin());
  const [serverStatus, setServerStatus] = useState<ServerHealthProbeResult | null>(null);
  const [probingServer, setProbingServer] = useState(false);
  const [serverNotice, setServerNotice] = useState<string | null>(null);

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

  const runServerProbe = async (overrideOrigin?: string) => {
    setProbingServer(true);
    try {
      const res = await probeServerHealth(overrideOrigin);
      setServerStatus(res);
    } finally {
      setProbingServer(false);
    }
  };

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

  const handleInstantLocalStart = () => {
    soundEffects.play('confirm');
    setErrorMsg(null);
    const localUser = authManager.continueWithoutWebsiteLogin();
    onLoginSuccess(localUser);
  };

  const formatFriendlyLoginError = (rawMsg: string): string => {
    if (!rawMsg) return 'Google sign-in poora nahi ho paaya. Niche "Direct Google Login (No Server Required)" try karein ya bina website link ke JARVIS chalayein.';
    if (/ais-pre-|Auth Gate|HTTP 302|server URL.*locked|public Cloud Run/i.test(rawMsg)) {
      return 'Default preview server Chrome login ke liye locked hai. Niche "Direct Google Login (No Server Required)" se Google sign-in karein, ya "Start JARVIS (Bina Website Link ke)" dabayein.';
    }
    return rawMsg;
  };

  const handleGoogleSignIn = async () => {
    soundEffects.play('click');
    setErrorMsg(null);

    if (isOffline) {
      setErrorMsg('Internet band hai — bina internet ke bhi aap "Start JARVIS (Bina Website Link ke)" use kar sakte hain.');
      return;
    }

    setLoading(true);
    try {
      const user = await authManager.signInWithGoogle();
      soundEffects.play('confirm');
      onLoginSuccess(user);
    } catch (err: any) {
      const msg = String(err?.message || '');
      setErrorMsg(formatFriendlyLoginError(msg));
    } finally {
      setLoading(false);
    }
  };

  const handleCancelGoogleSignIn = () => {
    soundEffects.play('click');
    authManager.cancelPendingGoogleSignIn('Google sign-in cancel kar diya gaya.');
  };

  const handleDirectGoogleSignIn = async () => {
    soundEffects.play('click');
    setErrorMsg(null);
    if (isOffline) {
      setErrorMsg('Internet band hai — bina internet ke bhi aap "Start JARVIS (Bina Website Link ke)" use kar sakte hain.');
      return;
    }
    setLoading(true);
    try {
      const user = await authManager.signInWithGoogleDirectNoServer();
      soundEffects.play('confirm');
      onLoginSuccess(user);
    } catch (err: any) {
      setErrorMsg(formatFriendlyLoginError(String(err?.message || '')));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveServerUrl = () => {
    soundEffects.play('click');
    const cleaned = serverUrlInput.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(cleaned)) {
      setServerNotice('Valid URL daalein jo https:// ya http:// se shuru ho.');
      return;
    }
    try {
      const parsed = new URL(cleaned);
      if (!parsed.hostname) {
        setServerNotice('Valid server hostname daalein.');
        return;
      }
    } catch {
      setServerNotice('Server URL ka format sahi nahi hai.');
      return;
    }
    setServerNotice(
      /^http:\/\//i.test(cleaned)
        ? 'Note: Android APK mein plain http:// block ho sakta hai — HTTPS URL preferred hai.'
        : null
    );
    setCustomApiOrigin(cleaned);
    void runServerProbe(cleaned);
  };

  return (
    <div
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center p-4 sm:p-6 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] overflow-y-auto select-none transition-colors ${
        isDark
          ? 'bg-[radial-gradient(circle_at_50%_18%,#0b1d42_0%,#050d20_48%,#030712_100%)] text-slate-100'
          : 'bg-[radial-gradient(circle_at_50%_15%,#e6f0ff_0%,#f4f7fc_55%,#eef2f9_100%)] text-slate-900'
      }`}
    >
      {/* Top-Right Theme Switch */}
      <button
        type="button"
        onClick={() => {
          soundEffects.play('click');
          themeManager.toggleNightMode();
        }}
        className={`fixed top-[calc(env(safe-area-inset-top,0px)+1rem)] right-4 z-20 min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors backdrop-blur-md ${
          isDark
            ? 'bg-[#09152c]/85 border-sky-400/20 text-sky-200 hover:bg-[#102347]'
            : 'bg-white/90 border-blue-200 text-slate-700 hover:bg-blue-50'
        }`}
        title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        aria-label="Toggle Theme"
      >
        {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      {/* Main Sign-In Card */}
      <div
        className={`w-full max-w-md rounded-3xl border overflow-hidden my-auto backdrop-blur-xl ${
          isDark
            ? 'liquid-modal-shell border-sky-400/18 text-slate-100 shadow-[0_24px_64px_rgba(2,6,23,0.72)]'
            : 'bg-white/95 border-blue-100 text-slate-900 shadow-xl'
        }`}
      >
        <div
          className={`px-6 pt-8 pb-6 text-center border-b ${
            isDark ? 'border-sky-400/12' : 'border-blue-100'
          }`}
        >
          <div className="flex justify-center mb-3.5">
            <JarvisAvatar size="lg" />
          </div>
          <h1 className="text-xl font-semibold tracking-[0.14em] uppercase">JARVIS</h1>
          <p
            className={`mt-1 text-xs ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            Personal AI Voice Assistant · Secure Sign-In
          </p>
        </div>

        {isOffline && (
          <div
            className={`mx-6 mt-4 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
              isDark
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-800'
            }`}
          >
            <WifiOff className="h-4 w-4 shrink-0 text-amber-500" />
            <span>No internet connection. Please turn on internet to sign in.</span>
          </div>
        )}

        <div className="px-6 pt-5">
          <div
            className={`grid grid-cols-2 gap-1 rounded-xl p-1 border ${
              isDark ? 'bg-[#071226] border-sky-400/12' : 'bg-blue-50 border-blue-100'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setAuthTab('google');
                setErrorMsg(null);
              }}
              className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                authTab === 'google'
                  ? 'liquid-send-btn text-white'
                  : isDark
                  ? 'text-slate-400 hover:text-sky-200'
                  : 'text-slate-600 hover:text-blue-900'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Google</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                setAuthTab('mobile');
                setErrorMsg(null);
              }}
              className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                authTab === 'mobile'
                  ? 'liquid-send-btn text-white'
                  : isDark
                  ? 'text-slate-400 hover:text-sky-200'
                  : 'text-slate-600 hover:text-blue-900'
              }`}
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Mobile OTP</span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {errorMsg && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                isDark
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-rose-300 bg-rose-50 text-rose-800'
              }`}
            >
              <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed whitespace-pre-line">{errorMsg}</div>
            </div>
          )}

          {authTab === 'google' ? (
            <div className="space-y-4">
              {rememberedUser && (
                <div
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    isDark
                      ? 'bg-[#091630] border-sky-400/18'
                      : 'bg-blue-50/70 border-blue-100'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium flex items-center gap-1.5 text-cyan-400">
                      <ScanFace className="w-3.5 h-3.5" />
                      <span>Fast Unlock</span>
                    </span>
                    <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Enrolled
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleBiometricUnlock}
                    disabled={loading}
                    className="liquid-send-btn w-full min-h-[44px] py-2.5 px-4 rounded-xl text-white font-medium text-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Fingerprint className="w-4 h-4" />
                    <span>
                      {loading
                        ? 'Verifying...'
                        : `Unlock as ${rememberedUser.displayName || 'Boss'}`}
                    </span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className={`w-full min-h-[48px] flex items-center justify-center gap-3 rounded-xl font-semibold py-3 px-4 text-sm transition-colors disabled:opacity-50 cursor-pointer border ${
                  isDark
                    ? 'bg-white hover:bg-zinc-100 text-zinc-900 border-white/20'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-white border-zinc-900'
                }`}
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
                <span>
                  {loading
                    ? isAndroidApk
                      ? 'Waiting for Chrome Sign-In...'
                      : 'Signing in...'
                    : isAndroidApk
                    ? 'Continue with Google in Chrome'
                    : 'Continue with Google'}
                </span>
              </button>

              {loading && (
                <button
                  type="button"
                  onClick={handleCancelGoogleSignIn}
                  className={`w-full min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    isDark
                      ? 'border-white/10 text-zinc-300 hover:bg-white/5'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel Sign-In</span>
                </button>
              )}

              {isAndroidApk && !loading && (
                <button
                  type="button"
                  onClick={handleDirectGoogleSignIn}
                  className={`w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    errorMsg
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/22'
                      : isDark
                      ? 'border-sky-400/18 text-slate-200 hover:bg-sky-400/10'
                      : 'border-blue-200 text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5 text-sky-400" />
                  <span>Direct Google Login (No Server Required)</span>
                </button>
              )}

              {isAndroidApk && !loading && (
                <div className="pt-1 space-y-2">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400">
                    <div className={`h-px flex-1 ${isDark ? 'bg-sky-400/15' : 'bg-blue-200'}`} />
                    <span>ya offline / direct mode</span>
                    <div className={`h-px flex-1 ${isDark ? 'bg-sky-400/15' : 'bg-blue-200'}`} />
                  </div>
                  <button
                    type="button"
                    onClick={handleInstantLocalStart}
                    className={`w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl border font-medium py-2.5 px-4 text-xs transition-colors cursor-pointer ${
                      isDark
                        ? 'border-sky-400/32 bg-sky-500/12 hover:bg-sky-500/20 text-sky-200'
                        : 'border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    <span>Start JARVIS (Bina Website Link ke)</span>
                  </button>
                </div>
              )}

              <p
                className={`text-[11px] text-center leading-relaxed ${
                  isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {isAndroidApk
                  ? 'Google account se Chrome ya Direct Login karein — bina kisi website link ke offline mode bhi available hai.'
                  : 'Uses official Google OAuth 2.0. JARVIS never sees or stores your Google password.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                  isDark
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-800'
                }`}
              >
                <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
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
                className="liquid-send-btn w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-white font-medium py-2.5 px-4 text-xs transition-all cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>Use Google Sign-In</span>
              </button>
            </div>
          )}

          {isAndroidApk && (
            <div
              className={`rounded-xl border ${
                isDark ? 'border-sky-400/16 bg-[#08152d]/80' : 'border-blue-100 bg-blue-50/50'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  const next = !showServerPanel;
                  setShowServerPanel(next);
                  if (next && !serverStatus && hasCustomApiOriginOverride()) {
                    void runServerProbe();
                  }
                }}
                className={`w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium cursor-pointer ${
                  isDark ? 'text-slate-200' : 'text-slate-700'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Server className="w-3.5 h-3.5 text-sky-400" />
                  <span>Server URL Setup (APK Chrome Login)</span>
                </span>
                {showServerPanel ? (
                  <ChevronUp className="w-3.5 h-3.5 opacity-70" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                )}
              </button>

              {showServerPanel && (
                <div className={`px-3.5 pb-3.5 pt-2 space-y-2.5 border-t ${isDark ? 'border-sky-400/12' : 'border-blue-100'}`}>
                  <input
                    type="url"
                    value={serverUrlInput}
                    onChange={(e) => {
                      setServerUrlInput(e.target.value);
                      if (serverNotice) setServerNotice(null);
                    }}
                    placeholder={getDefaultRemoteApiOrigin()}
                    className={`w-full min-h-[38px] px-3 rounded-lg border text-xs outline-none ${
                      isDark
                        ? 'bg-[#050e20] border-sky-400/18 text-slate-100 placeholder-slate-500 focus:border-sky-400/50'
                        : 'bg-white border-blue-200 text-slate-900 placeholder-slate-400'
                    }`}
                  />
                  {serverNotice && (
                    <p className="text-[11px] text-amber-400 leading-relaxed">{serverNotice}</p>
                  )}
                  {serverStatus && (
                    <div
                      className={`text-[11px] flex items-start gap-1.5 leading-relaxed ${
                        serverStatus.ok
                          ? 'text-cyan-400'
                          : !hasCustomApiOriginOverride() && (serverStatus.errorType === 'auth' || serverStatus.errorType === 'not_found')
                          ? 'text-slate-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {serverStatus.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>
                        {!serverStatus.ok && !hasCustomApiOriginOverride() && (serverStatus.errorType === 'auth' || serverStatus.errorType === 'not_found')
                          ? 'Default preview link ki zaroorat nahi hai — upar "Start JARVIS (Bina Website Link ke)" button se app bina website ke turant chalegi.'
                          : serverStatus.reason}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleSaveServerUrl}
                      disabled={probingServer}
                      className="liquid-send-btn min-h-[34px] px-3 rounded-lg text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                    >
                      {probingServer ? 'Checking...' : 'Save & Test'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        const def = getDefaultRemoteApiOrigin();
                        setServerNotice(null);
                        setCustomApiOrigin(null);
                        setServerUrlInput(def);
                        void runServerProbe(def);
                      }}
                      disabled={probingServer}
                      className={`min-h-[34px] px-3 rounded-lg border text-xs font-medium cursor-pointer ${
                        isDark
                          ? 'border-sky-400/18 text-slate-300 hover:bg-sky-400/10'
                          : 'border-blue-200 text-slate-700 hover:bg-blue-50'
                      }`}
                    >
                      Reset Default
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            className={`pt-3 border-t flex items-center justify-center gap-2 text-[11px] ${
              isDark ? 'border-sky-400/12 text-slate-400' : 'border-blue-100 text-slate-500'
            }`}
          >
            <Shield className="w-3.5 h-3.5 text-sky-400" />
            <span>Encrypted Session Persistence</span>
          </div>
        </div>
      </div>
    </div>
  );
};
