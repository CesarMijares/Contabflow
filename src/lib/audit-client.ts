type ClientAuditInput = {
  firestore?: any;
  companyId: string;
  user: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    photoURL?: string | null;
    getIdToken?: () => Promise<string>;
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
  companyId,
  user,
  profile,
  action,
  module,
  description,
}: ClientAuditInput) {
  if (!companyId || !user?.uid || typeof user.getIdToken !== 'function') {
    return;
  }

  const token = await user.getIdToken();
  const response = await fetch('/api/auditoria/create', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      companyId,
      action,
      module,
      description,
      userName: profile?.name || user.displayName || user.email || 'Usuario',
      userEmail: user.email || profile?.email || '',
      userAvatar: user.photoURL || '',
    }),
  });

  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || 'No se pudo registrar auditoria.');
  }
}
