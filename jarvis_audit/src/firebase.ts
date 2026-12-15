import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, Firestore, doc, getDocFromServer } from 'firebase/firestore';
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
export function getDb(): Firestore | null {
  if (!isFirestoreConfigured) return null;
  if (!firestoreInstance) {
    firestoreInstance = firestoreDatabaseId
      ? getFirestore(app, firestoreDatabaseId)
      : getFirestore(app);
  }
  return firestoreInstance;
}

export const db: Firestore = new Proxy({} as Firestore, {
  get(_target, prop) {
    const instance =
      firestoreInstance ||
      (firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app));
    firestoreInstance = instance;
    const value = (instance as any)[prop];
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

async function testConnection() {
  if (typeof window === 'undefined' || !isFirestoreConfigured) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/gmail.readonly');
googleProvider.setCustomParameters({ prompt: 'select_account' });

