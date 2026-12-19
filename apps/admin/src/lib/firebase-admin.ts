import 'server-only';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const DATABASE_ID = /^(\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/;

function firestoreDatabaseId() {
  const id = String(process.env.FIRESTORE_DATABASE_ID ?? '').trim();
  if (!id) return '(default)';
  if (!DATABASE_ID.test(id)) throw new Error('FIRESTORE_DATABASE_ID no es un ID de base válido.');
  return id;
}

function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('Falta FIREBASE_SERVICE_ACCOUNT en el servidor.');
  let serviceAccount: admin.ServiceAccount;
  try {
    serviceAccount = JSON.parse(raw) as admin.ServiceAccount;
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT no contiene JSON válido.');
  }
  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

export function adminAuth() {
  return getAdminApp().auth();
}

export function adminDb() {
  return getFirestore(getAdminApp(), firestoreDatabaseId());
}

export function serverTimestamp() {
  return admin.firestore.FieldValue.serverTimestamp();
}
