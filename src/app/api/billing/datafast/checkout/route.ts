import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  BILLING_PLANS,
  isBillingPlan,
  isUpgradePath,
  normalizeBillingPlan,
} from '@/lib/billing';
import {
  computeDatafastTaxes,
  createDatafastCheckout,
  getDatafastDiagnostics,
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

async function requireBillingMembership(companyId: string, uid: string) {
  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a esta empresa.');
  }

  const role = String(membershipSnap.data()?.role || '').toLowerCase();
  if (!['owner', 'admin'].includes(role)) {
    throw new Error('Solo Owner o Admin pueden iniciar pagos de planes.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const { uid, profile } = await requireUser(request);
    const body = await request.json();

    const companyId = String(body.companyId || profile.activeCompanyId || '').trim();
    const requestedPlan = normalizeBillingPlan(body.requestedPlan);
    const currentPlan = normalizeBillingPlan(body.currentPlan || profile.plan);
    const origin = request.headers.get('origin') || request.nextUrl.origin;

    if (!companyId) {
      return NextResponse.json({ error: 'No hay empresa activa.' }, { status: 400 });
    }

    if (!isBillingPlan(requestedPlan) || requestedPlan === 'trial') {
      return NextResponse.json({ error: 'Plan solicitado inválido.' }, { status: 400 });
    }

    if (!isUpgradePath(currentPlan, requestedPlan)) {
      return NextResponse.json(
        { error: 'Solo puedes avanzar a un plan superior desde esta pantalla.' },
        { status: 400 }
      );
    }

    await requireBillingMembership(companyId, uid);

    const companySnap = await adminDb.collection('companies').doc(companyId).get();
    if (!companySnap.exists) {
      return NextResponse.json({ error: 'La empresa no existe.' }, { status: 404 });
    }

    const company = companySnap.data() || {};
    const amount = BILLING_PLANS[requestedPlan].monthlyPrice;
    const taxes = computeDatafastTaxes(amount);
    const customerIp =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;

    const checkout = await createDatafastCheckout({
      amount,
      requestedPlan,
      companyId,
      companyName: String(company.name || profile.name || 'ContabFlow'),
      uid,
      email: String(profile.email || ''),
      customerName: String(profile.name || company.name || 'Cliente ContabFlow'),
      customerDocument: String(company.ruc || profile.document || ''),
      customerPhone: String(company.phone || profile.phone || ''),
      customerIp,
      origin,
    });

    await adminDb.collection('billing_transactions').doc(checkout.merchantTransactionId).set({
      provider: 'datafast',
      status: 'checkout_created',
      companyId,
      companyName: company.name || 'Empresa',
      userId: uid,
      userEmail: profile.email || '',
      currentPlan,
      requestedPlan,
      requestedPlanName: BILLING_PLANS[requestedPlan].name,
      amount,
      currency: 'USD',
      taxes,
      checkoutId: checkout.checkoutId,
      merchantTransactionId: checkout.merchantTransactionId,
      rawCheckout: checkout.raw,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await adminDb.collection('billing_audit_log').add({
      category: 'DATAFAST',
      action: 'CHECKOUT_CREATED',
      provider: 'datafast',
      actorUid: uid,
      actorEmail: profile.email || '',
      companyId,
      companyName: company.name || 'Empresa',
      requestedPlan,
      amount,
      merchantTransactionId: checkout.merchantTransactionId,
      checkoutId: checkout.checkoutId,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      checkoutId: checkout.checkoutId,
      widgetUrl: checkout.widgetUrl,
      shopperResultUrl: checkout.shopperResultUrl,
      merchantTransactionId: checkout.merchantTransactionId,
      amount,
      requestedPlan,
      requestedPlanName: BILLING_PLANS[requestedPlan].name,
      taxes,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const credentialError = isDatafastCredentialError(error);
    return NextResponse.json(
      {
        error: safeErrorMessage(error, 'No se pudo iniciar el pago Datafast.'),
        providerStatus: credentialError ? 'authorization_failed' : 'provider_error',
        diagnostics: credentialError ? getDatafastDiagnostics() : undefined,
      },
      { status: credentialError ? 502 : 500 }
    );
  }
}
