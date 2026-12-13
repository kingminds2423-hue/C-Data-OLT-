import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Firestore-এর সাধারণ connection warning লগ হাইড করে শুধু real error দেখান
setLogLevel('error');

function hasValidFirebaseConfig(): boolean {
  return Boolean(
    firebaseConfig &&
      typeof firebaseConfig.apiKey === 'string' &&
      firebaseConfig.apiKey.trim().length > 0 &&
      typeof firebaseConfig.projectId === 'string' &&
      firebaseConfig.projectId.trim().length > 0 &&
      firebaseConfig.projectId !== 'remixed-project-id'
  );
}

// মোবাইল নেটওয়ার্ক বা প্রক্সিতে WebChannelConnection transport errored কমাতে Long Polling ব্যবহার
function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export default app;

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const message = error instanceof Error ? error.message : String(error || '');

  if (code === 'auth/network-request-failed' || message.includes('auth/network-request-failed')) {
    return 'নেটওয়ার্ক বা প্রক্সির কারণে Firebase Auth সার্ভারের সাথে সংযোগ হয়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন (অ্যাপ লোকাল মোডে চলতে থাকবে)।';
  }
  if (code === 'auth/popup-blocked') {
    return 'ব্রাউজার সাইন-ইন পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'সাইন-ইন পপ-আপ বন্ধ করা হয়েছে।';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'এই ডোমেইনটি Firebase Authentication-এ অনুমোদিত নয়।';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।';
  }
  return message || 'Firebase authentication error';
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const message = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    message.includes('resource-exhausted') ||
    message.includes('quota limit exceeded') ||
    message.includes('quota exceeded') ||
    message.includes('free daily write units') ||
    message.includes('free daily read units')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  if (isFirestoreQuotaError(error)) {
    console.warn('Firestore Quota Reached: ', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
let onlineRetryRegistered = false;

export async function testConnection(): Promise<boolean> {
  if (!hasValidFirebaseConfig()) {
    console.error('Please check your Firebase configuration.');
    return false;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof window !== 'undefined' && !onlineRetryRegistered) {
      onlineRetryRegistered = true;
      window.addEventListener(
        'online',
        () => {
          connectionTested = false;
          void testConnection();
        },
        { once: true }
      );
    }
    return false;
  }

  if (connectionTested) return true;
  connectionTested = true;

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (
      msg.includes('the client is offline') ||
      msg.includes('unavailable') ||
      msg.includes('failed to get document') ||
      msg.includes('network')
    ) {
      console.warn('Firestore backend unreachable right now; operating with local cache.');
      return false;
    }
    return true;
  }
}

void testConnection();
