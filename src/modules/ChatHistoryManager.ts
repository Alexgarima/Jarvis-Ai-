import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ChatMessage } from '../types/jarvis';
import { aiManager } from './AIManager';
import { auth, getDb, isFirestoreConfigured } from '../firebase';
import { authManager } from './AuthManager';
import { handleFirestoreError, OperationType } from '../firebaseErrors';
import { resolveApiUrl } from '../utils/apiOrigin';

const LEGACY_STORAGE_KEY = 'jarvis_chat_history_v1';
const LEGACY_TITLES_KEY = 'jarvis_session_titles_v1';

export interface ChatSessionSummary {
  sessionId: string;
  title: string;
  initialCommand: string;
  preview: string;
  isAiSummarized: boolean;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface CloudSyncStatus {
  configured: boolean;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  unsyncedCount: number;
  error: string | null;
}

class ChatHistoryManager {
  private activeUserId: string | null = null;
  private messages: ChatMessage[] = [];
  private sessionTitles: Record<string, string> = {};
  private unsyncedMessageIds: Set<string> = new Set();
  private pendingDeletedMessageIds: Set<string> = new Set();
  private pendingTitleFetches: Set<string> = new Set();
  private currentSessionId: string;
  private isSyncing: boolean = false;
  private lastSyncedAt: number | null = null;
  private lastSyncError: string | null = null;
  private cloudSyncCooldownUntilMs: number = 0;
  private listeners: ((messages: ChatMessage[], currentSessionId: string) => void)[] = [];

  constructor() {
    this.currentSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const initialUser = authManager.getUser();
    this.activeUserId = initialUser?.uid ? String(initialUser.uid) : null;
    this.loadFromStorageForCurrentUser();

    // Subscribe to AuthManager to strictly scope chats per account ID and trigger cloud restore on login
    authManager.subscribe((user) => {
      const nextUid = user?.uid ? String(user.uid) : null;
      if (nextUid !== this.activeUserId) {
        this.activeUserId = nextUid;
        this.loadFromStorageForCurrentUser();
        this.currentSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        this.notify();
        if (nextUid) {
          this.syncWithCloud().catch(() => {});
        }
      } else if (nextUid) {
        this.syncWithCloud().catch(() => {});
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (this.activeUserId) {
          this.syncWithCloud().catch(() => {});
        }
      });
    }

    if (this.activeUserId) {
      setTimeout(() => {
        this.syncWithCloud().catch(() => {});
      }, 300);
    }
  }

  /**
   * Safe helper: only select a session if currently in an invalid session with no ID.
   * Does NOT overwrite fresh sessions created on app launch.
   */
  private ensureActiveSessionSelected() {
    if (!this.currentSessionId) {
      this.currentSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }
  }

  private getStorageKey(uid: string | null): string {
    return uid ? `jarvis_chat_history_u_${uid}` : 'jarvis_chat_history_guest';
  }

  private getTitlesKey(uid: string | null): string {
    return uid ? `jarvis_session_titles_u_${uid}` : 'jarvis_session_titles_guest';
  }

  private getUnsyncedKey(uid: string | null): string {
    return uid ? `jarvis_unsynced_ids_u_${uid}` : 'jarvis_unsynced_ids_guest';
  }

  private getDeletedQueueKey(uid: string | null): string {
    return uid ? `jarvis_deleted_ids_u_${uid}` : 'jarvis_deleted_ids_guest';
  }

  private isSystemPlaceholder(msg: ChatMessage): boolean {
    if (!msg) return true;
    if (typeof msg.id === 'string' && msg.id.startsWith('welcome-')) return true;
    if (
      msg.displayText === 'Session memory cleared. Systems calibrated for new commands.' ||
      msg.text === 'New session initialized. Standing by for instructions.'
    ) {
      return true;
    }
    return false;
  }

  private sanitizeFirestoreDocId(rawId: any, fallbackPrefix: string = 'msg'): string {
    const cleaned = String(rawId || '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 120);
    return cleaned || `${fallbackPrefix}-${Date.now()}`;
  }

  private normalizeMessage(m: any, idx: number): ChatMessage {
    return {
      ...m,
      id:
        typeof m.id === 'string' && m.id && /^[a-zA-Z0-9_-]+$/.test(m.id)
          ? m.id.slice(0, 120)
          : `msg-restored-${idx}-${Date.now()}`,
      sender: m.sender === 'user' ? 'user' : 'jarvis',
      text: String(m.text ?? m.displayText ?? ''),
      displayText:
        typeof m.displayText === 'string' ? m.displayText : String(m.text ?? ''),
      sessionId:
        typeof m.sessionId === 'string' && m.sessionId
          ? m.sessionId.slice(0, 120)
          : 'session-archive',
      timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
    };
  }

  private loadFromStorageForCurrentUser() {
    if (typeof window === 'undefined') return;
    const uid = this.activeUserId;

    // If user is not authenticated, do not expose any account's chats
    if (!uid) {
      this.messages = [];
      this.sessionTitles = {};
      this.unsyncedMessageIds.clear();
      this.pendingDeletedMessageIds.clear();
      return;
    }

    const storageKey = this.getStorageKey(uid);
    const titlesKey = this.getTitlesKey(uid);
    const unsyncedKey = this.getUnsyncedKey(uid);
    const deletedKey = this.getDeletedQueueKey(uid);

    // One-time migration of legacy un-scoped local chats to the first authenticated user
    try {
      const existingUserRaw = localStorage.getItem(storageKey);
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!existingUserRaw && legacyRaw) {
        localStorage.setItem(storageKey, legacyRaw);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        const legacyTitles = localStorage.getItem(LEGACY_TITLES_KEY);
        if (legacyTitles) {
          localStorage.setItem(titlesKey, legacyTitles);
          localStorage.removeItem(LEGACY_TITLES_KEY);
        }
      }
    } catch {}

    try {
      const rawTitles = localStorage.getItem(titlesKey);
      if (rawTitles) {
        const parsedTitles = JSON.parse(rawTitles);
        if (parsedTitles && typeof parsedTitles === 'object') {
          const cleanTitles: Record<string, string> = {};
          Object.keys(parsedTitles).forEach((k) => {
            if (typeof parsedTitles[k] === 'string' && parsedTitles[k].trim()) {
              cleanTitles[k] = parsedTitles[k].trim();
            }
          });
          this.sessionTitles = cleanTitles;
        } else {
          this.sessionTitles = {};
        }
      } else {
        this.sessionTitles = {};
      }
    } catch {
      this.sessionTitles = {};
    }

    try {
      const rawUnsynced = localStorage.getItem(unsyncedKey);
      if (rawUnsynced) {
        const parsedIds = JSON.parse(rawUnsynced);
        this.unsyncedMessageIds = new Set(
          Array.isArray(parsedIds) ? parsedIds.filter((x) => typeof x === 'string') : []
        );
      } else {
        this.unsyncedMessageIds = new Set();
      }
    } catch {
      this.unsyncedMessageIds = new Set();
    }

    try {
      const rawDeleted = localStorage.getItem(deletedKey);
      if (rawDeleted) {
        const parsedDel = JSON.parse(rawDeleted);
        this.pendingDeletedMessageIds = new Set(
          Array.isArray(parsedDel) ? parsedDel.filter((x) => typeof x === 'string') : []
        );
      } else {
        this.pendingDeletedMessageIds = new Set();
      }
    } catch {
      this.pendingDeletedMessageIds = new Set();
    }

    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.messages = parsed
            .filter((m) => m && typeof m === 'object' && !this.isSystemPlaceholder(m))
            .map((m, idx) => this.normalizeMessage(m, idx))
            .filter((m) => !this.pendingDeletedMessageIds.has(m.id))
            .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        } else {
          this.messages = [];
        }
      } else {
        this.messages = [];
      }
    } catch {
      this.messages = [];
    }
  }

  private saveTitlesToStorage() {
    if (typeof window === 'undefined' || !this.activeUserId) return;
    try {
      localStorage.setItem(
        this.getTitlesKey(this.activeUserId),
        JSON.stringify(this.sessionTitles)
      );
    } catch {}
  }

  private saveSyncQueuesToStorage() {
    if (typeof window === 'undefined' || !this.activeUserId) return;
    try {
      localStorage.setItem(
        this.getUnsyncedKey(this.activeUserId),
        JSON.stringify(Array.from(this.unsyncedMessageIds))
      );
      localStorage.setItem(
        this.getDeletedQueueKey(this.activeUserId),
        JSON.stringify(Array.from(this.pendingDeletedMessageIds))
      );
    } catch {}
  }

  private saveToStorage() {
    this.notify();
    if (typeof window === 'undefined' || !this.activeUserId) return;
    const storageKey = this.getStorageKey(this.activeUserId);
    const bounded = (this.messages.length > 200 ? this.messages.slice(-200) : this.messages).map(
      (m, idx, arr) =>
        m.imageUrl && idx < arr.length - 4 ? { ...m, imageUrl: undefined } : m
    );
    try {
      localStorage.setItem(storageKey, JSON.stringify(bounded));
    } catch {
      try {
        const lightweight = bounded.slice(-50).map((m, idx, arr) =>
          m.imageUrl && idx < arr.length - 2 ? { ...m, imageUrl: undefined } : m
        );
        localStorage.setItem(storageKey, JSON.stringify(lightweight));
      } catch {}
    }
  }

  private notify() {
    const copy = [...this.messages];
    const sid = this.currentSessionId;
    this.listeners.forEach((cb) => cb(copy, sid));
  }

  public getCloudSyncStatus(): CloudSyncStatus {
    return {
      configured: isFirestoreConfigured,
      isSyncing: this.isSyncing,
      lastSyncedAt: this.lastSyncedAt,
      unsyncedCount: this.unsyncedMessageIds.size + this.pendingDeletedMessageIds.size,
      error: this.lastSyncError,
    };
  }

  private serializeMessageForFirestore(msg: ChatMessage, uid: string): Record<string, any> {
    const safeId = this.sanitizeFirestoreDocId(msg.id, 'msg');
    const sid = String(msg.sessionId || 'session-archive').slice(0, 128);
    const title = this.sessionTitles[sid]
      ? String(this.sessionTitles[sid]).slice(0, 256)
      : '';
    const payload: Record<string, any> = {
      id: safeId,
      userId: String(uid).slice(0, 128),
      sessionId: sid,
      sender: msg.sender === 'user' ? 'user' : 'jarvis',
      text: String(msg.text ?? msg.displayText ?? '').slice(0, 9900),
      displayText: String(msg.displayText ?? msg.text ?? '').slice(0, 9900),
      timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
    };
    if (title) {
      payload.sessionTitle = title;
    }
    if (msg.status) {
      payload.status = String(msg.status).slice(0, 32);
    }
    if (msg.structuredAction) {
      try {
        const serializedAction = JSON.stringify(msg.structuredAction);
        if (serializedAction.length <= 9900) {
          payload.structuredActionJson = serializedAction;
        }
      } catch {}
    }
    const links = msg.sourceLinks || msg.structuredAction?.sourceLinks;
    if (links && Array.isArray(links) && links.length > 0) {
      try {
        const serializedLinks = JSON.stringify(links);
        if (serializedLinks.length <= 9900) {
          payload.sourceLinksJson = serializedLinks;
        }
      } catch {}
    }
    return payload;
  }

  private deserializeFirestoreMessage(data: Record<string, any>): ChatMessage | null {
    if (!data || typeof data.id !== 'string') return null;
    let structuredAction: any = undefined;
    if (typeof data.structuredActionJson === 'string' && data.structuredActionJson) {
      try {
        structuredAction = JSON.parse(data.structuredActionJson);
      } catch {}
    }
    let sourceLinks: any = undefined;
    if (typeof data.sourceLinksJson === 'string' && data.sourceLinksJson) {
      try {
        sourceLinks = JSON.parse(data.sourceLinksJson);
      } catch {}
    }
    const sid =
      typeof data.sessionId === 'string' && data.sessionId
        ? data.sessionId
        : 'session-archive';
    if (
      typeof data.sessionTitle === 'string' &&
      data.sessionTitle.trim() &&
      !this.sessionTitles[sid]
    ) {
      this.sessionTitles[sid] = data.sessionTitle.trim();
    }

    return {
      id: data.id,
      sessionId: sid,
      sender: data.sender === 'user' ? 'user' : 'jarvis',
      text: String(data.text ?? data.displayText ?? ''),
      displayText: String(data.displayText ?? data.text ?? ''),
      timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
      status: data.status as any,
      structuredAction,
      sourceLinks,
    };
  }

  private async pushSingleMessageToCloud(msg: ChatMessage): Promise<void> {
    const uid = this.activeUserId;
    if (!uid) return;
    this.unsyncedMessageIds.add(msg.id);
    this.saveSyncQueuesToStorage();

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.notify();
      return;
    }

    let syncedAny = false;
    const safeId = this.sanitizeFirestoreDocId(msg.id, 'msg');
    const firebaseUser = auth.currentUser && auth.currentUser.uid === uid ? auth.currentUser : null;

    // 1. Push to Firestore if Firebase Auth user is active
    if (isFirestoreConfigured && firebaseUser) {
      const activeDb = getDb();
      if (activeDb) {
        const path = `users/${uid}/chats/${safeId}`;
        try {
          const payload = this.serializeMessageForFirestore(msg, uid);
          await setDoc(doc(activeDb, 'users', uid, 'chats', safeId), payload, { merge: true });
          syncedAny = true;
        } catch (error: any) {
          const errMsg = error instanceof Error ? error.message : String(error);
          const lower = errMsg.toLowerCase();
          if (
            !lower.includes('offline') &&
            !lower.includes('unavailable') &&
            !lower.includes('network') &&
            !lower.includes('could not reach cloud firestore') &&
            !lower.includes('deadline') &&
            !lower.includes('timed out')
          ) {
            this.lastSyncError = errMsg;
            try {
              handleFirestoreError(error, OperationType.WRITE, path);
            } catch {}
          }
        }
      }
    }

    // 2. Also push to persistent backend /api/chats/sync when Firebase ID token is available
    if (firebaseUser) {
      try {
        const idToken = await firebaseUser.getIdToken().catch(() => '');
        if (idToken) {
          const payload = this.serializeMessageForFirestore(msg, uid);
          const res = await fetch(resolveApiUrl('/api/chats/sync'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid,
              messages: [payload],
              deletedIds: [],
              titles: this.sessionTitles,
            }),
          });
          if (res.ok) {
            syncedAny = true;
          }
        }
      } catch {}
    }

    if (syncedAny) {
      this.unsyncedMessageIds.delete(msg.id);
      this.lastSyncedAt = Date.now();
      this.lastSyncError = null;
      this.saveSyncQueuesToStorage();
    }
    this.notify();
  }

  /**
   * Synchronizes local unsynced messages and deletions with Firestore & Backend,
   * then fetches and merges all saved account chats.
   */
  public async syncWithCloud(): Promise<void> {
    const uid = this.activeUserId;
    if (!uid) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (this.isSyncing) return;

    this.isSyncing = true;
    this.notify();

    try {
      const remoteMap = new Map<string, ChatMessage>();
      const localMap = new Map<string, ChatMessage>();
      for (const m of this.messages) {
        localMap.set(m.id, m);
      }

      let backendSynced = false;
      let firestoreSynced = false;
      const firebaseUser = auth.currentUser && auth.currentUser.uid === uid ? auth.currentUser : null;

      // A. Sync with Persistent Backend (/api/chats/sync) only when Firebase ID token is available
      const nowMs = Date.now();
      if (firebaseUser && nowMs >= this.cloudSyncCooldownUntilMs) {
        try {
          const idToken = await firebaseUser.getIdToken().catch(() => '');
          if (idToken) {
            const serializedLocal = this.messages.slice(-100).map((m) => this.serializeMessageForFirestore(m, uid));
            const apiRes = await fetch(resolveApiUrl('/api/chats/sync'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                uid,
                messages: serializedLocal,
                deletedIds: Array.from(this.pendingDeletedMessageIds),
                titles: this.sessionTitles,
              }),
            });
            const ct = (apiRes.headers.get('content-type') || '').toLowerCase();
            if (apiRes.ok && ct.includes('application/json')) {
              backendSynced = true;
              this.cloudSyncCooldownUntilMs = 0;
              const data: any = await apiRes.json();
              if (data?.titles && typeof data.titles === 'object') {
                for (const [k, v] of Object.entries(data.titles)) {
                  if (typeof v === 'string' && v.trim() && !this.sessionTitles[k]) {
                    this.sessionTitles[k] = v.trim();
                  }
                }
              }
              if (Array.isArray(data?.messages)) {
                for (const rawDoc of data.messages) {
                  const parsed = this.deserializeFirestoreMessage(rawDoc);
                  if (parsed && !this.pendingDeletedMessageIds.has(parsed.id)) {
                    remoteMap.set(parsed.id, parsed);
                  }
                }
              }
            } else {
              this.cloudSyncCooldownUntilMs = nowMs + 300_000;
            }
          }
        } catch {
          this.cloudSyncCooldownUntilMs = nowMs + 300_000;
        }
      }

      // B. Sync with Firebase Firestore if Firebase Auth user is active
      if (isFirestoreConfigured && firebaseUser) {
        const activeDb = getDb();
        if (activeDb) {
          try {
            // 1. Flush pending deletions first
            if (this.pendingDeletedMessageIds.size > 0) {
              const toDelete = Array.from(this.pendingDeletedMessageIds);
              for (const msgId of toDelete) {
                try {
                  const safeDelId = this.sanitizeFirestoreDocId(msgId, 'msg');
                  await deleteDoc(doc(activeDb, 'users', uid, 'chats', safeDelId));
                  this.pendingDeletedMessageIds.delete(msgId);
                } catch {}
              }
              this.saveSyncQueuesToStorage();
            }

            // 2. Fetch existing remote chats for this authenticated user from Firestore
            const chatsCol = collection(activeDb, 'users', uid, 'chats');
            const snap = await getDocs(chatsCol);

            snap.forEach((docSnap) => {
              const parsed = this.deserializeFirestoreMessage(docSnap.data());
              if (parsed && !this.pendingDeletedMessageIds.has(parsed.id)) {
                remoteMap.set(parsed.id, parsed);
              }
            });

            // 3. Push any messages present locally or from backend that aren't in Firestore yet
            const firestoreExistingIds = new Set<string>();
            snap.forEach((docSnap) => firestoreExistingIds.add(docSnap.id));

            const allKnownMessages = new Map<string, ChatMessage>(remoteMap);
            localMap.forEach((m, id) => allKnownMessages.set(id, m));

            const idsToPushToFirestore: string[] = [];
            allKnownMessages.forEach((_m, id) => {
              const safeId = this.sanitizeFirestoreDocId(id, 'msg');
              if (!firestoreExistingIds.has(safeId) || this.unsyncedMessageIds.has(id)) {
                idsToPushToFirestore.push(id);
              }
            });

            if (idsToPushToFirestore.length > 0) {
              for (let i = 0; i < idsToPushToFirestore.length; i += 40) {
                const chunk = idsToPushToFirestore.slice(i, i + 40);
                const batch = writeBatch(activeDb);
                let count = 0;
                for (const id of chunk) {
                  const msgObj = allKnownMessages.get(id);
                  if (!msgObj) continue;
                  const payload = this.serializeMessageForFirestore(msgObj, uid);
                  batch.set(doc(activeDb, 'users', uid, 'chats', payload.id), payload, {
                    merge: true,
                  });
                  count++;
                }
                if (count > 0) {
                  await batch.commit();
                }
              }
            }
            firestoreSynced = true;
          } catch (fsErr: any) {
            const errMsg = fsErr instanceof Error ? fsErr.message : String(fsErr);
            const lower = errMsg.toLowerCase();
            if (lower.includes('permission') || lower.includes('insufficient')) {
              this.lastSyncError = errMsg;
              try {
                handleFirestoreError(fsErr, OperationType.LIST, `users/${uid}/chats`);
              } catch {}
            }
          }
        }
      }

      if (backendSynced || firestoreSynced) {
        this.unsyncedMessageIds.clear();
        if (firestoreSynced || (!isFirestoreConfigured && backendSynced)) {
          this.pendingDeletedMessageIds.clear();
        }
        this.saveSyncQueuesToStorage();
        this.lastSyncedAt = Date.now();
        this.lastSyncError = null;
      }

      // 4. Merge remote and local messages without duplicates, sorted chronologically
      const mergedMap = new Map<string, ChatMessage>();
      remoteMap.forEach((rm, id) => {
        mergedMap.set(id, rm);
      });
      localMap.forEach((lm, id) => {
        const existingRemote = mergedMap.get(id);
        if (existingRemote) {
          mergedMap.set(id, {
            ...existingRemote,
            ...lm,
            imageUrl: lm.imageUrl || existingRemote.imageUrl,
          });
        } else {
          mergedMap.set(id, lm);
        }
      });

      this.messages = Array.from(mergedMap.values()).sort(
        (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
      );
      this.ensureActiveSessionSelected();
      this.saveTitlesToStorage();
      this.saveToStorage();
    } catch (error: any) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const lower = errMsg.toLowerCase();
      if (
        !lower.includes('offline') &&
        !lower.includes('unavailable') &&
        !lower.includes('network') &&
        !lower.includes('could not reach cloud firestore') &&
        !lower.includes('deadline') &&
        !lower.includes('timed out')
      ) {
        this.lastSyncError = errMsg;
        try {
          handleFirestoreError(error, OperationType.LIST, `users/${uid}/chats`);
        } catch {}
      }
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  public subscribe(cb: (messages: ChatMessage[], currentSessionId: string) => void) {
    this.listeners.push(cb);
    cb([...this.messages], this.currentSessionId);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  public getCurrentSessionId(): string {
    return this.currentSessionId;
  }

  public startNewSession(): string {
    this.currentSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    this.notify();
    return this.currentSessionId;
  }

  public switchToSession(sessionId: string) {
    if (!sessionId) return;
    this.currentSessionId = sessionId;
    this.notify();
  }

  public setSessionTitle(sessionId: string, title: string) {
    if (!sessionId || !title || !title.trim()) return;
    const clean = title.trim();
    if (this.sessionTitles[sessionId] === clean) return;
    this.sessionTitles[sessionId] = clean;
    this.saveTitlesToStorage();
    this.notify();

    // Update first message of the session in cloud so the sessionTitle persists across devices
    const firstMsg = this.messages.find(
      (m) => (m.sessionId || 'session-archive') === sessionId
    );
    if (firstMsg) {
      this.pushSingleMessageToCloud(firstMsg).catch(() => {});
    }
  }

  public getSessionTitle(sessionId: string): string | undefined {
    return this.sessionTitles[sessionId];
  }

  /**
   * Automatically generates an AI-summarized title for a session from its initial user commands.
   */
  public async refreshSessionTitleWithAI(sessionId: string): Promise<string> {
    const sessionMsgs = this.messages.filter(
      (m) => (m.sessionId || 'session-archive') === sessionId && m.sender === 'user'
    );
    const initialCommands = sessionMsgs
      .slice(0, 3)
      .map((m) => (m.displayText || m.text || '').trim())
      .filter((t) => t.length > 0);

    if (initialCommands.length === 0) {
      return 'New JARVIS Session';
    }

    if (!this.sessionTitles[sessionId]) {
      const quickTitle = aiManager.generateLocalSessionTitle(initialCommands);
      this.sessionTitles[sessionId] = quickTitle;
      this.saveTitlesToStorage();
      this.notify();
    }

    if (this.pendingTitleFetches.has(sessionId)) {
      return this.sessionTitles[sessionId] || 'JARVIS Session';
    }

    this.pendingTitleFetches.add(sessionId);
    try {
      const aiTitle = await aiManager.generateSessionTitle(initialCommands);
      if (aiTitle && aiTitle.trim()) {
        this.setSessionTitle(sessionId, aiTitle.trim());
        return aiTitle.trim();
      }
    } finally {
      this.pendingTitleFetches.delete(sessionId);
    }

    return this.sessionTitles[sessionId] || 'JARVIS Session';
  }

  public getMessages(): ChatMessage[] {
    return [...this.messages];
  }

  public getActiveSessionMessages(): ChatMessage[] {
    return this.messages.filter((m) => m.sessionId === this.currentSessionId);
  }

  public getSessions(): ChatSessionSummary[] {
    const map = new Map<string, ChatMessage[]>();
    for (const msg of this.messages) {
      const sid = msg.sessionId || 'session-archive';
      if (!map.has(sid)) {
        map.set(sid, []);
      }
      map.get(sid)!.push(msg);
    }

    const sessions: ChatSessionSummary[] = [];
    map.forEach((msgs, sessionId) => {
      if (msgs.length === 0) return;
      const userMsgs = msgs.filter((m) => m.sender === 'user');
      const firstUserMsg = userMsgs[0] || msgs[0];
      const lastMsg = msgs[msgs.length - 1];

      const initialCommands = userMsgs
        .slice(0, 3)
        .map((m) => (m.displayText || m.text || '').trim())
        .filter(Boolean);

      let aiTitle =
        typeof this.sessionTitles[sessionId] === 'string'
          ? this.sessionTitles[sessionId]
          : '';
      if (!aiTitle) {
        aiTitle = aiManager.generateLocalSessionTitle(
          initialCommands.length > 0
            ? initialCommands
            : [String(firstUserMsg?.displayText || firstUserMsg?.text || 'Chat Session').trim()]
        );
        this.sessionTitles[sessionId] = aiTitle;
        if (!this.pendingTitleFetches.has(sessionId) && initialCommands.length > 0) {
          setTimeout(() => {
            this.refreshSessionTitleWithAI(sessionId).catch(() => {});
          }, 50);
        }
      }

      const rawInitial = String(firstUserMsg?.displayText || firstUserMsg?.text || '').trim();
      const initialCommand =
        rawInitial.length > 60 ? rawInitial.slice(0, 60) + '...' : rawInitial;

      const rawPreview = String(lastMsg?.displayText || lastMsg?.text || '')
        .replace(/[#*`>]/g, '')
        .trim();
      const preview = rawPreview.length > 80 ? rawPreview.slice(0, 80) + '...' : rawPreview;

      sessions.push({
        sessionId,
        title: String(aiTitle || 'JARVIS Session'),
        initialCommand: String(initialCommand || ''),
        preview: String(preview || ''),
        isAiSummarized: true,
        createdAt: msgs[0].timestamp || Date.now(),
        updatedAt: lastMsg.timestamp || Date.now(),
        messages: msgs,
      });
    });

    return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public addMessage(msg: Omit<ChatMessage, 'id' | 'timestamp'>): ChatMessage {
    const targetSessionId = msg.sessionId || this.currentSessionId;
    const newMsg: ChatMessage = {
      ...msg,
      text: String(msg.text ?? msg.displayText ?? ''),
      sessionId: targetSessionId,
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    };
    this.messages.push(newMsg);

    if (msg.sender === 'user') {
      const userCountInSession = this.messages.filter(
        (m) => (m.sessionId || 'session-archive') === targetSessionId && m.sender === 'user'
      ).length;
      if (userCountInSession <= 2) {
        this.refreshSessionTitleWithAI(targetSessionId).catch(() => {});
      }
    }

    this.saveToStorage();
    this.pushSingleMessageToCloud(newMsg).catch(() => {});
    return newMsg;
  }

  public updateMessage(
    id: string,
    updates: Partial<ChatMessage>,
    options?: { skipCloudSync?: boolean }
  ) {
    let updatedMsg: ChatMessage | null = null;
    this.messages = this.messages.map((m) => {
      if (m.id === id) {
        updatedMsg = { ...m, ...updates };
        return updatedMsg;
      }
      return m;
    });
    if (options?.skipCloudSync) {
      this.notify();
      return;
    }
    this.saveToStorage();
    if (updatedMsg) {
      this.pushSingleMessageToCloud(updatedMsg).catch(() => {});
    }
  }

  public truncateSessionAfterMessage(
    sessionId: string,
    msgId: string,
    updatedText?: string
  ): ChatMessage | null {
    const targetMsg = this.messages.find(
      (m) => m.id === msgId && (m.sessionId || 'session-archive') === sessionId
    );
    if (!targetMsg) return null;

    const sessionMsgs = this.messages.filter(
      (m) => (m.sessionId || 'session-archive') === sessionId
    );
    const idx = sessionMsgs.findIndex((m) => m.id === msgId);
    const toRemoveIds = new Set(
      idx >= 0 ? sessionMsgs.slice(idx + 1).map((m) => m.id) : []
    );

    let editedTarget: ChatMessage | null = null;
    this.messages = this.messages
      .filter((m) => !toRemoveIds.has(m.id))
      .map((m) => {
        if (m.id === msgId) {
          const nextText =
            typeof updatedText === 'string' && updatedText.trim()
              ? updatedText.trim()
              : m.text;
          editedTarget = {
            ...m,
            text: nextText,
            displayText: nextText,
          };
          return editedTarget;
        }
        return m;
      });

    for (const rid of toRemoveIds) {
      this.unsyncedMessageIds.delete(rid);
      this.pendingDeletedMessageIds.add(rid);
    }

    this.saveSyncQueuesToStorage();
    this.saveToStorage();
    if (editedTarget) {
      this.pushSingleMessageToCloud(editedTarget).catch(() => {});
    }
    if (toRemoveIds.size > 0) {
      this.syncWithCloud().catch(() => {});
    }
    return editedTarget;
  }

  public deleteSession(sessionId: string) {
    const removedMessages = this.messages.filter(
      (m) => (m.sessionId || 'session-archive') === sessionId
    );
    this.messages = this.messages.filter(
      (m) => (m.sessionId || 'session-archive') !== sessionId
    );
    delete this.sessionTitles[sessionId];
    this.saveTitlesToStorage();
    if (this.currentSessionId === sessionId) {
      this.currentSessionId = `session-${Date.now()}`;
    }

    for (const rm of removedMessages) {
      this.unsyncedMessageIds.delete(rm.id);
      this.pendingDeletedMessageIds.add(rm.id);
    }
    this.saveSyncQueuesToStorage();
    this.saveToStorage();
    this.syncWithCloud().catch(() => {});
  }

  public clearHistory() {
    for (const m of this.messages) {
      this.unsyncedMessageIds.delete(m.id);
      this.pendingDeletedMessageIds.add(m.id);
    }
    this.messages = [];
    this.sessionTitles = {};
    this.currentSessionId = `session-${Date.now()}`;
    this.saveTitlesToStorage();
    this.saveSyncQueuesToStorage();
    this.saveToStorage();
    this.syncWithCloud().catch(() => {});
  }

  public searchMessages(queryStr: string): ChatMessage[] {
    const q = String(queryStr || '').toLowerCase().trim();
    if (!q) return this.messages;
    return this.messages.filter(
      (m) =>
        String(m?.text || '').toLowerCase().includes(q) ||
        String(m?.displayText || '').toLowerCase().includes(q) ||
        String(m?.structuredAction?.app || '').toLowerCase().includes(q)
    );
  }
}

export const chatHistoryManager = new ChatHistoryManager();
