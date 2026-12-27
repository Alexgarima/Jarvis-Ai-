// Shared API origin resolver for browser/PWA and native Capacitor Android builds.

const DEFAULT_REMOTE_API_ORIGIN =
  'https://ais-pre-cvqodqapa7dn2jdepckq5c-177179059689.asia-southeast1.run.app';

const DEFAULT_ORIGIN_BLOCK_COOLDOWN_MS = 900_000;
const remoteOriginBlockedUntilMap = new Map<string, number>();

function normalizeOriginKey(originOrUrl?: string): string {
  const raw = String(originOrUrl || '').trim();
  if (!raw) return getRemoteApiOrigin().toLowerCase();
  try {
    if (/^https?:\/\//i.test(raw)) {
      return new URL(raw).origin.toLowerCase();
    }
  } catch {}
  return raw.replace(/\/+$/, '').toLowerCase();
}

export function markRemoteOriginBlocked(
  originOrUrl?: string,
  cooldownMs: number = DEFAULT_ORIGIN_BLOCK_COOLDOWN_MS
): void {
  const key = normalizeOriginKey(originOrUrl);
  if (!key || key.startsWith('/')) return;
  const duration = Math.max(5_000, Number(cooldownMs || DEFAULT_ORIGIN_BLOCK_COOLDOWN_MS));
  remoteOriginBlockedUntilMap.set(key, Date.now() + duration);
}

export function isRemoteOriginBlocked(originOrUrl?: string): boolean {
  const key = normalizeOriginKey(originOrUrl);
  if (!key || key.startsWith('/')) return false;
  const until = remoteOriginBlockedUntilMap.get(key) || 0;
  if (until <= Date.now()) {
    if (until > 0) remoteOriginBlockedUntilMap.delete(key);
    return false;
  }
  return true;
}

export function clearRemoteOriginBlocked(originOrUrl?: string): void {
  if (!originOrUrl) {
    remoteOriginBlockedUntilMap.clear();
    return;
  }
  remoteOriginBlockedUntilMap.delete(normalizeOriginKey(originOrUrl));
}

export function shouldSkipBlockedRemoteOrigin(): boolean {
  return isNativeWebViewContext() && isRemoteOriginBlocked(getRemoteApiOrigin());
}

export function getDefaultRemoteApiOrigin(): string {
  return DEFAULT_REMOTE_API_ORIGIN;
}

export function getRemoteApiOrigin(): string {
  if (typeof window !== 'undefined') {
    const winOverride = String((window as any).__JARVIS_API_ORIGIN__ || '').trim().replace(/\/+$/, '');
    if (winOverride && /^https?:\/\//i.test(winOverride)) {
      return winOverride;
    }
    try {
      const storedOverride = String(window.localStorage?.getItem('jarvis_api_origin') || '').trim().replace(/\/+$/, '');
      if (storedOverride && /^https?:\/\//i.test(storedOverride)) {
        return storedOverride;
      }
    } catch {}
  }
  try {
    const envOrigin = String((import.meta as any)?.env?.VITE_API_ORIGIN || '').trim().replace(/\/+$/, '');
    if (envOrigin && /^https?:\/\//i.test(envOrigin) && !envOrigin.includes('YOUR_')) {
      return envOrigin;
    }
  } catch {}
  return DEFAULT_REMOTE_API_ORIGIN;
}

export function getSavedCustomApiOrigin(): string {
  return getRemoteApiOrigin();
}

export function hasCustomApiOriginOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const storedOverride = String(window.localStorage?.getItem('jarvis_api_origin') || '').trim();
    return Boolean(storedOverride && /^https?:\/\//i.test(storedOverride));
  } catch {
    return false;
  }
}

export function syncRemoteOriginToNative(originOverride?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const origin = originOverride
      ? String(originOverride).trim().replace(/\/+$/, '')
      : getRemoteApiOrigin();
    if (!origin || !/^https?:\/\//i.test(origin)) return;
    const bridge = (window as any).JarvisAndroid;
    if (bridge && typeof bridge.setLiveApiOrigin === 'function') {
      bridge.setLiveApiOrigin(origin);
    }
  } catch {}
}

export function setCustomApiOrigin(origin: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    clearRemoteOriginBlocked();
    const clean = String(origin || '').trim().replace(/\/+$/, '');
    if (clean && /^https?:\/\//i.test(clean)) {
      window.localStorage.setItem('jarvis_api_origin', clean);
      syncRemoteOriginToNative(clean);
    } else {
      window.localStorage.removeItem('jarvis_api_origin');
      syncRemoteOriginToNative(DEFAULT_REMOTE_API_ORIGIN);
    }
  } catch {}
}

export function isNativeWebViewContext(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  return (
    proto === 'capacitor:' ||
    proto === 'file:' ||
    Boolean((window as any).JarvisAndroid) ||
    (host === 'localhost' && !window.location.port)
  );
}

export function resolveApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol;
    const host = window.location.hostname;
    if (proto === 'capacitor:' || proto === 'file:' || (host === 'localhost' && !window.location.port)) {
      return `${getRemoteApiOrigin()}${cleanPath}`;
    }
  }
  return cleanPath;
}

export function getApiEndpointCandidates(path: string): string[] {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const remote = `${getRemoteApiOrigin()}${cleanPath}`;
  if (isNativeWebViewContext()) {
    return [remote];
  }
  return [cleanPath, remote];
}

export function isAuthGateUrlOrBody(urlOrLocation?: string, bodySnippet?: string): boolean {
  const combined = `${String(urlOrLocation || '')}\n${String(bodySnippet || '').slice(0, 1500)}`;
  return /__cookie_check|accounts\.google|_aistudio-iframe|aistudio\.google|servicelogin/i.test(combined);
}

export function isRelativeEndpointAuthoritativeResponse(
  url: string,
  status: number,
  contentType: string,
  redirectedToAuth: boolean
): boolean {
  if (!url.startsWith('/') || redirectedToAuth) return false;
  if (status === 404) return false;
  const ct = String(contentType || '').toLowerCase();
  return ct.includes('application/json') || ct.includes('text/event-stream') || status >= 500 || status === 429;
}

export type ClientApiErrorType =
  | 'offline'
  | 'auth'
  | 'quota'
  | 'timeout'
  | 'server'
  | 'not_found'
  | 'bad_request'
  | 'unknown';

export interface ClassifiedClientApiError {
  type: ClientApiErrorType;
  status: number;
  code: string;
  message: string;
  userMessageHi: string;
  retryable: boolean;
}

export function classifyApiFailure(input: {
  status?: number;
  errorType?: string;
  code?: string;
  message?: string;
  redirectedToAuth?: boolean;
  cleartextBlocked?: boolean;
  isTimeout?: boolean;
  isOffline?: boolean;
  nonJsonResponse?: boolean;
}): ClassifiedClientApiError {
  const status = Number(input.status || 0);
  const rawType = String(input.errorType || '').toLowerCase();
  const msg = String(input.message || '').trim();
  const lower = msg.toLowerCase();

  if (input.isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return {
      type: 'offline',
      status: 0,
      code: 'NETWORK_OFFLINE',
      message: msg || 'Device is offline',
      userMessageHi:
        'Internet connection band hai. Network ON karke Retry par tap karein.',
      retryable: false,
    };
  }

  if (
    rawType === 'quota' ||
    status === 429 ||
    /429|quota|rate.?limit|resource_exhausted|too many requests/i.test(lower)
  ) {
    const isBillingExhausted =
      input.code === 'AI_BILLING_QUOTA_EXCEEDED' ||
      /insufficient_quota|no credits remaining|exceeded your current quota|billing/i.test(lower);
    return {
      type: 'quota',
      status: status || 429,
      code: isBillingExhausted
        ? 'AI_BILLING_QUOTA_EXCEEDED'
        : input.code || 'AI_QUOTA_EXCEEDED',
      message: msg || 'AI rate limit or quota exceeded',
      userMessageHi: isBillingExhausted
        ? 'Gemini API ki quota limit poori ho gayi hai. Settings > Secrets mein valid API key check karein.'
        : 'AI service ki abhi ki rate limit ya quota poori ho gayi hai. Thodi der baad dubara try karein.',
      retryable: false,
    };
  }

  if (
    rawType === 'auth' ||
    status === 401 ||
    status === 403 ||
    input.redirectedToAuth ||
    input.code === 'AI_KEY_NOT_CONFIGURED' ||
    /unauthorized|forbidden|api.?key|not configured|auth gate|__cookie_check|_aistudio-iframe|servicelogin/i.test(lower)
  ) {
    const isMissingKey =
      input.code === 'AI_KEY_NOT_CONFIGURED' || /not configured|api.?key/i.test(lower);
    return {
      type: 'auth',
      status: status || 403,
      code: input.code || 'AI_AUTH_ERROR',
      message: msg || 'Authentication or API configuration failed',
      userMessageHi: isMissingKey
        ? 'AI Server par Gemini API key (GEMINI_API_KEY) configured nahi hai, isliye online AI jawab abhi uplabdh nahi hai.'
        : 'AI Studio ki default URL (ais-pre...) browser auth-gate ke peeche locked hai (HTTP 302), isliye APK direct connect nahi kar pa rahi. Online AI aur original JARVIS voice ke liye public Cloud Run / Render / Cloudflare Tunnel HTTPS URL daalein.',
      retryable: false,
    };
  }

  if (status === 404 || (input.nonJsonResponse && status >= 200 && status < 500)) {
    return {
      type: 'not_found',
      status: status || 404,
      code: input.code || 'REMOTE_ENDPOINT_NOT_FOUND',
      message: msg || 'Remote AI endpoint returned 404 / non-JSON',
      userMessageHi:
        'Remote AI Backend URL abhi active/published nahi hai (HTTP 404). AI Studio mein Shared App publish karein ya Settings → Connected Apps mein apna live HTTPS Server URL daalein.',
      retryable: false,
    };
  }

  if (
    rawType === 'timeout' ||
    input.isTimeout ||
    status === 504 ||
    status === 408 ||
    /timeout|timed?\s*out/i.test(lower)
  ) {
    return {
      type: 'timeout',
      status: status || 504,
      code: input.code || 'AI_TIMEOUT',
      message: msg || 'AI Server response timed out',
      userMessageHi:
        'AI Server se jawab aane mein zyada time lag gaya (Timeout). Internet check karke dubara try karein.',
      retryable: true,
    };
  }

  if (rawType === 'bad_request' || status === 400) {
    return {
      type: 'bad_request',
      status: 400,
      code: input.code || 'AI_BAD_REQUEST',
      message: msg || 'Bad request',
      userMessageHi: 'Request format sahi nahi tha. Kripya dubara try karein.',
      retryable: false,
    };
  }

  if (rawType === 'server' || status >= 500) {
    return {
      type: 'server',
      status: status || 503,
      code: input.code || 'AI_SERVER_UNAVAILABLE',
      message: msg || `AI Server error (HTTP ${status || 503})`,
      userMessageHi:
        msg && !/^HTTP\s+\d+$/i.test(msg)
          ? msg
          : 'AI Server abhi temporarily unavailable hai (5xx). Thodi der mein dubara try karein.',
      retryable: true,
    };
  }

  if (input.cleartextBlocked || /cleartext/i.test(lower)) {
    return {
      type: 'auth',
      status: 0,
      code: 'CLEARTEXT_HTTP_BLOCKED',
      message: msg || 'Cleartext HTTP blocked by Android network security',
      userMessageHi:
        'Android security ke kaaran HTTP URL blocked hai. Kripya HTTPS Backend URL (Cloud Run / Shared App / Tunnel) use karein.',
      retryable: false,
    };
  }

  return {
    type: 'unknown',
    status,
    code: input.code || 'SERVER_UNREACHABLE',
    message: msg || 'Server unreachable',
    userMessageHi:
      'AI server se connection nahi ban paaya. Internet connection ya Settings → Connected Apps mein Server URL verify karke Retry karein.',
    retryable: true,
  };
}

export interface NativeHttpBridgeResponse {
  handled: boolean;
  ok: boolean;
  status: number;
  contentType: string;
  location: string;
  redirectedToAuth: boolean;
  cleartextBlocked: boolean;
  isTimeout: boolean;
  body: string;
  error?: string;
}

export async function nativeHttpRequestViaBridge(
  url: string,
  options?: {
    method?: 'GET' | 'POST';
    body?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    authHeader?: string;
  }
): Promise<NativeHttpBridgeResponse> {
  const unavailable: NativeHttpBridgeResponse = {
    handled: false,
    ok: false,
    status: 0,
    contentType: '',
    location: '',
    redirectedToAuth: false,
    cleartextBlocked: false,
    isTimeout: false,
    body: '',
  };
  if (typeof window === 'undefined') return unavailable;
  const bridge = (window as any).JarvisAndroid;
  if (!bridge || typeof bridge.nativeHttpRequestAsync !== 'function') {
    return unavailable;
  }
  if (!/^https?:\/\//i.test(url)) {
    return unavailable;
  }
  if (options?.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const reqId = `nat_http_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const timeoutMs = Math.max(2500, Math.min(120000, Number(options?.timeoutMs || 15000)));

  return new Promise<NativeHttpBridgeResponse>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      window.removeEventListener('jarvis-native-http-result', onResult);
      options?.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const onResult = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d || d.requestId !== reqId) return;
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        handled: true,
        ok: Boolean(d.ok),
        status: Number(d.status || 0),
        contentType: String(d.contentType || ''),
        location: String(d.location || ''),
        redirectedToAuth: Boolean(d.redirectedToAuth),
        cleartextBlocked: Boolean(d.cleartextBlocked),
        isTimeout: Boolean(d.isTimeout),
        body: String(d.body || ''),
        error: d.error ? String(d.error) : undefined,
      });
    };

    window.addEventListener('jarvis-native-http-result', onResult);
    options?.signal?.addEventListener('abort', onAbort, { once: true });

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        handled: true,
        ok: false,
        status: 504,
        contentType: '',
        location: '',
        redirectedToAuth: false,
        cleartextBlocked: false,
        isTimeout: true,
        body: '',
        error: 'Native HTTP timeout',
      });
    }, timeoutMs + 1000);

    try {
      const authHeader = String(options?.authHeader || '').trim();
      const started = Boolean(
        authHeader && typeof bridge.nativeHttpRequestWithAuthAsync === 'function'
          ? bridge.nativeHttpRequestWithAuthAsync(
              reqId,
              url,
              options?.method || 'GET',
              options?.body || '',
              timeoutMs,
              authHeader
            )
          : bridge.nativeHttpRequestAsync(
              reqId,
              url,
              options?.method || 'GET',
              options?.body || '',
              timeoutMs
            )
      );
      if (!started) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(unavailable);
      }
    } catch {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(unavailable);
    }
  });
}

export function shouldRetryTransientFailure(classified: ClassifiedClientApiError): boolean {
  return classified.retryable;
}

export interface ServerHealthProbeResult {
  ok: boolean;
  url: string;
  status: number;
  notFoundOrAuthBlocked: boolean;
  aiConfigured?: boolean;
  errorType?: ClientApiErrorType;
  reason: string;
}

export async function probeServerHealth(
  originOverride?: string,
  timeoutMs: number = 6500
): Promise<ServerHealthProbeResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      url: originOverride || getRemoteApiOrigin(),
      status: 0,
      notFoundOrAuthBlocked: false,
      errorType: 'offline',
      reason: 'Device abhi offline hai. Internet ON karke server check karein.',
    };
  }

  const effectiveTimeoutMs = Math.max(1500, Math.min(15000, Number(timeoutMs || 6500)));
  const cleanOverride = String(originOverride || '').trim().replace(/\/+$/, '');
  const urls = cleanOverride
    ? [`${cleanOverride}/api/health`]
    : getApiEndpointCandidates('/api/health');

  let lastStatus = 0;
  let lastUrl = urls[0] || '/api/health';
  let sawNotFoundOrAuth = false;
  let lastErrorType: ClientApiErrorType = 'unknown';

  for (const url of urls) {
    lastUrl = url;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      lastStatus = res.status;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      let redirectedToAuth = Boolean(res.redirected && isAuthGateUrlOrBody(res.url || ''));
      if (res.ok && ct.includes('application/json') && !redirectedToAuth) {
        const json = await res.json().catch(() => null);
        if (json && json.ok) {
          clearRemoteOriginBlocked(url);
          const aiConfigured = json.aiConfigured !== false;
          return {
            ok: true,
            url,
            status: res.status,
            notFoundOrAuthBlocked: false,
            aiConfigured,
            reason: aiConfigured
              ? 'JARVIS AI Backend online aur connected hai.'
              : 'Backend reachable hai, lekin server par GEMINI_API_KEY configured nahi hai.',
          };
        }
      }
      if (!redirectedToAuth && ct.includes('text/html')) {
        const htmlSnippet = await res.text().catch(() => '');
        if (isAuthGateUrlOrBody(res.url || '', htmlSnippet)) {
          redirectedToAuth = true;
        }
      }
      if (res.status === 404 || res.status === 401 || res.status === 403 || redirectedToAuth || !ct.includes('application/json')) {
        sawNotFoundOrAuth = true;
        lastErrorType = res.status === 401 || res.status === 403 || redirectedToAuth ? 'auth' : 'not_found';
      } else if (res.status === 429) {
        lastErrorType = 'quota';
      } else if (res.status >= 500) {
        lastErrorType = 'server';
      }
    } catch (err: any) {
      lastErrorType = err?.name === 'AbortError' ? 'timeout' : 'unknown';
      if (err?.name !== 'AbortError' && /^https?:\/\//i.test(url)) {
        const nativeRes = await nativeHttpRequestViaBridge(url, {
          method: 'GET',
          timeoutMs: effectiveTimeoutMs,
        }).catch(() => null);
        if (nativeRes?.handled) {
          lastStatus = nativeRes.status;
          const nativeCt = nativeRes.contentType.toLowerCase();
          if (nativeRes.ok && nativeCt.includes('application/json') && !nativeRes.redirectedToAuth) {
            try {
              const json = JSON.parse(nativeRes.body || 'null');
              if (json && json.ok) {
                clearRemoteOriginBlocked(url);
                const aiConfigured = json.aiConfigured !== false;
                return {
                  ok: true,
                  url,
                  status: nativeRes.status,
                  notFoundOrAuthBlocked: false,
                  aiConfigured,
                  reason: aiConfigured
                    ? 'JARVIS AI Backend online aur connected hai.'
                    : 'Backend reachable hai, lekin server par GEMINI_API_KEY configured nahi hai.',
                };
              }
            } catch {}
          }
          const nativeAuthGate =
            nativeRes.redirectedToAuth ||
            isAuthGateUrlOrBody(nativeRes.location || '', nativeRes.body || '');
          if (nativeAuthGate || nativeRes.status === 401 || nativeRes.status === 403 || nativeRes.cleartextBlocked) {
            sawNotFoundOrAuth = true;
            lastErrorType = 'auth';
          } else if (nativeRes.status === 404 || (!nativeRes.ok && nativeRes.status >= 300 && nativeRes.status < 500)) {
            sawNotFoundOrAuth = true;
            lastErrorType = 'not_found';
          } else if (nativeRes.status === 429) {
            lastErrorType = 'quota';
          } else if (nativeRes.status >= 500 && !nativeRes.isTimeout) {
            lastErrorType = 'server';
          } else if (nativeRes.isTimeout) {
            lastErrorType = 'timeout';
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (sawNotFoundOrAuth && /^https?:\/\//i.test(lastUrl)) {
    markRemoteOriginBlocked(lastUrl);
  }

  return {
    ok: false,
    url: lastUrl,
    status: lastStatus,
    notFoundOrAuthBlocked: sawNotFoundOrAuth,
    errorType: lastErrorType,
    reason:
      lastErrorType === 'auth'
        ? `Remote server URL (${lastUrl.replace(/\/api\/health$/, '')}) AI Studio Auth Gate / Security ke peeche locked hai (HTTP ${lastStatus || 302}). AI Studio preview URL APK ke liye blocked rehti hai — public Cloud Run / Render / Tunnel HTTPS URL use karein.`
        : sawNotFoundOrAuth
        ? `Remote server URL (${lastUrl.replace(/\/api\/health$/, '')}) abhi active/published nahi hai (HTTP ${lastStatus || 404}). AI Studio mein App Share/Deploy karein ya Settings → Connected Apps mein apna live Server URL save karein.`
        : lastErrorType === 'timeout'
        ? 'AI server health check timed out. Network slow ya server wake ho raha hai.'
        : 'AI server tak network connection nahi ban paaya.',
  };
}
