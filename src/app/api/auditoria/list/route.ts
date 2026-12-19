import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeDate(value: any) {
  if (!value) return undefined;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return undefined;
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar auditoria.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Auditoria', 'consultar registros de auditoria');

    // Ítem 48: bitácora por período (createdAt) en páginas de 50.
    const page = await pageByDate(
      adminDb.collection('companies').doc(companyId).collection('auditoria'),
      'createdAt',
      parsePageParams(request.nextUrl.searchParams),
      { timestamp: true }
    );
    const snapshot = { docs: page.docs };

    const records = snapshot.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        userId: clean(data.userId),
        userName: clean(data.userName) || 'Usuario',
        userEmail: clean(data.userEmail),
        userAvatar: clean(data.userAvatar),
        action: clean(data.action) || 'LEER',
        module: clean(data.module),
        description: clean(data.description),
        createdAt: serializeDate(data.createdAt) ?? new Date(0).toISOString(),
        updatedAt: serializeDate(data.updatedAt),
      };
    });

    return NextResponse.json({ records, nextCursor: page.nextCursor });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar auditoria.') },
      { status: 500 }
    );
  }
}
