import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  Firestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const rawDatabaseId = (firebaseConfig as Record<string, unknown>).firestoreDatabaseId;
const firestoreDatabaseId =
  typeof rawDatabaseId === 'string' && rawDatabaseId.trim().length > 0
    ? rawDatabaseId.trim()
    : undefined;

export const isFirestoreConfigured = Boolean(
  firestoreDatabaseId &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.includes('placeholder')
);

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let firestoreInstance: Firestore | null = null;
function createFirestoreInstance(): Firestore | null {
  if (!isFirestoreConfigured) return null;
  if (firestoreInstance) return firestoreInstance;
  const isBrowser = typeof window !== 'undefined';
  try {
    if (isBrowser) {
      firestoreInstance = firestoreDatabaseId
        ? initializeFirestore(app, { experimentalForceLongPolling: true }, firestoreDatabaseId)
        : initializeFirestore(app, { experimentalForceLongPolling: true });
    } else {
      firestoreInstance = firestoreDatabaseId
        ? getFirestore(app, firestoreDatabaseId)
        : getFirestore(app);
    }
  } catch {
    firestoreInstance = firestoreDatabaseId
      ? getFirestore(app, firestoreDatabaseId)
      : getFirestore(app);
  }
  return firestoreInstance;
}

export function getDb(): Firestore | null {
  return createFirestoreInstance();
}

export const db: Firestore =
  createFirestoreInstance() ?? (null as unknown as Firestore);

let connectionTestCompleted = false;
async function testConnection() {
  if (typeof window === 'undefined' || !isFirestoreConfigured || connectionTestCompleted) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const activeDb = getDb();
  if (!activeDb) return;
  try {
    await getDocFromServer(doc(activeDb, 'test', 'connection'));
    connectionTestCompleted = true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && isFirestoreConfigured) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    window.addEventListener(
      'online',
      () => {
        void testConnection();
      },
      { once: true }
    );
  } else {
    void testConnection();
  }
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/gmail.readonly');
googleProvider.setCustomParameters({ prompt: 'select_account' });

