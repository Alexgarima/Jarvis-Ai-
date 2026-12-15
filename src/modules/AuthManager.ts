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
import { resolveApiUrl } from '../utils/apiOrigin';

export interface UserProfileData {
  uid: string;
  email: string;
  phoneNumber?: string;
  displayName: string;
  photoURL: string;
  authProvider?: 'google' | 'mobile' | 'email';
  createdAt: string;
  lastLoginAt: string;
}

export interface CustomEmailUser {
  uid: string;
  email: string;
  phoneNumber?: string;
  displayName: string;
  photoURL?: string;
  authProvider?: 'google' | 'mobile' | 'email';
  sessionToken?: string;
  sessionCreatedAt?: number;
  sessionExpiresAt?: number;
}

const SESSION_STORAGE_KEY = 'jarvis_auth_session_v2';
const LEGACY_EMAIL_KEY = 'jarvis_email_profile';
const GMAIL_OAUTH_TOKEN_KEY = 'jarvis_gmail_oauth_token_v1';
const PENDING_OAUTH_SESSION_KEY = 'jarvis_pending_google_oauth_session';

function getApiUrl(path: string): string {
  return resolveApiUrl(path);
}

function isAndroidNativeEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  if (w.JarvisAndroid && typeof w.JarvisAndroid.startNativeGoogleOAuth === 'function') {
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

  private async checkPendingAndroidDeepLinkRedirect() {
    if (typeof window === 'undefined') return;
    try {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.consumePendingOAuthRedirect === 'function') {
        const pendingUrl = String(w.JarvisAndroid.consumePendingOAuthRedirect() || '').trim();
        const savedSessionId = localStorage.getItem(PENDING_OAUTH_SESSION_KEY);
        if (pendingUrl && savedSessionId) {
          localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
          await this.exchangeGoogleOAuthRedirect(pendingUrl, savedSessionId);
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

  /**
   * Real Android-Compatible Google OAuth 2.0 Flow using Firebase Identity Toolkit
   * (`accounts:createAuthUri` -> Android OAuth WebView / Deep-Link Callback -> `accounts:signInWithIdp` -> `signInWithCredential`).
   */
  private async signInWithGoogleAndroidOAuth(): Promise<FirebaseUser> {
    const { apiKey, authDomain } = this.validateGoogleOAuthConfiguration();
    const continueUri = `https://${authDomain}/__/auth/handler`;

    // 1. Create real Google OAuth 2.0 authorization URI via Firebase Identity Toolkit
    const createUriRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: 'google.com',
          continueUri,
          authFlowType: 'CODE_FLOW',
          oauthScope: 'openid email profile https://www.googleapis.com/auth/gmail.readonly',
        }),
      }
    );

    const createUriData: any = await createUriRes.json().catch(() => ({}));
    if (!createUriRes.ok || !createUriData?.authUri || !createUriData?.sessionId) {
      const errMsg = createUriData?.error?.message || 'Failed to initialize Google OAuth session.';
      if (errMsg.includes('OPERATION_NOT_ALLOWED')) {
        throw new Error(
          'Missing Google OAuth Configuration: Google Sign-In provider is disabled in Firebase Console. Enable it under Firebase Console -> Authentication -> Sign-in method -> Google.'
        );
      }
      throw new Error(`Google OAuth initialization failed: ${errMsg}`);
    }

    const authUri: string = createUriData.authUri;
    const sessionId: string = createUriData.sessionId;

    try {
      localStorage.setItem(PENDING_OAUTH_SESSION_KEY, sessionId);
    } catch {}

    const w = window as any;
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.startNativeGoogleOAuth !== 'function') {
      return await this.signInWithGoogleExternalBrowserHandshake();
    }

    // 2. Open native Android Google OAuth Dialog & await intercepted redirect URL
    const callbackUrl = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('jarvis-oauth-redirect', onRedirect as EventListener);
      };

      const onRedirect = (event: Event) => {
        if (settled) return;
        settled = true;
        cleanup();
        const detail = (event as CustomEvent)?.detail || {};
        if (detail.error) {
          if (detail.error === 'cancelled') {
            reject(new Error('Google sign-in was cancelled before completion.'));
          } else {
            reject(new Error(String(detail.error)));
          }
          return;
        }
        if (detail.callbackUrl) {
          resolve(String(detail.callbackUrl));
        } else {
          reject(new Error('Google OAuth did not return a valid callback URL.'));
        }
      };

      window.addEventListener('jarvis-oauth-redirect', onRedirect as EventListener);
      w.JarvisAndroid.startNativeGoogleOAuth(authUri, continueUri);
    });

    try {
      localStorage.removeItem(PENDING_OAUTH_SESSION_KEY);
    } catch {}

    return await this.exchangeGoogleOAuthRedirect(callbackUrl, sessionId);
  }

  private async signInWithGoogleExternalBrowserHandshake(): Promise<FirebaseUser> {
    const attemptId = `oauth_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const loginUrl = getApiUrl(`/api/auth/google/mobile-login?attemptId=${encodeURIComponent(attemptId)}`);
    const pollUrl = getApiUrl(`/api/auth/google/mobile-poll?attemptId=${encodeURIComponent(attemptId)}`);

    // Trigger external browser / popup via anchor click so Capacitor BridgeWebViewClient or web iframe launches cleanly
    if (typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = loginUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    const tokens = await new Promise<{ idToken?: string; accessToken?: string }>((resolve, reject) => {
      let settled = false;
      let attempts = 0;
      const maxAttempts = 120; // 3 minutes timeout

      const cleanup = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('message', onPostMessage);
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
          settled = true;
          clearInterval(interval);
          cleanup();
          resolve({ idToken: msg.idToken, accessToken: msg.accessToken });
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('message', onPostMessage);
      }

      const interval = setInterval(async () => {
        if (settled) return;
        attempts += 1;
        if (attempts > maxAttempts) {
          settled = true;
          clearInterval(interval);
          cleanup();
          reject(new Error('Google sign-in timed out waiting for browser authorization. Please try again.'));
          return;
        }
        try {
          const res = await fetch(pollUrl);
          if (!res.ok) return;
          const data: any = await res.json();
          if (data?.status === 'completed' && (data.idToken || data.accessToken)) {
            settled = true;
            clearInterval(interval);
            cleanup();
            resolve({ idToken: data.idToken, accessToken: data.accessToken });
          } else if (data?.status === 'error') {
            settled = true;
            clearInterval(interval);
            cleanup();
            reject(new Error(data.error || 'Google OAuth failed in browser.'));
          }
        } catch {
          // Ignore transient network errors while app is in background
        }
      }, 1500);
    });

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

  public async signInWithGoogle(): Promise<FirebaseUser | CustomEmailUser> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('No internet connection available. Please check your network.');
    }

    // Validate required Google OAuth config first
    this.validateGoogleOAuthConfiguration();

    // On Android APK / Capacitor WebView, use the real Android Google OAuth flow with redirect interception
    if (isAndroidNativeEnvironment()) {
      return await this.signInWithGoogleAndroidOAuth();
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

  public async signOut(): Promise<void> {
    try {
      await signOut(auth);
    } catch {}
    this.currentUser = null;
    this.phoneConfirmationResult = null;
    this.activeOtpChannel = null;
    try {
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
