import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';

type AdminAuditInput = {
  companyId: string;
  uid: string;
  action: string;
  module: string;
  description: string;
};

export async function createAuditRecordAdmin({
  companyId,
  uid,
  action,
  module,
  description,
}: AdminAuditInput) {
  if (!companyId || !uid) {
    return;
  }

  const userSnap = await adminDb.collection('users').doc(uid).get();
  const userData = userSnap.data() ?? {};

  await adminDb.collection('companies').doc(companyId).collection('auditoria').add({
    userId: uid,
    userName: userData.name || userData.email || 'Usuario',
    userEmail: userData.email || '',
    userAvatar: userData.photoURL || '',
    action,
    module,
    description,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}
