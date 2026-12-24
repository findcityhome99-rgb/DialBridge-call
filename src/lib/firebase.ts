import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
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
        })) ?? [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export interface PersistedWorkspaceSettings {
  displayName: string;
  roomLabel: string;
  rateLimitPerMinute: number;
}

export async function ensureUserWorkspaceDocs(user: User): Promise<PersistedWorkspaceSettings> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  let existing: PersistedWorkspaceSettings | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      existing = {
        displayName: String(data.displayName ?? (user.displayName || 'Workspace User')).slice(0, 80),
        roomLabel: String(data.roomLabel ?? 'Private Phone Room').slice(0, 60),
        rateLimitPerMinute:
          typeof data.rateLimitPerMinute === 'number'
            ? Math.max(10, Math.min(300, Math.round(data.rateLimitPerMinute)))
            : 60,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!existing) {
    const created: PersistedWorkspaceSettings = {
      displayName: (user.displayName || user.email?.split('@')[0] || 'Workspace User').slice(0, 80),
      roomLabel: 'Private Phone Room',
      rateLimitPerMinute: 60,
    };
    try {
      await setDoc(userRef, {
        ownerId: user.uid,
        displayName: created.displayName,
        roomLabel: created.roomLabel,
        rateLimitPerMinute: created.rateLimitPerMinute,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }

    if (user.email && user.emailVerified) {
      const privatePath = `users/${user.uid}/private/info`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'private', 'info'), {
          ownerId: user.uid,
          email: user.email.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, privatePath);
      }
    }

    return created;
  }

  return existing;
}

export async function saveWorkspaceSettingsToFirestore(
  userId: string,
  roomLabel: string,
  rateLimitPerMinute: number,
): Promise<void> {
  const userPath = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      roomLabel: roomLabel.trim().slice(0, 60) || 'Private Phone Room',
      rateLimitPerMinute: Math.max(10, Math.min(300, Math.round(rateLimitPerMinute))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function persistCallLogToFirestore(
  userId: string,
  callId: string,
  payload: {
    number: string;
    name: string;
    direction: 'outgoing' | 'incoming';
    simSlot: 1 | 2;
    source: 'dialer' | 'queue' | 'api' | 'ai-agent';
    status: 'answered' | 'completed' | 'missed' | 'rejected' | 'failed' | 'dnd-skipped';
    durationSec: number;
    dtmfKey?: string | null;
    dtmfAction?: string | null;
    aiIntent?: string | null;
    transcriptSummary?: string | null;
  },
): Promise<void> {
  const docPath = `users/${userId}/callLogs/${callId}`;
  const safeId = callId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `call_${Date.now()}`;
  const docData: Record<string, unknown> = {
    ownerId: userId,
    number: payload.number.slice(0, 20),
    name: (payload.name || payload.number).slice(0, 60),
    direction: payload.direction,
    simSlot: payload.simSlot === 2 ? 2 : 1,
    source: payload.source,
    status: payload.status,
    durationSec: Math.max(0, Math.min(86400, Math.round(payload.durationSec))),
    createdAt: serverTimestamp(),
  };
  if (payload.dtmfKey) docData.dtmfKey = payload.dtmfKey.slice(0, 2);
  if (payload.dtmfAction) docData.dtmfAction = payload.dtmfAction.slice(0, 100);
  if (payload.aiIntent) docData.aiIntent = payload.aiIntent.slice(0, 80);
  if (payload.transcriptSummary) docData.transcriptSummary = payload.transcriptSummary.slice(0, 300);

  try {
    await setDoc(doc(db, 'users', userId, 'callLogs', safeId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function loadDndNumbersFromFirestore(userId: string): Promise<string[]> {
  const listPath = `users/${userId}/dndNumbers`;
  try {
    const q = query(
      collection(db, 'users', userId, 'dndNumbers'),
      where('ownerId', '==', userId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => String(d.data().number ?? ''))
      .filter(Boolean);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, listPath);
  }
}

export async function addDndToFirestore(userId: string, number: string): Promise<void> {
  const safeId = `dnd_${number.replace(/\D/g, '')}`.slice(0, 128);
  const docPath = `users/${userId}/dndNumbers/${safeId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'dndNumbers', safeId), {
      ownerId: userId,
      number: number.slice(0, 20),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function removeDndFromFirestore(userId: string, number: string): Promise<void> {
  const safeId = `dnd_${number.replace(/\D/g, '')}`.slice(0, 128);
  const docPath = `users/${userId}/dndNumbers/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'dndNumbers', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
