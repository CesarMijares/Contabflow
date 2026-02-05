import * as admin from 'firebase-admin';

// Inicializar Firebase Admin (solo una vez)
if (!admin.apps.length) {
  try {
    // Opción 1: Usar Service Account (Recomendado para producción)
    const serviceAccount = JSON.parse(
      process.env.FIREBASE_SERVICE_ACCOUNT_KEY || '{}'
    );

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    });
  } catch (error) {
    // Opción 2: Fallback para desarrollo
    admin.initializeApp({
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    });
  }
}

export const adminDb = admin.firestore();
export const adminAuth = admin.auth();
<<<<<<< HEAD
export const adminApp = admin.app();
=======
export const adminApp = admin.app();
>>>>>>> bc9a8422f1bf8f5b84828ff968cc40a2c8cceb8c
