import React, { useState, useEffect } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import { authManager, extractNameFromEmail, CustomEmailUser } from '../modules/AuthManager';
import { themeManager } from '../modules/ThemeManager';
import { soundEffects } from '../modules/SoundEffects';
import { LiquidAmbientBackground } from '../utils/liquidGlass';
import {
  X,
  LogOut,
  CheckCircle,
  Shield,
  AlertCircle,
  User as UserIcon,
  Edit2,
  Check,
  Sparkles,
  Trash2,
  Fingerprint,
  ScanFace,
} from 'lucide-react';
import { chatHistoryManager } from '../modules/ChatHistoryManager';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: FirebaseUser | CustomEmailUser | null;
  onUserChanged: (user: any) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUserChanged,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [appUid, setAppUid] = useState<string>(() => authManager.getCustomUid());
  const [isEditingUid, setIsEditingUid] = useState<boolean>(false);
  const [tempUid, setTempUid] = useState<string>(appUid);
  const [uidSaveSuccess, setUidSaveSuccess] = useState<boolean>(false);

  const [showConfirmDelete, setShowConfirmDelete] = useState<boolean>(false);
  const isBiometricAvailable = authManager.isBiometricSupported();

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    soundEffects.play('click');
    setErrorMsg(null);
    setLoading(true);
    try {
      const user = await authManager.signInWithGoogle();
      onUserChanged(user);
      soundEffects.play('confirm');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google OAuth sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    soundEffects.play('click');
    setLoading(true);
    try {
      await authManager.signOut();
      onUserChanged(null);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Sign-out failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAccountAndHistory = async () => {
    soundEffects.play('click');
    setLoading(true);
    try {
      chatHistoryManager.clearHistory();
      await authManager.deleteAccountAndAllData();
      soundEffects.play('complete');
      onUserChanged(null);
      setShowConfirmDelete(false);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Account deletion failed.');
    } finally {
      setLoading(false);
    }
  };

  const displayName =
    currentUser?.displayName ||
    (currentUser?.email ? extractNameFromEmail(currentUser.email) : 'Boss');
  const connectedIdentity =
    (currentUser as CustomEmailUser)?.phoneNumber ||
    currentUser?.email ||
    'Verified Account';

  const textPrimary = isDark ? 'text-white' : 'text-[#0f1f18]';
  const textSecondary = isDark ? 'text-slate-300' : 'text-slate-700';
  const accentText = isDark ? 'text-emerald-300' : 'text-emerald-700';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-[#050b09]/92' : 'bg-slate-900/20'
      } backdrop-blur-sm`}
    >
      <div
        className={`w-full max-w-md liquid-glass-elevated rounded-3xl overflow-hidden relative ${
          isDark ? 'text-white border-emerald-500/20 bg-[#07110e]' : 'text-[#0f1f18] border-white/80'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header */}
        <div
          className={`relative z-10 px-6 py-4 border-b liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-emerald-500/15 bg-[#07110e]/95' : 'border-white/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-400 flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className={`text-base font-bold tracking-wide flex items-center gap-1.5 ${textPrimary}`}>
                Account & Profile
              </h2>
              <p className={`text-[11px] font-mono ${accentText}`}>
                JARVIS Cloud Identity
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
        <div className="relative z-10 p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs whitespace-pre-line">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {currentUser ? (
            /* Signed In View */
            <div className="space-y-4">
              <div className="flex items-center gap-3.5 p-4 rounded-2xl liquid-glass">
                {currentUser.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={displayName}
                    className="w-14 h-14 rounded-full border-2 border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.45)] object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-600 flex items-center justify-center text-white font-bold text-xl shadow-[0_0_12px_rgba(16,185,129,0.45)]">
                    {displayName[0]?.toUpperCase() || 'B'}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className={`font-semibold text-sm truncate ${textPrimary}`}>
                      {displayName}
                    </h3>
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  </div>
                  <p className={`text-xs font-mono truncate ${textSecondary}`}>
                    {connectedIdentity}
                  </p>
                  <div className="flex items-center gap-1 mt-1 text-[10px] text-emerald-400 font-mono">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>Active Session Synced</span>
                  </div>
                </div>
              </div>

              {/* Status details */}
              <div className={`p-3.5 rounded-xl liquid-glass-subtle space-y-2 text-xs font-mono ${textSecondary}`}>
                <div className="flex justify-between items-center">
                  <span>Display on Screen:</span>
                  <span className={`font-semibold ${accentText}`}>{displayName}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span>Connected Identity:</span>
                  <span className="truncate max-w-[190px]">{connectedIdentity}</span>
                </div>
              </div>

              {/* Biometric & Face ID Status */}
              <div className="p-3.5 rounded-2xl liquid-glass border border-emerald-500/20 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-950/60 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
                    {isBiometricAvailable ? <Fingerprint className="w-4 h-4" /> : <ScanFace className="w-4 h-4" />}
                  </div>
                  <div>
                    <span className={`font-semibold block ${textPrimary}`}>Biometric &amp; Face ID</span>
                    <span className={`text-[10px] font-mono ${isDark ? 'text-emerald-300/80' : 'text-emerald-700'}`}>
                      {isBiometricAvailable ? 'Ready for Quick Unlock' : 'Device Authentication Active'}
                    </span>
                  </div>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 font-mono ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
                  Enrolled
                </span>
              </div>

              {/* App UID / User ID Card (Editable) */}
              <div className="p-4 rounded-2xl liquid-glass border border-emerald-500/30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span className={`text-xs font-bold uppercase tracking-wider ${accentText}`}>
                      App UID (User ID)
                    </span>
                  </div>
                  {!isEditingUid && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        setTempUid(appUid);
                        setIsEditingUid(true);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] liquid-circle-btn flex items-center gap-1 cursor-pointer ${
                        isDark ? 'text-emerald-300 hover:text-white' : 'text-emerald-700 hover:text-emerald-950'
                      }`}
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Change UID</span>
                    </button>
                  )}
                </div>

                {isEditingUid ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={tempUid}
                        onChange={(e) => setTempUid(e.target.value)}
                        placeholder="@your_custom_uid"
                        className="flex-1 px-3 py-1.5 text-xs font-mono rounded-xl bg-[#050b09]/70 border border-emerald-400 text-emerald-200 focus:outline-none focus:ring-1 focus:ring-emerald-300"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const updated = authManager.setCustomUid(tempUid);
                          setAppUid(updated);
                          setIsEditingUid(false);
                          setUidSaveSuccess(true);
                          soundEffects.play('confirm');
                          setTimeout(() => setUidSaveSuccess(false), 3000);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingUid(false)}
                        className="px-2 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] text-slate-400 font-mono">Suggestions:</span>
                      {['@mohit_gurjar', '@boss_mohit', '@jarvis_master', '@mohit_ai'].map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => setTempUid(sug)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/25 text-emerald-300 hover:border-emerald-400 cursor-pointer"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-2 rounded-xl bg-emerald-950/25 border border-emerald-500/20">
                    <span className={`font-mono text-sm font-bold tracking-wide ${accentText}`}>
                      {appUid}
                    </span>
                    <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Active App Handle
                    </span>
                  </div>
                )}

                {uidSaveSuccess && (
                  <p className="text-[11px] text-emerald-400 font-mono flex items-center gap-1">
                    <Check className="w-3 h-3 text-emerald-400" />
                    App UID successfully updated to {appUid}!
                  </p>
                )}
              </div>

              {/* Sign Out & Delete Account Actions */}
              <div className="space-y-2 pt-1">
                <button
                  onClick={handleSignOut}
                  disabled={loading}
                  className={`w-full py-2.5 px-4 rounded-xl bg-emerald-950/35 hover:bg-emerald-950/55 border border-emerald-500/30 font-semibold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    isDark ? 'text-emerald-300' : 'text-emerald-800'
                  }`}
                >
                  <LogOut className="w-4 h-4" />
                  <span>{loading ? 'Signing out...' : 'Sign Out (Logout)'}</span>
                </button>

                {showConfirmDelete ? (
                  <div className="p-3 rounded-2xl bg-rose-950/40 border border-rose-500/40 space-y-2">
                    <p className="text-xs text-rose-200">
                      Kya aap sach mein apna account data aur cloud chats permanently delete karna chahte hain?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleDeleteAccountAndHistory}
                        disabled={loading}
                        className="flex-1 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer"
                      >
                        Yes, Delete Everything
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowConfirmDelete(false)}
                        className="px-3 py-1.5 rounded-xl bg-white/10 text-slate-300 text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowConfirmDelete(true)}
                    className="w-full py-2 text-[11px] font-mono text-rose-400 hover:text-rose-300 flex items-center justify-center gap-1.5 cursor-pointer opacity-80 hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Account Data &amp; Cloud History</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Not Signed In View */
            <div className="text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-emerald-500/20 to-amber-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.25)]">
                <UserIcon className="w-7 h-7" />
              </div>

              <div>
                <h3 className={`font-bold text-base ${textPrimary}`}>
                  Connect Your Google Account
                </h3>
                <p className={`text-xs mt-1 max-w-xs mx-auto ${textSecondary}`}>
                  Authenticate with Google OAuth 2.0 to sync your profile and session with JARVIS.
                </p>
              </div>

              {/* Official Google Sign-In Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full py-3 px-4 rounded-2xl bg-white/90 hover:bg-white text-slate-900 font-semibold text-sm flex items-center justify-center gap-3 transition-transform hover:scale-[1.01] shadow-md cursor-pointer border border-slate-300"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>{loading ? 'Authenticating with Google...' : 'Continue with Google (Gmail)'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
