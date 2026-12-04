import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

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
    const requestedIds = request.nextUrl.searchParams.get('companyIds') ?? '';
    const companyIds = requestedIds
      .split(',')
      .map(clean)
      .filter(Boolean)
      .slice(0, 50);

    if (companyIds.length === 0) {
      return NextResponse.json({ companies: [] });
    }

    const memberships = await Promise.all(
      companyIds.map(async (companyId) => {
        const memberSnap = await adminDb
          .collection('companies')
          .doc(companyId)
          .collection('users')
          .doc(decoded.uid)
          .get();
        return memberSnap.exists ? companyId : null;
      })
    );
    const allowedIds = memberships.filter(Boolean) as string[];

    if (allowedIds.length === 0) {
      return NextResponse.json({ companies: [] });
    }

    const companySnaps = await Promise.all(
      allowedIds.map((companyId) => adminDb.collection('companies').doc(companyId).get())
    );

    const companies = companySnaps
      .filter((companySnap) => companySnap.exists)
      .map((companySnap) => {
        const data = companySnap.data() ?? {};
        return {
          id: companySnap.id,
          name: clean(data.name),
          legalName: clean(data.legalName),
          ruc: clean(data.ruc),
          country: clean(data.country) || 'EC',
          currency: clean(data.currency) || 'USD',
          status: clean(data.status) || 'active',
          plan: clean(data.plan) || 'trial',
          subscriptionStatus: clean(data.subscriptionStatus) || 'trialing',
          planExpiresAt: serializeTimestamp(data.planExpiresAt),
          ownerId: clean(data.ownerId),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ companies });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las empresas.') },
      { status: 500 }
    );
  }
}
