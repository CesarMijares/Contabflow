import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeDate(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function toMillis(value: any) {
  if (!value) return 0;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  }
  return 0;
}

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  return adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

async function getUserMap(uids: string[]) {
  const uniqueUids = [...new Set(uids.filter(Boolean))];
  const entries = await Promise.all(
    uniqueUids.map(async (uid) => {
      const snap = await adminDb.collection('users').doc(uid).get();
      const data = snap.data() ?? {};
      return [
        uid,
        {
          name: clean(data.name) || clean(data.displayName) || 'Usuario',
          email: clean(data.email),
        },
      ] as const;
    })
  );

  return new Map(entries);
}

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    await requireActiveSession(request, decoded.uid);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin'],
      'Tu rol no permite consultar historial de backups.'
    );

    const snapshot = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('auditoria')
      .where('module', '==', 'backups')
      .get();

    const docs = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a: any, b: any) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .slice(0, 25);
    const userMap = await getUserMap(docs.map((doc: any) => clean(doc.actorUid)));

    const records = docs.map((doc: any) => {
      const user = userMap.get(clean(doc.actorUid));
      const summary = doc.summary && typeof doc.summary === 'object' ? doc.summary : {};
      const totalDocs =
        Number(doc.restoredDocs ?? 0) ||
        Object.values(summary).reduce<number>((total, count) => total + Number(count || 0), 0);

      return {
        id: clean(doc.id),
        action: clean(doc.action),
        description: clean(doc.description),
        actorUid: clean(doc.actorUid),
        actorName: user?.name || 'Usuario',
        actorEmail: user?.email || '',
        createdAt: serializeDate(doc.createdAt),
        backupGeneratedAt: serializeDate(doc.backupGeneratedAt),
        totalDocs,
        summary,
      };
    });

    return NextResponse.json({ records });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar historial de backups.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
