import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { sanitizeModuleOverrides } from '@/lib/plan-matrix';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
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

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, membershipSnap] = await Promise.all([
      companyRef.get(),
      companyRef.collection('users').doc(decoded.uid).get(),
    ]);

    if (!companySnap.exists) {
      return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });
    }

    if (!membershipSnap.exists) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa.' }, { status: 403 });
    }

    const company = companySnap.data() ?? {};
    const membership = membershipSnap.data() ?? {};

    return NextResponse.json({
      company: {
        id: companySnap.id,
        name: clean(company.name),
        plan: clean(company.plan) || 'trial',
        status: clean(company.status) || 'active',
        subscriptionStatus: clean(company.subscriptionStatus) || null,
        planExpiresAt: serializeTimestamp(company.planExpiresAt),
        moduleOverrides: sanitizeModuleOverrides(company.moduleOverrides),
      },
      membership: {
        role: clean(membership.role) || null,
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo validar el acceso a la empresa.') },
      { status: 500 }
    );
  }
}
