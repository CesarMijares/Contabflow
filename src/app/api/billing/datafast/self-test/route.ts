import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  createDatafastCheckout,
  getDatafastDiagnostics,
  getDatafastPaymentStatus,
  isDatafastCredentialError,
} from '@/lib/datafast';

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get();

  if (!userSnap.exists) {
    throw new Error('No se encontró el perfil del usuario.');
  }

  return {
    uid: decoded.uid,
    profile: userSnap.data() as Record<string, any>,
  };
}

export async function POST(request: NextRequest) {
  try {
    const { uid, profile } = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const companyId = String(body.companyId || profile.activeCompanyId || 'selftest').trim();
    const origin = request.headers.get('origin') || request.nextUrl.origin;

    const checkout = await createDatafastCheckout({
      amount: 1,
      requestedPlan: 'basic',
      companyId,
      companyName: 'ContabFlow Self Test',
      uid,
      email: String(profile.email || 'diagnostico@contabflow.app'),
      customerName: String(profile.name || 'ContabFlow Diagnostico'),
      origin,
    });

    const resourcePath = `/v1/checkouts/${checkout.checkoutId}/payment`;
    const status = await getDatafastPaymentStatus(resourcePath);

    return NextResponse.json({
      ok: true,
      diagnostics: getDatafastDiagnostics(),
      checkout: {
        resultCode: checkout.raw?.result?.code || null,
        resultDescription: checkout.raw?.result?.description || null,
        checkoutId: checkout.checkoutId,
        resourcePath,
      },
      status: {
        resultCode: status?.result?.code || null,
        resultDescription: status?.result?.description || null,
        raw: status,
      },
    });
  } catch (error: any) {
    const credentialError = isDatafastCredentialError(error);

    return NextResponse.json(
      {
        ok: false,
        error: error.message || 'No se pudo ejecutar el autodiagnostico Datafast.',
        providerStatus: credentialError ? 'authorization_failed' : 'provider_error',
        diagnostics: getDatafastDiagnostics(),
      },
      { status: credentialError ? 502 : 500 }
    );
  }
}
