import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { firestoreDatabaseId } from '@/lib/firestore-database';

let serviceAccount: Record<string, unknown>;

try {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT environment variable is not set');
  }

  serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
} catch (error) {
  console.error('Error parsing Firebase service account:', error);
  throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT configuration');
}

if (!admin.apps.length) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert(
        serviceAccount as admin.ServiceAccount
      ),
    });
  } catch (error) {
    console.error('Error initializing Firebase Admin:', error);
    throw error;
  }
}

/**
 * Base de Firestore. Por defecto "(default)". En una recuperación, Google restaura siempre en
 * una base NUEVA: FIRESTORE_DATABASE_ID permite apuntar la app a esa copia y volver a
 * desplegar, sin borrar la original (ver docs/infra/respaldos-firestore.md).
 */
export const adminDb = getFirestore(admin.app(), firestoreDatabaseId());

/** Auth sin la verificación en dos pasos. Solo para rutas de login, sesiones y la propia 2FA. */
export const rawAdminAuth = admin.auth();

/**
 * Auth con verificación en dos pasos: todas las rutas que llaman adminAuth.verifyIdToken()
 * quedan protegidas sin tocarlas una por una. Si el usuario es dueño/administrador y su
 * sesión no pasó la 2FA, verifyIdToken lanza 401 MFA_REQUIRED o 403 MFA_ENROLL_REQUIRED.
 */
async function verifyIdTokenWithMfa(token: string, checkRevoked?: boolean) {
  const decoded = await rawAdminAuth.verifyIdToken(token, checkRevoked);
  const { enforceMfaForCurrentRequest } = await import('@/lib/mfa-guard');
  await enforceMfaForCurrentRequest(decoded);
  return decoded;
}

export const adminAuth = new Proxy(rawAdminAuth, {
  get(target, prop) {
    if (prop === 'verifyIdToken') return verifyIdTokenWithMfa;
    const value = Reflect.get(target, prop, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
}) as typeof rawAdminAuth;

export default admin;
