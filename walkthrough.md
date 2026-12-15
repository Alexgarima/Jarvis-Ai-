# Security Summary

**Reviewed Files**: 42+ source, configuration, Android native, and backend files (`/` active workspace and `/jarvis_audit` comparison snapshot)
**Issues Resolved**: 14

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Dynamic Code Execution | `src/modules/ProductivityVaultManager.ts` | 312 | `calculateQuickMath` evaluated user-entered calculator strings with `new Function(...)` inside the main app context. | High | Fixed | Replaced `new Function(...)` with a pure recursive-descent arithmetic parser (`evaluateSafeArithmetic`) that only handles numbers, operators, and parentheses. |
| Dynamic Code Execution | `src/modules/DynamicFeatureManager.ts` & `server.ts` | 290, 7384 | The offline Smart Calculator widget template and generated TypeScript snippet used `Function(...)` on expressions. | Medium | Fixed | Replaced `Function(...)` in both the client template and server fallback template with a deterministic arithmetic parser. |
| Sandbox Policy Enforcement | `src/components/DynamicWidgetModal.tsx` & `server.ts` | 23, 7311 | Auto-coded sandbox widget HTML was injected without stripping external script/base/refresh tags or enforcing a strict Content Security Policy meta tag. | High | Fixed | Added `buildSandboxedWidgetHtml` on the client and `sanitizeWidgetHtmlServer` on the server to strip `<base>`, `<link>`, refresh/CSP metas, and external `<script src>`, and inject a `default-src 'none'` inline-only CSP. |
| Mobile OAuth Attempt Hijacking | `server.ts` | 1213, 1403 | `POST /api/auth/google/mobile-complete` accepted unauthenticated payloads for any `attemptId`, allowing an attacker who guessed an ID to overwrite pending sign-in tokens. | High | Fixed | Enforced strict `attemptId` format validation, generated a per-attempt server `completionSecret` verified with `crypto.timingSafeEqual`, required an active `'pending'` state within a 10-minute TTL, and verified the Firebase ID token when completing sign-in. |
| Cross-Origin Window Messaging | `server.ts` | 1365 | The mobile OAuth popup posted tokens to `window.opener` using a wildcard `'*'` target origin. | Medium | Fixed | Restricted `window.opener.postMessage` to `window.location.origin`. |
| OAuth Deep-Link Query Smuggling | `server.ts` | 1244 | `/api/auth/google/callback` forwarded the entire raw query string directly into the `jarvis://oauth2redirect` deep link. | Medium | Fixed | Rebuilt the query string through `URLSearchParams` using an explicit allowlist of OAuth parameters with length bounds. |
| Overly Permissive CORS | `server.ts` | 99 | The server responded with `Access-Control-Allow-Origin: *` across all API routes, including Firebase-authenticated chat sync and notification endpoints. | Medium | Fixed | Replaced the wildcard middleware with an explicit origin allowlist (`*.run.app`, `capacitor://localhost`, `localhost`/`127.0.0.1`, and `APP_URL`) with `Vary: Origin`, and removed inline wildcard headers on poll/OTP routes. |
| Missing Rate Limiting & Input Bounds | `server.ts` | 128, 4639 | `/api/jarvis/*` endpoints accepted unbounded prompt/history/image payloads with no per-IP throttling. | Medium | Fixed | Added a sliding-window rate limiter (`60` requests per minute per IP) on `/api/jarvis/*` and bounded prompt, username, history, and base64 image sizes. |
| Android ADB Backup Exposure | `android/app/src/main/AndroidManifest.xml` | 62 | `android:allowBackup="true"` permitted device backup extraction of WebView `localStorage` tokens, memories, and cached data. | High | Fixed | Set `android:allowBackup="false"` in the Android manifest. |
| Android OAuth WebView Restriction | `android/app/src/main/java/com/jarvis/assistant/MainActivity.java` | 971 | The native OAuth WebView did not explicitly disable local file/content URI access or reject non-HTTPS page loads. | Medium | Fixed | Disabled `setAllowFileAccess(false)` and `setAllowContentAccess(false)`, validated the initial OAuth URL uses `https://`, and blocked non-`https://` navigations outside whitelisted OAuth callbacks. |
| Cleartext HTTP Deep-Link URL | `android/app/src/main/java/com/jarvis/assistant/MainActivity.java` | 1396 | `openInstagramProfile` constructed an unencrypted `http://instagram.com/_u/...` URI without encoding the handle. | Low | Fixed | Switched to `https://www.instagram.com/_u/` with `Uri.encode(handle)`. |
| Stale Hardcoded Backend Origins | `src/utils/apiOrigin.ts`, `src/modules/PriceWatchManager.ts`, `android/.../JarvisNotificationListenerService.java` | — | Multiple client and Android modules pointed to an outdated Cloud Run preview hostname (`3dntmzqmjti5fhn3ufpmdb`) instead of the active environment. | Medium | Fixed | Centralized origin resolution in `src/utils/apiOrigin.ts` (same-origin relative `/api/*` for Web/Preview and active Cloud Run origin for native APK) without requiring extra build environment variables, and updated native sync endpoints. |
| Non-Atomic Disk Persistence & Memory/Timer Leaks | `server.ts`, `src/modules/SelfHealingManager.ts`, `JarvisAccessibilityService.java` | 1554, 5718 | Chat JSON writes truncated `.jarvis-chats-store.json` in place, outbound `fetch` calls and `Promise.race` timers had no abort/cleanup, TTS cache missed eviction on fallback, and Android accessibility traversal leaked `AccessibilityNodeInfo` nodes. | Medium | Fixed | Switched chat store persistence to temp-file write + atomic rename, added `AbortController` timeouts and `finally { clearTimeout(...) }` cleanups, enforced map/cache bounds, and recycled child `AccessibilityNodeInfo` instances. |
| Browser Price-Check Fallback & Popup Fallbacks | `src/modules/PriceWatchManager.ts`, `src/modules/DeviceControlManager.ts`, `src/modules/ActionExecutor.ts` | — | `PriceWatchManager` used an unreachable stale external host in browser mode, and fallback helpers called `window.open(...)`. | Low | Fixed | Routed browser checks to relative `/api/jarvis/web-search` and removed `window.open` calls per iframe runtime constraints. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `.env.example` | `GEMINI_API_KEY` is loaded only from server environment variables (`process.env`) and is never bundled into `dist/`. |
| Account Chat & Notification Isolation | `server.ts` | `/api/chats/sync`, `/api/chats/restore`, `/api/notifications/sync`, and `/api/notifications/active` require a verified RS256 Firebase ID token (`requireFirebaseAuth`) and partition records strictly by verified `uid`. |
| Firestore Rules | `firestore.rules` | Default-deny root rule, strict `request.auth.uid == userId` ownership checks, allowed-field whitelisting, and type/length bounds on user, history, and chat documents. |
| Sensitive Action Confirmations | `src/modules/AIManager.ts`, `src/modules/ActionExecutor.ts` | Calls, SMS, WhatsApp sends, and Instagram social actions keep explicit user confirmation guards before launching native intents. |
| Dependency Audit | `bun.lock`, `package.json` | Audited via `bun audit` (1 High and 1 Low transitive advisories in `@grpc/grpc-js@1.9.16` under `firebase@13.3.0`; requires upstream `firebase` upgrade and compatibility verification). |
| Native Background Notification Sync | `JarvisNotificationListenerService.java` | Needs Follow-Up: Native background worker posts to `/api/notifications/sync` without a Firebase Bearer header, so cloud push returns `401` while local bridge sync via `MainActivity` remains unaffected. |

---

## PoC Verification

### Unauthenticated OAuth Attempt Hijacking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Verification on Mobile OAuth Completion Endpoint |
| Impact | High |
| Affected File | `server.ts:1403` |
| Test Scenario | `POST /api/auth/google/mobile-complete` with an uninitiated or forged `{ "attemptId": "spoofed_attempt_999", "idToken": "forged", "accessToken": "forged" }` |

#### How It Was Fixed
The backend now validates the `attemptId` format, requires an active `'pending'` session created by `/api/auth/google/mobile-login`, verifies a per-attempt random `completionSecret` using constant-time comparison, and verifies the signed-in user's Firebase ID token before recording tokens.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged payload arrives at `app.post('/api/auth/google/mobile-complete')` (`server.ts:1403`) | Enters route handler |
| 2 | `isValidOAuthAttemptId` checks `/^[a-zA-Z0-9_-]{8,128}$/` (`server.ts:1213`) | Passes format check |
| 3 | Looks up `googleOAuthAttempts.get(cleanAttemptId)` and checks `existing.status === 'pending'` and TTL (`server.ts:1410`) | Spoofed/missing or mismatched `completionSecret` fails check (`server.ts:1414`) |
| 4 | Returns HTTP `403` `{ success: false, error: 'OAuth attempt is not active or has expired' }` | **Blocked** |

#### Conclusion
**Fix Verified** - Attackers can no longer pre-populate or overwrite mobile OAuth polling results without possession of both the server-issued `completionSecret` and a valid Firebase session token.

### Arithmetic Evaluator Code Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Dynamic Function Evaluation on User Input |
| Impact | High |
| Affected File | `src/modules/ProductivityVaultManager.ts:312` |
| Test Scenario | Expression string containing non-math tokens such as `"2 + (3 * 4) - window.alert(1)"` passed to `calculateQuickMath` |

#### How It Was Fixed
Removed `new Function(...)` execution entirely and replaced it with a deterministic recursive-descent parser (`evaluateSafeArithmetic`) that parses numeric literals, unary `+`/`-`, parentheses, and `+`, `-`, `*`, `/`, `%` operators without executing JavaScript.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Input enters `calculateQuickMath(expression)` in `src/modules/ProductivityVaultManager.ts` | Input received |
| 2 | Whitespace/symbol normalization and sanitization strip invalid characters, then `evaluateSafeArithmetic(sanitized)` tokenizes characters sequentially | No `eval` or `Function` constructor invoked |
| 3 | Unexpected characters or trailing tokens throw a syntax error caught cleanly and return `'Invalid expression'` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Arbitrary JavaScript can no longer execute through the quick-math evaluator regardless of expression syntax.

### Unauthenticated Account Chat Backup Access & Wildcard CORS
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Access Policy & Protected Account Endpoint Check |
| Impact | Medium |
| Affected File | `server.ts:99` & `server.ts:1564` |
| Test Scenario | `GET /api/chats/sync` sent with `Origin: https://evil.example` and no `Authorization: Bearer` header |

#### How It Was Fixed
CORS middleware now restricts `Access-Control-Allow-Origin` to explicit preview, local dev, and Capacitor origins with `Vary: Origin`, and `/api/chats/sync` enforces `requireFirebaseAuth` before reading `.jarvis-chats-store.json`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches CORS middleware at `server.ts:109` with `Origin: https://evil.example` | `isAllowedCorsOrigin` returns `false`; no `Access-Control-Allow-Origin` header is emitted |
| 2 | Request proceeds to `requireFirebaseAuth` (`server.ts:58`) | Missing `Bearer` token detected |
| 3 | Responds with HTTP `401` `{ error: 'Authentication required' }` | **Blocked** |

#### Conclusion
**Fix Verified** - Arbitrary third-party origins do not receive permissive CORS headers and unauthenticated callers cannot read or write user chat backups.
