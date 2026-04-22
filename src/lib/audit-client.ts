import { addDoc, collection, serverTimestamp } from 'firebase/firestore';

type ClientAuditInput = {
  firestore: any;
  companyId: string;
  user: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    photoURL?: string | null;
  };
  profile?: {
    name?: string | null;
    email?: string | null;
  } | null;
  action: string;
  module: string;
  description: string;
};

export async function createAuditRecordClient({
  firestore,
  companyId,
  user,
  profile,
  action,
  module,
  description,
}: ClientAuditInput) {
  if (!firestore || !companyId || !user?.uid) {
    return;
  }

  await addDoc(collection(firestore, 'companies', companyId, 'auditoria'), {
    userId: user.uid,
    userName: profile?.name || user.displayName || user.email || 'Usuario',
    userEmail: user.email || profile?.email || '',
    userAvatar: user.photoURL || '',
    action,
    module,
    description,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
