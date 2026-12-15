/**
 * Alta o cambio de rol interno sin hardcodear correos en el código.
 *
 * Uso (desde apps/admin, con FIREBASE_SERVICE_ACCOUNT en el entorno):
 *   npm run grant-role -- persona@iatalenthub.com superadmin
 *
 * La persona ya debe existir en Firebase Auth, tener el correo verificado y
 * haber activado la verificación en dos pasos en ContabFlow.
 */
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const ROLES = ['superadmin', 'soporte', 'operaciones', 'lectura'];
const [emailArg, roleArg] = process.argv.slice(2);
const email = String(emailArg || '').trim().toLowerCase();
const role = String(roleArg || '').trim().toLowerCase();

if (!email.includes('@') || !ROLES.includes(role)) {
  console.error('Uso: npm run grant-role -- persona@dominio.com superadmin|soporte|operaciones|lectura');
  process.exit(1);
}
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('Falta FIREBASE_SERVICE_ACCOUNT en el entorno.');
  process.exit(1);
}

const app = admin.initializeApp({
  credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
});
const db = getFirestore(app, process.env.FIRESTORE_DATABASE_ID || '(default)');
const user = await app.auth().getUserByEmail(email);
if (!user.emailVerified) {
  console.error('El correo todavía no está verificado en Firebase Auth.');
  process.exit(1);
}

await db.collection('internal_users').doc(user.uid).set(
  {
    email,
    role,
    active: true,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    source: 'grant-internal-role',
  },
  { merge: true },
);
await app.auth().setCustomUserClaims(user.uid, { ...(user.customClaims || {}), internalRole: role });
console.log(`Rol interno ${role} asignado a ${email} (${user.uid}).`);
