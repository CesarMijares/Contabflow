import { NextRequest, NextResponse } from 'next/server';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { computePlanWindow, normalizeBillingPlan } from '@/lib/billing';
import {
  getDatafastDiagnostics,
  getDatafastPaymentStatus,
  isDatafastApproved,
  isDatafastCredentialError,
  isDatafastPending,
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

async function requireMembership(companyId: string, uid: string) {
  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a esta empresa.');
  }
}

async function applyDatafastPlan(transaction: Record<string, any>) {
  const requestedPlan = normalizeBillingPlan(transaction.requestedPlan);
  const planWindow = computePlanWindow(requestedPlan);
  const planPayload = {
    plan: requestedPlan,
    subscriptionStatus: 'active',
    billingSource: 'datafast',
    planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
    planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
    planDurationDays: planWindow.validityDays,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  const batch = adminDb.batch();
  const userId = String(transaction.userId || '');
  const companyId = String(transaction.companyId || '');
  const touchedCompanies = new Set<string>();

  if (userId) {
    batch.set(adminDb.collection('users').doc(userId), planPayload, { merge: true });

    const ownedCompanies = await adminDb
      .collection('companies')
      .where('ownerId', '==', userId)
      .get();

    ownedCompanies.docs.forEach((doc) => {
      touchedCompanies.add(doc.id);
      batch.set(doc.ref, planPayload, { merge: true });
    });
  }

  if (companyId && !touchedCompanies.has(companyId)) {
    batch.set(adminDb.collection('companies').doc(companyId), planPayload, { merge: true });
  }

  await batch.commit();

  return planWindow;
}

function extractCheckoutIdFromResourcePath(resourcePath: string) {
  const match = resourcePath.match(/\/v1\/checkouts\/([^/]+)\/payment/i);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export async function POST(request: NextRequest) {
  let diagnosticResourcePath = '';
  let diagnosticStoredCheckoutId = '';
  let diagnosticResourceCheckoutId: string | null = null;

  try {
    const { uid, profile } = await requireUser(request);
    const body = await request.json();

    const companyId = String(body.companyId || profile.activeCompanyId || '').trim();
    const transactionId = String(body.transactionId || '').trim();
    const resourcePath = String(body.resourcePath || '').trim();
    diagnosticResourcePath = resourcePath;
    diagnosticResourceCheckoutId = extractCheckoutIdFromResourcePath(resourcePath);

    if (!companyId || !transactionId || !resourcePath) {
      return NextResponse.json(
        { error: 'companyId, transactionId y resourcePath son obligatorios.' },
        { status: 400 }
      );
    }

    await requireMembership(companyId, uid);

    const transactionRef = adminDb.collection('billing_transactions').doc(transactionId);
    const transactionSnap = await transactionRef.get();

    if (!transactionSnap.exists) {
      return NextResponse.json({ error: 'Transacción Datafast no encontrada.' }, { status: 404 });
    }

    const transaction = transactionSnap.data() || {};
    if (transaction.companyId !== companyId) {
      return NextResponse.json({ error: 'La transacción no pertenece a la empresa activa.' }, { status: 403 });
    }

    const storedCheckoutId = String(transaction.checkoutId || '').trim();
    const resourceCheckoutId = extractCheckoutIdFromResourcePath(resourcePath);
    diagnosticStoredCheckoutId = storedCheckoutId;
    diagnosticResourceCheckoutId = resourceCheckoutId;

    if (!resourceCheckoutId) {
      return NextResponse.json(
        {
          error: 'El resourcePath recibido desde Datafast no tiene formato de checkout valido.',
          providerStatus: 'invalid_resource_path',
          diagnostics: {
            ...getDatafastDiagnostics(),
            resourcePath,
            storedCheckoutId,
            resourceCheckoutId,
          },
        },
        { status: 400 }
      );
    }

    if (storedCheckoutId && storedCheckoutId !== resourceCheckoutId) {
      return NextResponse.json(
        {
          error:
            'El retorno de Datafast pertenece a un checkout distinto al que ContabFlow guardo para esta transaccion. Genera un checkout nuevo y no reutilices enlaces anteriores.',
          providerStatus: 'checkout_mismatch',
          diagnostics: {
            ...getDatafastDiagnostics(),
            resourcePath,
            storedCheckoutId,
            resourceCheckoutId,
          },
        },
        { status: 409 }
      );
    }

    const rawStatus = await getDatafastPaymentStatus(resourcePath);
    const resultCode = String(rawStatus?.result?.code || '');
    const resultDescription = String(rawStatus?.result?.description || '');
    const approved = isDatafastApproved(resultCode);
    const pending = isDatafastPending(resultCode);
    const alreadyApplied = Boolean(transaction.planAppliedAt);
    let planWindow: ReturnType<typeof computePlanWindow> | null = null;

    if (approved && !alreadyApplied) {
      planWindow = await applyDatafastPlan(transaction);
    }

    const status = approved ? 'approved' : pending ? 'pending' : 'declined';
    const updatePayload: Record<string, any> = {
      status,
      resourcePath,
      resultCode,
      resultDescription,
      paymentId: rawStatus.id || null,
      paymentType: rawStatus.paymentType || null,
      paymentBrand: rawStatus.paymentBrand || null,
      paidAmount: Number(rawStatus.amount || transaction.amount || 0),
      currency: rawStatus.currency || transaction.currency || 'USD',
      cardLast4: rawStatus.card?.last4Digits || null,
      cardHolder: rawStatus.card?.holder || null,
      authCode: rawStatus.resultDetails?.AuthCode || null,
      referenceNo: rawStatus.resultDetails?.ReferenceNo || rawStatus.resultDetails?.ReferenceNbr || null,
      rawStatus,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    if (approved && !alreadyApplied && planWindow) {
      updatePayload.planAppliedAt = admin.firestore.FieldValue.serverTimestamp();
      updatePayload.planActivatedAt = admin.firestore.Timestamp.fromDate(planWindow.activatedAt);
      updatePayload.planExpiresAt = admin.firestore.Timestamp.fromDate(planWindow.expiresAt);
    }

    await transactionRef.set(updatePayload, { merge: true });

    await adminDb.collection('billing_audit_log').add({
      category: 'DATAFAST',
      action: approved ? 'PAYMENT_APPROVED' : pending ? 'PAYMENT_PENDING' : 'PAYMENT_DECLINED',
      provider: 'datafast',
      actorUid: uid,
      actorEmail: profile.email || '',
      companyId,
      transactionId,
      requestedPlan: transaction.requestedPlan || null,
      amount: rawStatus.amount || transaction.amount || null,
      resultCode,
      resultDescription,
      paymentBrand: rawStatus.paymentBrand || null,
      referenceNo: updatePayload.referenceNo || null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      status,
      approved,
      pending,
      resultCode,
      resultDescription,
      paymentBrand: rawStatus.paymentBrand || null,
      amount: rawStatus.amount || transaction.amount || null,
      requestedPlan: transaction.requestedPlan || null,
      planExpiresAt: planWindow?.expiresAt?.toISOString() || null,
    });
  } catch (error: any) {
    const credentialError = isDatafastCredentialError(error);
    return NextResponse.json(
      {
        error: error.message || 'No se pudo consultar el pago Datafast.',
        providerStatus: credentialError ? 'authorization_failed' : 'provider_error',
        diagnostics: credentialError
          ? {
              ...getDatafastDiagnostics(),
              resourcePath: diagnosticResourcePath || null,
              storedCheckoutId: diagnosticStoredCheckoutId || null,
              resourceCheckoutId: diagnosticResourceCheckoutId || null,
            }
          : undefined,
      },
      { status: credentialError ? 502 : 500 }
    );
  }
}
