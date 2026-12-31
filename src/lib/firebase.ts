import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const ADMIN_EMAIL = 'siiirawdiii@gmail.com';
export const ADMIN_EMAILS = [
  'siiirawdiii@gmail.com',
  'adilouakrim26@gmail.com',
] as const;
export const DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createAuthInstance(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      DATABASE_ID
    );
  } catch {
    return getFirestore(app, DATABASE_ID);
  }
}

export const db = createFirestoreInstance();
export const auth = createAuthInstance();
export { browserPopupRedirectResolver };
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isAdminUser(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined
): boolean {
  if (!user || !user.email) return false;
  const normalized = user.email.trim().toLowerCase();
  return (
    (ADMIN_EMAILS as readonly string[]).includes(normalized) &&
    user.emailVerified === true
  );
}

export function formatFriendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (code === 'auth/unauthorized-domain') {
    return `Domaine non autorisé (${host}). Ajoutez-le dans Firebase → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Fenêtre de connexion fermée avant la fin.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Erreur réseau. Vérifiez votre connexion internet et réessayez.';
  }
  if (code === 'auth/web-storage-unsupported') {
    return 'Stockage du navigateur bloqué. Ouvrez le site dans Chrome ou Safari.';
  }
  return code
    ? `Erreur de connexion (${code}). Réessayez.`
    : 'Impossible de vous connecter avec Google. Réessayez.';
}

export function formatFriendlyFirestoreError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('Quota exceeded')) {
    return 'Quota Firestore dépassé pour aujourd’hui. Réessayez demain.';
  }
  if (raw.toLowerCase().includes('permission')) {
    return 'Accès refusé par les règles de sécurité Firestore. Vérifiez votre compte Google.';
  }
  if (raw.toLowerCase().includes('offline') || raw.toLowerCase().includes('network')) {
    return 'Mode hors ligne actif — affichage des données en cache.';
  }
  return 'Erreur de synchronisation avec le serveur.';
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'app_config', 'sync'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore client is offline; using cached data.');
    }
  }
}
