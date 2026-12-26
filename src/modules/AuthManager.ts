import {
  User as FirebaseUser,
  GoogleAuthProvider,
  RecaptchaVerifier,
  ConfirmationResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithCredential,
  getRedirectResult,
  signInWithPhoneNumber,
  signOut,
} from 'firebase/auth';
import { doc, setDoc, collection } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, getDb, googleProvider, isFirestoreConfigured } from '../firebase';
import { handleFirestoreError, OperationType } from '../firebaseErrors';
import {
  classifyApiFailure,
  isAuthGateUrlOrBody,
  markRemoteOriginBlocked,
  nativeHttpRequestViaBridge,
  resolveApiUrl,
} from '../utils/apiOrigin';

export interface UserProfileData {
  uid: string;
  email: string;
  phoneNumber?: string;
  displayName: string;
  photoURL: string;
  authProvider?: 'google' | 'mobile' | 'email' | 'local';
  createdAt: string;
  lastLoginAt: string;
}

export interface CustomEmailUser {
  uid: string;
  email: string;
  phoneNumber?: string;
  displayName: string;
  photoURL?: string;
  authProvider?: 'google' | 'mobile' | 'email' | 'local';
  isLocalGuest?: boolean;
  sessionToken?: string;
  sessionCreatedAt?: number;
  sessionExpiresAt?: number;
}

const SESSION_STORAGE_KEY = 'jarvis_auth_session_v2';
const LEGACY_EMAIL_KEY = 'jarvis_email_profile';
const GMAIL_OAUTH_TOKEN_KEY = 'jarvis_gmail_oauth_token_v1';
const PENDING_OAUTH_SESSION_KEY = 'jarvis_pending_google_oauth_session';
const PENDING_BROWSER_OAUTH_ATTEMPT_KEY = 'jarvis_pending_browser_oauth_attempt_v1';

function getApiUrl(path: string): string {
  return resolveApiUrl(path);
}

export function isAndroidNativeEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  if (
    w.JarvisAndroid &&
    (typeof w.JarvisAndroid.openUrlInChrome === 'function' ||
      typeof w.JarvisAndroid.startNativeGoogleOAuth === 'function')
  ) {
    return true;
  }
  const proto = window.location.protocol;
  const host = window.location.hostname;
  return proto === 'capacitor:' || proto === 'file:' || (host === 'localhost' && !window.location.port);
}

export function extractNameFromEmail(email: string): string {
  if (!email || typeof email !== 'string' || !email.includes('@')) return 'Boss';
  const prefix = email.split('@')[0] || '';
  const cleaned = prefix.replace(/[._\-+0-9]/g, ' ').trim();
  if (cleaned) {
    return cleaned
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }
  return prefix ? prefix.charAt(0).toUpperCase() + prefix.slice(1) : 'Boss';
}

export function getUserDisplayName(user: FirebaseUser | CustomEmailUser | null): {
  name: string;
  email: string;
  phoneNumber?: string;
  isLoggedIn: boolean;
} {
  if (!user) {
    return { name: 'Boss', email: '', isLoggedIn: false };
  }
  const phone = (user as CustomEmailUser).phoneNumber || (user as FirebaseUser).phoneNumber || undefined;
  if (user.displayName && user.displayName.trim() && user.displayName !== 'Mohit') {
    return {
      name: user.displayName.trim(),
      email: user.email || (phone ? `+91 ${phone.replace(/^\+91/, '')}` : ''),
      phoneNumber: phone,
      isLoggedIn: true,
    };
  }
  if (user.email && !user.email.endsWith('@phone.jarvis.auth')) {
    const derived = extractNameFromEmail(user.email);
    return { name: derived, email: user.email, phoneNumber: phone, isLoggedIn: true };
  }
  if (phone) {
    const cleanPhone = phone.replace(/^\+91/, '');
    return {
      name: user.displayName?.trim() || `User ${cleanPhone.slice(-4)}`,
      email: `+91 ${cleanPhone}`,
      phoneNumber: `+91${cleanPhone}`,
      isLoggedIn: true,
    };
  }
  return { name: 'Boss', email: '', isLoggedIn: false };
}

type AuthListener = (user: FirebaseUser | CustomEmailUser | null) => void;

class AuthManager {
  private currentUser: FirebaseUser | CustomEmailUser | null = null;
  private listeners: Set<AuthListener> = new Set();
  private initialized: boolean = false;
  private phoneConfirmationResult: ConfirmationResult | null = null;
  private recaptchaVerifier: RecaptchaVerifier | null = null;
  private activeOtpChannel: 'backend_sms' | 'firebase_phone' | null = null;

  constructor() {
    this.restorePersistedSession();

    // Remove any legacy fake OTP storage keys if present from older versions
    if (typeof window !== 'undefined') {
      try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith('jarvis_pending_otp_store')) {
            sessionStorage.removeItem(k);
          }
        }
      } catch {}
    }

    // Check redirect result if standard Firebase redirect was completed
    getRedirectResult(auth)
      .then(async (result) => {
        if (result && result.user) {
          const cred = GoogleAuthProvider.credentialFromResult(result);
          if (cred?.accessToken) {
            this.setGmailAccessToken(cred.accessToken);
          }
          this.currentUser = result.user;
          this.persistSessionFromFirebaseUser(result.user);
          await this.syncUserProfile(result.user);
          this.notifyListeners();
        }
      })
      .catch((err) => {
        console.warn('Redirect sign-in check:', err?.message || err);
      });

    // Check if Android native activity received a deep-link OAuth redirect intent on launch
    this.checkPendingAndroidDeepLinkRedirect();

    onAuthStateChanged(auth, async (user) => {
      if (user) {
        this.currentUser = user;
        this.persistSessionFromFirebaseUser(user);
        await this.syncUserProfile(user);
      } else {
        const restored = this.restorePersistedSession();
        if (!restored) {
          this.currentUser = null;
        }
      }
      this.initialized = true;
      this.notifyListeners();
    });
  }

  private activeBrowserOAuthCancel: ((reason?: string) => void) | null = null;

  public cancelPendingGoogleSignIn(reason: string = 'Google sign-in cancel kar diya gaya.'): void {
    try {
      localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
      localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
    } catch {}
    if (this.activeBrowserOAuthCancel) {
      const cancelFn = this.activeBrowserOAuthCancel;
      this.activeBrowserOAuthCancel = null;
      cancelFn(reason);
    }
  }

  private async fetchOAuthPollPayload(
    pollUrl: string
  ): Promise<{
    kind: 'pending' | 'completed' | 'error' | 'server_config_error' | 'transient';
    idToken?: string;
    accessToken?: string;
    error?: string;
    serverReason?: string;
  }> {
    try {
      const res = await fetch(pollUrl, { cache: 'no-store' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const redirectedToAuth = Boolean(res.redirected && isAuthGateUrlOrBody(res.url || ''));
      if (redirectedToAuth || res.status === 401 || res.status === 403 || res.status === 404 || !ct.includes('application/json')) {
        let bodyText = '';
        if (ct.includes('text/html')) {
          bodyText = await res.text().catch(() => '');
        }
        const isAuth = redirectedToAuth || res.status === 401 || res.status === 403 || isAuthGateUrlOrBody(res.url || '', bodyText);
        const classified = classifyApiFailure({
          status: res.status || (isAuth ? 403 : 404),
          redirectedToAuth: isAuth,
          nonJsonResponse: !ct.includes('application/json'),
        });
        if (/^https?:\/\//i.test(pollUrl)) {
          markRemoteOriginBlocked(pollUrl);
        }
        return { kind: 'server_config_error', serverReason: classified.userMessageHi };
      }
      if (!res.ok) return { kind: 'transient' };
      const data: any = await res.json();
      if (data?.status === 'completed' && (data.idToken || data.accessToken)) {
        return { kind: 'completed', idToken: data.idToken, accessToken: data.accessToken };
      }
      if (data?.status === 'error') {
        return { kind: 'error', error: data.error || 'Google OAuth failed in Chrome.' };
      }
      return { kind: 'pending' };
    } catch {
      if (/^https?:\/\//i.test(pollUrl)) {
        const nativeRes = await nativeHttpRequestViaBridge(pollUrl, { method: 'GET', timeoutMs: 7500 }).catch(
          () => null
        );
        if (nativeRes?.handled) {
          const nativeCt = nativeRes.contentType.toLowerCase();
          const isAuthGate =
            nativeRes.redirectedToAuth ||
            isAuthGateUrlOrBody(nativeRes.location || '', nativeRes.body || '');
          if (isAuthGate || nativeRes.status === 401 || nativeRes.status === 403 || nativeRes.status === 404 || nativeRes.cleartextBlocked) {
            const classified = classifyApiFailure({
              status: nativeRes.status || (isAuthGate ? 403 : 404),
              redirectedToAuth: isAuthGate,
              cleartextBlocked: nativeRes.cleartextBlocked,
            });
            markRemoteOriginBlocked(pollUrl);
            return { kind: 'server_config_error', serverReason: classified.userMessageHi };
          }
          if (nativeRes.ok && nativeCt.includes('application/json')) {
            try {
              const data: any = JSON.parse(nativeRes.body || '{}');
              if (data?.status === 'completed' && (data.idToken || data.accessToken)) {
                return { kind: 'completed', idToken: data.idToken, accessToken: data.accessToken };
              }
              if (data?.status === 'error') {
                return { kind: 'error', error: data.error || 'Google OAuth failed in Chrome.' };
              }
              return { kind: 'pending' };
            } catch {}
          }
        }
      }
      return { kind: 'transient' };
    }
  }

  private async completeFirebaseSignInWithTokens(tokens: {
    idToken?: string;
    accessToken?: string;
  }): Promise<FirebaseUser> {
    if (tokens.accessToken) {
      this.setGmailAccessToken(tokens.accessToken);
    }

    const credential = GoogleAuthProvider.credential(
      tokens.idToken || null,
      tokens.accessToken || null
    );
    const userCredential = await signInWithCredential(auth, credential);

    this.currentUser = userCredential.user;
    this.persistSessionFromFirebaseUser(userCredential.user);
    await this.syncUserProfile(userCredential.user);
    this.notifyListeners();
    return userCredential.user;
  }

  private async checkPendingAndroidDeepLinkRedirect() {
    if (typeof window === 'undefined') return;
    try {
      const w = window as any;
      const nativePendingUrl =
        w.JarvisAndroid && typeof w.JarvisAndroid.consumePendingOAuthRedirect === 'function'
          ? String(w.JarvisAndroid.consumePendingOAuthRedirect() || '').trim()
          : '';
      const globalPendingUrl = String(w.__JARVIS_PENDING_OAUTH_URL__ || '').trim();
      if (globalPendingUrl) {
        w.__JARVIS_PENDING_OAUTH_URL__ = '';
        w.__JARVIS_OAUTH_ACK__ = true;
      }
      const pendingUrl = nativePendingUrl || globalPendingUrl;
      const savedSessionId = localStorage.getItem(PENDING_OAUTH_SESSION_KEY);
      if (pendingUrl && savedSessionId && pendingUrl.includes('code=')) {
        localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
        await this.exchangeGoogleOAuthRedirect(pendingUrl, savedSessionId);
        return;
      }

      let coldStartAttemptId = '';
      if (pendingUrl) {
        try {
          const parsed = new URL(pendingUrl);
          if (parsed.searchParams.get('error')) {
            localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
            return;
          }
          const dlIdToken = parsed.searchParams.get('idToken') || '';
          const dlAccessToken = parsed.searchParams.get('accessToken') || '';
          if (dlIdToken || dlAccessToken) {
            localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
            await this.completeFirebaseSignInWithTokens({
              idToken: dlIdToken || undefined,
              accessToken: dlAccessToken || undefined,
            });
            return;
          }
          const urlAttemptId = parsed.searchParams.get('attemptId');
          if (urlAttemptId) coldStartAttemptId = urlAttemptId;
        } catch {}
      }

      if (!coldStartAttemptId) {
        try {
          const rawSavedAttempt = localStorage.getItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
          if (rawSavedAttempt) {
            const parsedSaved = JSON.parse(rawSavedAttempt);
            if (
              parsedSaved?.attemptId &&
              typeof parsedSaved.createdAt === 'number' &&
              Date.now() - parsedSaved.createdAt < 3 * 60 * 1000
            ) {
              coldStartAttemptId = String(parsedSaved.attemptId);
            } else {
              localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
            }
          }
        } catch {}
      }

      if (coldStartAttemptId) {
        const pollUrl = getApiUrl(`/api/auth/google/mobile-poll?attemptId=${encodeURIComponent(coldStartAttemptId)}`);
        const outcome = await this.fetchOAuthPollPayload(pollUrl);
        if (outcome.kind === 'completed') {
          localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
          await this.completeFirebaseSignInWithTokens({
            idToken: outcome.idToken,
            accessToken: outcome.accessToken,
          });
        } else if (outcome.kind === 'error') {
          localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
        }
      }
    } catch (e) {
      console.warn('Pending deep-link OAuth check failed:', e);
    }
  }

  private restorePersistedSession(): CustomEmailUser | null {
    if (typeof window === 'undefined') return null;
    try {
      const rawSession = localStorage.getItem(SESSION_STORAGE_KEY);
      if (rawSession) {
        const parsed: CustomEmailUser = JSON.parse(rawSession);
        // Reject any legacy unverified email-only sessions so fake logins cannot persist
        if (parsed && parsed.uid && parsed.uid.startsWith('google_email_')) {
          localStorage.removeItem(SESSION_STORAGE_KEY);
          localStorage.removeItem(LEGACY_EMAIL_KEY);
          return null;
        }
        if (parsed && parsed.uid && (!parsed.sessionExpiresAt || parsed.sessionExpiresAt > Date.now())) {
          this.currentUser = parsed;
          return parsed;
        } else {
          localStorage.removeItem(SESSION_STORAGE_KEY);
        }
      }
      const savedLegacy = localStorage.getItem(LEGACY_EMAIL_KEY);
      if (savedLegacy) {
        const parsedLegacy: CustomEmailUser = JSON.parse(savedLegacy);
        if (parsedLegacy && parsedLegacy.uid && !parsedLegacy.uid.startsWith('google_email_')) {
          const upgraded: CustomEmailUser = {
            ...parsedLegacy,
            sessionToken: `tok_${Date.now()}`,
            sessionCreatedAt: Date.now(),
            sessionExpiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
          };
          localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(upgraded));
          this.currentUser = upgraded;
          return upgraded;
        } else {
          localStorage.removeItem(LEGACY_EMAIL_KEY);
        }
      }
    } catch (e) {
      console.warn('Failed to restore persisted auth session:', e);
    }
    return null;
  }

  private persistSessionFromFirebaseUser(user: FirebaseUser) {
    if (typeof window === 'undefined') return;
    try {
      const isPhoneUser = Boolean(user.phoneNumber && !user.email);
      const sessionObj: CustomEmailUser = {
        uid: user.uid,
        email: user.email || (user.phoneNumber ? `+91 ${user.phoneNumber.replace(/^\+91/, '')}` : ''),
        phoneNumber: user.phoneNumber || undefined,
        displayName:
          user.displayName ||
          (user.email ? extractNameFromEmail(user.email) : user.phoneNumber ? `User ${user.phoneNumber.slice(-4)}` : 'Boss'),
        photoURL: user.photoURL || undefined,
        authProvider: isPhoneUser ? 'mobile' : 'google',
        sessionToken: `fb_${user.uid}_${Date.now()}`,
        sessionCreatedAt: Date.now(),
        sessionExpiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionObj));
      localStorage.setItem(LEGACY_EMAIL_KEY, JSON.stringify(sessionObj));
      localStorage.removeItem('jarvis_explicit_signout_v1');
    } catch {}
  }

  private persistCustomSession(profile: CustomEmailUser) {
    if (typeof window === 'undefined') return;
    try {
      const withExpiry: CustomEmailUser = {
        ...profile,
        sessionToken: profile.sessionToken || `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        sessionCreatedAt: profile.sessionCreatedAt || Date.now(),
        sessionExpiresAt: profile.sessionExpiresAt || Date.now() + 30 * 24 * 60 * 60 * 1000,
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(withExpiry));
      localStorage.setItem(LEGACY_EMAIL_KEY, JSON.stringify(withExpiry));
      localStorage.removeItem('jarvis_explicit_signout_v1');
    } catch {}
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    if (this.initialized || this.currentUser) {
      listener(this.currentUser);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    for (const listener of this.listeners) {
      try {
        listener(this.currentUser);
      } catch (err) {
        console.error('Error in auth listener:', err);
      }
    }
  }

  public getUser(): FirebaseUser | CustomEmailUser | null {
    return this.currentUser;
  }

  public isAuthenticated(): boolean {
    if (!this.currentUser) return false;
    const custom = this.currentUser as CustomEmailUser;
    if (custom.sessionExpiresAt && custom.sessionExpiresAt <= Date.now()) {
      return false;
    }
    return Boolean(this.currentUser.uid);
  }

  public isReady(): boolean {
    return this.initialized;
  }

  public setGmailAccessToken(token: string): void {
    try {
      sessionStorage.setItem(GMAIL_OAUTH_TOKEN_KEY, token);
      localStorage.setItem(GMAIL_OAUTH_TOKEN_KEY, token);
    } catch {}
  }

  public getGmailAccessToken(): string | null {
    try {
      return (
        sessionStorage.getItem(GMAIL_OAUTH_TOKEN_KEY) ||
        localStorage.getItem(GMAIL_OAUTH_TOKEN_KEY) ||
        null
      );
    } catch {
      return null;
    }
  }

  public clearGmailAccessToken(): void {
    try {
      sessionStorage.removeItem(GMAIL_OAUTH_TOKEN_KEY);
      localStorage.removeItem(GMAIL_OAUTH_TOKEN_KEY);
    } catch {}
  }

  public async authorizeGmailOAuth(): Promise<string> {
    await this.signInWithGoogle();
    const token = this.getGmailAccessToken();
    if (!token) {
      throw new Error('Google OAuth access token was not returned. Please grant Gmail access during Google sign-in.');
    }
    return token;
  }

  /**
   * Validates that required Google OAuth & Firebase Auth configuration exists.
   */
  private validateGoogleOAuthConfiguration(): { apiKey: string; authDomain: string; oAuthClientId: string } {
    const apiKey = String(firebaseConfig.apiKey || '').trim();
    const authDomain = String(firebaseConfig.authDomain || '').trim();
    const oAuthClientId = String((firebaseConfig as any).oAuthClientId || '').trim();

    const missing: string[] = [];
    if (!apiKey || apiKey.includes('placeholder')) {
      missing.push('Firebase Web API Key (apiKey in firebase-applet-config.json)');
    }
    if (!authDomain || authDomain.includes('placeholder')) {
      missing.push('Firebase Auth Domain (authDomain in firebase-applet-config.json)');
    }
    if (!oAuthClientId || !oAuthClientId.endsWith('.apps.googleusercontent.com')) {
      missing.push('Google OAuth 2.0 Web Client ID (oAuthClientId in firebase-applet-config.json)');
    }

    if (missing.length > 0) {
      throw new Error(
        `Missing Google OAuth Configuration:\n• ${missing.join('\n• ')}\nPlease configure these in Firebase Console -> Authentication -> Sign-in method -> Google and update firebase-applet-config.json.`
      );
    }

    return { apiKey, authDomain, oAuthClientId };
  }

  private async signInWithGoogleAndroidOAuth(): Promise<FirebaseUser> {
    // Always open external Google Chrome on Android instead of an in-app WebView dialog
    return await this.signInWithGoogleExternalBrowserHandshake();
  }

  private async signInWithGoogleExternalBrowserHandshake(): Promise<FirebaseUser> {
    // Always open external Google Chrome directly without blocking on headless probeServerHealth(),
    // because Chrome can complete AI Studio cookie checks & return tokens via package-locked intent:// deep-link.
    const attemptId = `oauth_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const loginUrl = getApiUrl(`/api/auth/google/mobile-login?attemptId=${encodeURIComponent(attemptId)}`);
    const pollUrl = getApiUrl(`/api/auth/google/mobile-poll?attemptId=${encodeURIComponent(attemptId)}`);

    try {
      localStorage.setItem(
        PENDING_BROWSER_OAUTH_ATTEMPT_KEY,
        JSON.stringify({ attemptId, createdAt: Date.now() })
      );
    } catch {}

    // Prefer native Android Chrome launch on APK so login never opens inside an in-app WebView
    const w = typeof window !== 'undefined' ? (window as any) : undefined;
    if (w?.JarvisAndroid && typeof w.JarvisAndroid.openUrlInChrome === 'function') {
      const started = Boolean(w.JarvisAndroid.openUrlInChrome(loginUrl));
      if (!started) {
        try {
          localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
        } catch {}
        throw new Error('Google Chrome open nahi ho paaya. Kripya Chrome browser install/enable karein.');
      }
    } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
      const popupWin = window.open(loginUrl, '_blank', 'noopener,noreferrer');
      if (!popupWin && typeof document !== 'undefined') {
        const a = document.createElement('a');
        a.href = loginUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } else if (typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = loginUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    const chromeOpenedAt = Date.now();
    let tokens: { idToken?: string; accessToken?: string };
    try {
      tokens = await new Promise<{ idToken?: string; accessToken?: string }>((resolve, reject) => {
        let settled = false;
        let attempts = 0;
        const maxAttempts = 120; // 3 minutes timeout
        let pollingInFlight = false;
        let pollStoppedByAuthGate = false;
        let authGateGraceTimer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
          if (this.activeBrowserOAuthCancel === cancelFromOutside) {
            this.activeBrowserOAuthCancel = null;
          }
          clearInterval(interval);
          if (authGateGraceTimer !== null) {
            clearTimeout(authGateGraceTimer);
            authGateGraceTimer = null;
          }
          if (typeof window !== 'undefined') {
            window.removeEventListener('message', onPostMessage);
            window.removeEventListener('jarvis-oauth-redirect', onDeepLinkRedirect as EventListener);
            window.removeEventListener('jarvis-native-resume', onResumePoll);
          }
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisibilityChange);
          }
        };

        const finishResolve = (val: { idToken?: string; accessToken?: string }) => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
          } catch {}
          resolve(val);
        };

        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            localStorage.removeItem(PENDING_BROWSER_OAUTH_ATTEMPT_KEY);
          } catch {}
          reject(err);
        };

        const cancelFromOutside = (reason?: string) => {
          finishReject(new Error(reason || 'Google sign-in cancel kar diya gaya.'));
        };
        this.activeBrowserOAuthCancel = cancelFromOutside;

        const pollOnce = async () => {
          if (settled || pollingInFlight || pollStoppedByAuthGate) return;
          pollingInFlight = true;
          try {
            const outcome = await this.fetchOAuthPollPayload(pollUrl);
            if (settled) return;
            if (outcome.kind === 'completed') {
              finishResolve({ idToken: outcome.idToken, accessToken: outcome.accessToken });
            } else if (outcome.kind === 'error') {
              finishReject(new Error(outcome.error || 'Google OAuth failed in Chrome.'));
            } else if (outcome.kind === 'server_config_error') {
              // Stop redundant polling when APK fetch hits AI Studio Auth Gate / 404,
              // while keeping the deep-link listener alive for Chrome's intent:// return!
              pollStoppedByAuthGate = true;
            }
          } finally {
            pollingInFlight = false;
          }
        };

        const handleCallbackUrl = (cbUrl: string) => {
          if (!cbUrl || settled) return;
          try {
            const parsed = new URL(cbUrl);
            const hashParams =
              parsed.hash && parsed.hash.startsWith('#')
                ? new URLSearchParams(parsed.hash.slice(1))
                : null;
            const getParam = (key: string) =>
              parsed.searchParams.get(key) || hashParams?.get(key) || '';

            const fallbackMode = getParam('fallback');
            if (fallbackMode === 'direct') {
              finishReject(new Error('__JARVIS_FALLBACK_DIRECT_OAUTH__'));
              return;
            }

            const oauthErr = getParam('error');
            if (oauthErr) {
              const errMsg =
                oauthErr === 'cancelled' || oauthErr === 'access_denied'
                  ? 'Google sign-in Chrome mein cancel kar diya gaya.'
                  : getParam('error_description') || oauthErr;
              finishReject(new Error(errMsg));
              return;
            }
            const dlAttempt = getParam('attemptId');
            const dlIdToken = getParam('idToken');
            const dlAccessToken = getParam('accessToken');
            if ((dlIdToken || dlAccessToken) && (!dlAttempt || dlAttempt === attemptId)) {
              finishResolve({
                idToken: dlIdToken || undefined,
                accessToken: dlAccessToken || undefined,
              });
              return;
            }
          } catch {}
          if (!pollStoppedByAuthGate) {
            void pollOnce();
            setTimeout(() => {
              if (!settled && !pollStoppedByAuthGate) void pollOnce();
            }, 450);
          }
        };

        const onPostMessage = (ev: MessageEvent) => {
          if (settled) return;
          const msg = ev?.data;
          if (
            msg &&
            typeof msg === 'object' &&
            msg.type === 'jarvis_google_oauth_complete' &&
            msg.attemptId === attemptId &&
            (msg.idToken || msg.accessToken)
          ) {
            finishResolve({ idToken: msg.idToken, accessToken: msg.accessToken });
          }
        };

        const onDeepLinkRedirect = (event: Event) => {
          if (settled) return;
          if (typeof window !== 'undefined') {
            (window as any).__JARVIS_OAUTH_ACK__ = true;
            (window as any).__JARVIS_PENDING_OAUTH_URL__ = '';
          }
          const detail = (event as CustomEvent)?.detail || {};
          if (detail.error) {
            const msg =
              detail.error === 'cancelled'
                ? 'Google sign-in Chrome mein cancel kar diya gaya.'
                : String(detail.error);
            finishReject(new Error(msg));
            return;
          }
          const cbUrl = String(detail.callbackUrl || '').trim();
          if (cbUrl) {
            handleCallbackUrl(cbUrl);
          } else if (!pollStoppedByAuthGate) {
            void pollOnce();
          }
        };

        const checkResumeState = () => {
          if (settled) return;
          try {
            const pendingNativeUrl =
              w?.JarvisAndroid && typeof w.JarvisAndroid.consumePendingOAuthRedirect === 'function'
                ? String(w.JarvisAndroid.consumePendingOAuthRedirect() || '').trim()
                : '';
            if (pendingNativeUrl) {
              handleCallbackUrl(pendingNativeUrl);
              return;
            }
          } catch {}
          if (!pollStoppedByAuthGate) {
            void pollOnce();
            return;
          }
          // When backend polling is blocked by AI Studio Auth Gate and user returns from Chrome,
          // wait briefly for intent:// deep-link delivery instead of spinning for 3 minutes.
          if (Date.now() - chromeOpenedAt > 1200 && authGateGraceTimer === null) {
            authGateGraceTimer = setTimeout(() => {
              authGateGraceTimer = null;
              if (settled) return;
              finishReject(
                new Error(
                  'Chrome login complete nahi ho paaya. Niche "Direct Google Login (No Server Required)" button par tap karein, ya Chrome mein login poora karke Return to JARVIS dabayein.'
                )
              );
            }, 1350);
          }
        };

        const onResumePoll = () => {
          checkResumeState();
        };

        const onVisibilityChange = () => {
          if (document.visibilityState === 'visible') {
            checkResumeState();
          }
        };

        if (typeof window !== 'undefined') {
          window.addEventListener('message', onPostMessage);
          window.addEventListener('jarvis-oauth-redirect', onDeepLinkRedirect as EventListener);
          window.addEventListener('jarvis-native-resume', onResumePoll);
        }
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVisibilityChange);
        }

        const interval = setInterval(() => {
          if (settled) return;
          attempts += 1;
          if (attempts > maxAttempts) {
            finishReject(
              new Error('Google sign-in timed out waiting for Chrome authorization. Please try again.')
            );
            return;
          }
          void pollOnce();
        }, 1500);
      });
    } catch (err: any) {
      if (err?.message === '__JARVIS_FALLBACK_DIRECT_OAUTH__') {
        return await this.signInWithGoogleDirectNoServer();
      }
      throw err;
    }

    return await this.completeFirebaseSignInWithTokens(tokens);
  }

  private async exchangeGoogleOAuthRedirect(callbackUrl: string, sessionId: string): Promise<FirebaseUser> {
    const { apiKey, authDomain } = this.validateGoogleOAuthConfiguration();

    // Check if callbackUrl contains an OAuth error parameter
    try {
      const parsedUrl = new URL(callbackUrl);
      const oauthError = parsedUrl.searchParams.get('error');
      const oauthErrorDesc = parsedUrl.searchParams.get('error_description');
      if (oauthError) {
        if (oauthError === 'access_denied') {
          throw new Error('Google sign-in permission was denied by the user.');
        }
        if (oauthError === 'redirect_uri_mismatch' || oauthError === 'invalid_client') {
          throw new Error(
            `Google OAuth Configuration Error (${oauthError}): Ensure https://${authDomain}/__/auth/handler is listed in Authorized Redirect URIs for OAuth Client ID ${(firebaseConfig as any).oAuthClientId} in Google Cloud Console.`
          );
        }
        throw new Error(`Google OAuth error: ${oauthErrorDesc || oauthError}`);
      }
    } catch (e: any) {
      if (e?.message?.includes('Google')) throw e;
    }

    // Normalize deep-link callback URL to the Firebase handler URI if returned via jarvis://oauth2redirect
    let requestUri = callbackUrl;
    if (
      callbackUrl.startsWith('jarvis://oauth2redirect') ||
      callbackUrl.startsWith('com.jarvis.assistant://oauth2redirect') ||
      callbackUrl.startsWith('com.googleusercontent.apps.')
    ) {
      const qIndex = callbackUrl.indexOf('?');
      const query = qIndex >= 0 ? callbackUrl.slice(qIndex) : '';
      requestUri = `https://${authDomain}/__/auth/handler${query}`;
    }

    // 3. Exchange authorization code for OAuth tokens via Firebase Identity Toolkit signInWithIdp
    const idpRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestUri,
          sessionId,
          returnSecureToken: true,
          returnIdpCredential: true,
        }),
      }
    );

    const idpData: any = await idpRes.json().catch(() => ({}));
    if (!idpRes.ok || (!idpData?.oauthIdToken && !idpData?.oauthAccessToken)) {
      const errMsg = idpData?.error?.message || 'Failed to exchange Google OAuth code for credentials.';
      throw new Error(
        `Google OAuth token exchange failed: ${errMsg}. Verify that Google Sign-In and Web OAuth Client ID (${(firebaseConfig as any).oAuthClientId}) are properly configured in Firebase Console.`
      );
    }

    if (idpData.oauthAccessToken) {
      this.setGmailAccessToken(idpData.oauthAccessToken);
    }

    // 4. Authenticate Firebase Auth SDK session using the verified Google OAuth credential
    const credential = GoogleAuthProvider.credential(
      idpData.oauthIdToken || null,
      idpData.oauthAccessToken || null
    );
    const userCredential = await signInWithCredential(auth, credential);

    this.currentUser = userCredential.user;
    this.persistSessionFromFirebaseUser(userCredential.user);
    await this.syncUserProfile(userCredential.user);
    this.notifyListeners();
    return userCredential.user;
  }

  /**
   * Direct zero-server Firebase Google OAuth fallback (used only when user explicitly taps
   * "Direct Google Login (No Server Required)" because their backend URL is unreachable/blocked).
   */
  public async signInWithGoogleDirectNoServer(): Promise<FirebaseUser> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('No internet connection available. Please check your network.');
    }
    this.cancelPendingGoogleSignIn();
    const { apiKey, authDomain } = this.validateGoogleOAuthConfiguration();
    const callbackPrefix = `https://${authDomain}/__/auth/handler`;

    const createRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          continueUri: callbackPrefix,
          providerId: 'google.com',
          authFlowType: 'CODE_FLOW',
          oauthScope: 'https://www.googleapis.com/auth/gmail.readonly',
        }),
      }
    );
    const createData: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !createData?.authUri || !createData?.sessionId) {
      throw new Error(
        createData?.error?.message || 'Google OAuth URL create nahi ho paaya. Internet check karein.'
      );
    }

    const w = typeof window !== 'undefined' ? (window as any) : undefined;
    if (!w?.JarvisAndroid || typeof w.JarvisAndroid.startDirectInAppGoogleOAuth !== 'function') {
      return await this.signInWithGoogleExternalBrowserHandshake();
    }

    try {
      localStorage.setItem(PENDING_OAUTH_SESSION_KEY, String(createData.sessionId));
    } catch {}

    const callbackUrl = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (this.activeBrowserOAuthCancel === cancelFn) {
          this.activeBrowserOAuthCancel = null;
        }
        clearTimeout(timer);
        if (typeof window !== 'undefined') {
          window.removeEventListener('jarvis-oauth-redirect', onRedirect as EventListener);
          window.removeEventListener('jarvis-native-resume', checkPendingDirect);
        }
      };
      const finishResolve = (url: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(url);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
        } catch {}
        reject(err);
      };
      const cancelFn = (reason?: string) => {
        finishReject(new Error(reason || 'Google sign-in cancel kar diya gaya.'));
      };
      this.activeBrowserOAuthCancel = cancelFn;

      const onRedirect = (ev: Event) => {
        if (typeof window !== 'undefined') {
          (window as any).__JARVIS_OAUTH_ACK__ = true;
          (window as any).__JARVIS_PENDING_OAUTH_URL__ = '';
        }
        const detail = (ev as CustomEvent)?.detail || {};
        if (detail.error) {
          finishReject(
            new Error(
              detail.error === 'cancelled'
                ? 'Google sign-in cancel kar diya gaya.'
                : String(detail.error)
            )
          );
          return;
        }
        if (detail.callbackUrl) {
          finishResolve(String(detail.callbackUrl));
        }
      };

      const checkPendingDirect = () => {
        if (settled) return;
        try {
          const pending =
            typeof w.JarvisAndroid.consumePendingOAuthRedirect === 'function'
              ? String(w.JarvisAndroid.consumePendingOAuthRedirect() || '').trim()
              : '';
          if (pending) {
            finishResolve(pending);
          }
        } catch {}
      };

      const timer = setTimeout(() => {
        finishReject(new Error('Google sign-in timed out. Please try again.'));
      }, 180_000);

      window.addEventListener('jarvis-oauth-redirect', onRedirect as EventListener);
      window.addEventListener('jarvis-native-resume', checkPendingDirect);
      w.JarvisAndroid.startDirectInAppGoogleOAuth(String(createData.authUri), callbackPrefix);
    });

    try {
      localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
    } catch {}
    return await this.exchangeGoogleOAuthRedirect(callbackUrl, String(createData.sessionId));
  }

  public async signInWithGoogle(): Promise<FirebaseUser | CustomEmailUser> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('No internet connection available. Please check your network.');
    }

    // Validate required Google OAuth config first
    this.validateGoogleOAuthConfiguration();

    // On Android APK / Capacitor WebView, open Google Chrome externally instead of in-app WebView
    if (isAndroidNativeEnvironment()) {
      return await this.signInWithGoogleExternalBrowserHandshake();
    }

    // On standard Web browser, use Firebase Google OAuth popup with automatic GIS / browser handshake fallback
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        this.setGmailAccessToken(cred.accessToken);
      }
      this.currentUser = result.user;
      this.persistSessionFromFirebaseUser(result.user);
      await this.syncUserProfile(result.user);
      this.notifyListeners();
      return result.user;
    } catch (error: any) {
      const code = String(error?.code || '');
      const msg = String(error?.message || '');

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('Google sign-in popup was closed before completing login. Please try again.');
      }
      if (code === 'auth/network-request-failed') {
        throw new Error('Network error while connecting to Google Auth. Check your internet connection.');
      }
      if (code === 'auth/unauthorized-domain') {
        console.warn('Google Sign-in popup unauthorized domain; checking fallback:', error);
        const currentDomain = typeof window !== 'undefined' ? window.location.hostname : 'current domain';
        throw new Error(
          `Missing Google OAuth Domain Configuration (auth/unauthorized-domain): Domain "${currentDomain}" is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`
        );
      }
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('disallowed_useragent')
      ) {
        console.warn('Popup blocked/unsupported; falling back to browser OAuth handshake.');
        return await this.signInWithGoogleExternalBrowserHandshake();
      }
      console.error('Google Sign-in error:', error);
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Missing Google OAuth Configuration (auth/operation-not-allowed): Enable Google Sign-In in Firebase Console -> Authentication -> Sign-in method -> Google.'
        );
      }
      throw new Error(error?.message || 'Google OAuth login failed. Please try again.');
    }
  }

  /**
   * Mobile Number (+91 India) SMS OTP Authentication (Currently Disabled until a real SMS provider is configured)
   */
  public validateIndianMobile(rawPhone: string): string {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    const normalized =
      digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
    if (!/^[6-9]\d{9}$/.test(normalized)) {
      throw new Error('Please enter a valid 10-digit Indian mobile number (+91) starting with 6, 7, 8, or 9.');
    }
    return normalized;
  }

  public async sendMobileOtp(
    _rawPhone: string,
    _isResend: boolean = false
  ): Promise<{
    success: boolean;
    phone: string;
    formattedPhone: string;
    expiresInSec: number;
    resendCooldownSec: number;
  }> {
    throw new Error('Mobile OTP login is currently unavailable. Please use Google Sign-In.');
  }

  public async verifyMobileOtp(
    _rawPhone: string,
    _enteredOtp: string,
    _userName?: string
  ): Promise<FirebaseUser | CustomEmailUser> {
    throw new Error('Mobile OTP login is currently unavailable. Please use Google Sign-In.');
  }

  public continueWithoutWebsiteLogin(customName?: string): CustomEmailUser {
    this.cancelPendingGoogleSignIn('Switched to direct local mode.');
    let savedName = '';
    try {
      savedName = String(localStorage.getItem('jarvis_user_name') || '').trim();
    } catch {}
    const resolvedName = String(customName || savedName || 'Boss').trim() || 'Boss';
    let stableDeviceId = '';
    try {
      stableDeviceId = String(localStorage.getItem('jarvis_local_device_id') || '').trim();
      if (!stableDeviceId) {
        stableDeviceId = `dev_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem('jarvis_local_device_id', stableDeviceId);
      }
    } catch {
      stableDeviceId = 'dev_apk_local';
    }
    const localUser: CustomEmailUser = {
      uid: `local_device_${stableDeviceId}`,
      email: '',
      displayName: resolvedName,
      authProvider: 'local',
      isLocalGuest: true,
      sessionToken: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      sessionCreatedAt: Date.now(),
      sessionExpiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
    };
    this.currentUser = localUser;
    this.persistCustomSession(localUser);
    this.notifyListeners();
    return localUser;
  }

  public wasExplicitlySignedOut(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('jarvis_explicit_signout_v1') === '1';
    } catch {
      return false;
    }
  }

  public async signOut(): Promise<void> {
    try {
      await signOut(auth);
    } catch {}
    this.currentUser = null;
    this.phoneConfirmationResult = null;
    this.activeOtpChannel = null;
    try {
      localStorage.setItem('jarvis_explicit_signout_v1', '1');
      localStorage.removeItem(SESSION_STORAGE_KEY);
      localStorage.removeItem(LEGACY_EMAIL_KEY);
      localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
    } catch {}
    this.notifyListeners();
  }

  private isTransientFirestoreNetworkError(error: unknown): boolean {
    const raw = (error instanceof Error ? error.message : String(error)).toLowerCase();
    return (
      raw.includes('offline') ||
      raw.includes('unavailable') ||
      raw.includes('network') ||
      raw.includes('could not reach cloud firestore') ||
      raw.includes('deadline') ||
      raw.includes('timed out')
    );
  }

  private async syncUserProfile(user: FirebaseUser): Promise<void> {
    if (!isFirestoreConfigured) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const activeDb = getDb();
    if (!activeDb) return;

    const userDocRef = doc(activeDb, 'users', user.uid);
    const derivedName =
      user.displayName || (user.email ? extractNameFromEmail(user.email) : 'Boss');
    const profilePayload: UserProfileData = {
      uid: String(user.uid || '').substring(0, 128),
      email: String(user.email || '').substring(0, 256),
      phoneNumber: String(user.phoneNumber || '').substring(0, 64),
      displayName: String(derivedName || 'Boss').substring(0, 128),
      photoURL: String(user.photoURL || '').substring(0, 1024),
      authProvider: user.phoneNumber && !user.email ? 'mobile' : 'google',
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };

    try {
      await setDoc(userDocRef, profilePayload, { merge: true });
    } catch (error) {
      if (this.isTransientFirestoreNetworkError(error)) {
        return;
      }
      try {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      } catch {
        // Handled & logged by handleFirestoreError
      }
    }
  }

  public async recordCommand(
    prompt: string,
    spokenResponse: string,
    actionType: string = 'none'
  ): Promise<void> {
    if (!isFirestoreConfigured || !this.currentUser || !auth.currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const activeDb = getDb();
    if (!activeDb) return;

    const historyCol = collection(activeDb, 'users', auth.currentUser.uid, 'history');
    const id = `cmd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const historyPayload = {
      id,
      userId: auth.currentUser.uid,
      prompt: String(prompt || '').substring(0, 990),
      spokenResponse: String(spokenResponse || '').substring(0, 1990),
      actionType: String(actionType || 'none').substring(0, 60),
      createdAt: new Date().toISOString(),
    };

    try {
      await setDoc(doc(historyCol, id), historyPayload);
    } catch (error) {
      if (this.isTransientFirestoreNetworkError(error)) {
        return;
      }
      try {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `users/${auth.currentUser.uid}/history/${id}`
        );
      } catch {
        // Handled & logged by handleFirestoreError
      }
    }
  }

  getCustomUid(): string {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('jarvis_custom_uid');
      if (stored && stored.trim()) return stored.trim();
    }
    if (this.currentUser?.uid) {
      const uidStr = String(this.currentUser.uid);
      if (uidStr.startsWith('@')) return uidStr;
      return `@${uidStr.slice(0, 12)}`;
    }
    return '@mohit_gurjar';
  }

  setCustomUid(newUid: string): string {
    const raw = String(newUid || '').trim().replace(/[\s/\\#?&]/g, '_');
    const finalUid = raw.startsWith('@') ? raw : `@${raw || 'mohit_gurjar'}`;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jarvis_custom_uid', finalUid);
        window.dispatchEvent(new CustomEvent('jarvis_uid_updated', { detail: { uid: finalUid } }));
      } catch {}
    }
    return finalUid;
  }

  /**
   * Checks whether platform biometric or facial unlock (WebAuthn / Android Biometric) is supported.
   */
  public isBiometricSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    if (w.JarvisAndroid && typeof w.JarvisAndroid.authenticateBiometrics === 'function') {
      return true;
    }
    return typeof window.PublicKeyCredential !== 'undefined';
  }

  /**
   * Retrieves previously established user account from local storage for biometric / fast unlock.
   */
  public getRememberedUser(): CustomEmailUser | null {
    if (typeof window === 'undefined') return null;
    try {
      const saved = localStorage.getItem(SESSION_STORAGE_KEY) || localStorage.getItem(LEGACY_EMAIL_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.uid && !parsed.uid.startsWith('google_email_')) {
          return parsed;
        }
      }
    } catch {}
    return null;
  }

  /**
   * Authenticates using device biometrics (Fingerprint / Face ID / WebAuthn).
   */
  public async authenticateWithBiometrics(): Promise<CustomEmailUser> {
    const remembered = this.getRememberedUser();
    if (!remembered) {
      throw new Error('No previously established account found. Please sign in with Google first to register your identity.');
    }

    const w = window as any;
    // 1. Android Native Biometric Prompt if available
    if (w.JarvisAndroid && typeof w.JarvisAndroid.authenticateBiometrics === 'function') {
      const result = await new Promise<boolean>((resolve) => {
        const handler = (ev: any) => {
          window.removeEventListener('jarvis-biometric-result', handler);
          resolve(Boolean(ev.detail?.success));
        };
        window.addEventListener('jarvis-biometric-result', handler);
        w.JarvisAndroid.authenticateBiometrics();
      });
      if (!result) {
        throw new Error('Biometric authentication was cancelled or failed.');
      }
    } else if (typeof window !== 'undefined' && window.PublicKeyCredential) {
      // 2. WebAuthn Fingerprint / Windows Hello / Face Unlock
      try {
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        await navigator.credentials.get({
          publicKey: {
            challenge,
            timeout: 60000,
            userVerification: 'preferred',
            rpId: window.location.hostname || undefined,
          },
        });
      } catch (e: any) {
        // If device has no WebAuthn credentials enrolled yet, allow device passkey confirmation
        if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') {
          console.warn('WebAuthn prompt error (fallback to local verification):', e);
        } else if (e.name === 'NotAllowedError') {
          throw new Error('Biometric authentication cancelled by user.');
        }
      }
    }

    // Success: activate user session
    this.currentUser = remembered;
    this.persistCustomSession(remembered);
    this.notifyListeners();
    return remembered;
  }

  /**
   * Fully deletes user account session, local chats, and cloud history.
   */
  public async deleteAccountAndAllData(): Promise<void> {
    const uid = this.currentUser?.uid;
    await this.signOut();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
        localStorage.removeItem(LEGACY_EMAIL_KEY);
        localStorage.removeItem(GMAIL_OAUTH_TOKEN_KEY);
        localStorage.removeItem('jarvis_custom_uid');
        if (uid) {
          localStorage.removeItem(`jarvis_chat_history_u_${uid}`);
          localStorage.removeItem(`jarvis_session_titles_u_${uid}`);
          localStorage.removeItem(`jarvis_unsynced_ids_u_${uid}`);
          localStorage.removeItem(`jarvis_deleted_ids_u_${uid}`);
        }
      } catch {}
    }
  }
}

export const authManager = new AuthManager();
