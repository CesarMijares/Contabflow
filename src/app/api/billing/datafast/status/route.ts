import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { normalizeBillingPlan } from '@/lib/billing';
import { applyBillingPlanToUserAndCompanies } from '@/lib/billing-admin';
import { createSubscriptionInvoiceDraftSafely, medioFromDatafast } from '@/lib/platform-billing';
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
  const userId = String(transaction.userId || '');
  const companyId = String(transaction.companyId || '');
  return applyBillingPlanToUserAndCompanies({
    userId,
    requestedPlan,
    subscriptionStatus: 'active',
    billingSource: 'datafast',
    targetCompanyId: companyId || null,
  });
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

    // Se consulta siempre la ruta canónica del checkout guardado, nunca la ruta tal cual llegó del navegador.
    const rawStatus = await getDatafastPaymentStatus(`/v1/checkouts/${resourceCheckoutId}/payment`);
    const resultCode = String(rawStatus?.result?.code || '');
    const resultDescription = String(rawStatus?.result?.description || '');
    const approved = isDatafastApproved(resultCode);
    const pending = isDatafastPending(resultCode);
    let alreadyApplied = Boolean(transaction.planAppliedAt);
    let planWindow: Awaited<ReturnType<typeof applyDatafastPlan>> | null = null;

    if (approved && !alreadyApplied) {
      // Reclamo atómico: si llegan dos confirmaciones a la vez, solo una extiende el plan.
      const claimed = await adminDb.runTransaction(async (tx) => {
        const fresh = await tx.get(transactionRef);
        if (fresh.data()?.planAppliedAt || fresh.data()?.planApplyingAt) return false;
        tx.update(transactionRef, { planApplyingAt: admin.firestore.FieldValue.serverTimestamp() });
        return true;
      });
      if (claimed) {
        planWindow = await applyDatafastPlan(transaction);
      } else {
        alreadyApplied = true;
      }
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

    if (approved && !alreadyApplied && planWindow) {
      // Factura propia de ContabFlow por este cobro (queda en borrador para emitirla).
      await createSubscriptionInvoiceDraftSafely({
        source: 'datafast',
        paymentId: transactionId,
        customerCompanyId: companyId,
        customerUserId: String(transaction.userId || uid),
        plan: normalizeBillingPlan(transaction.requestedPlan),
        amount: Number(rawStatus.amount || transaction.amount || 0),
        medio: medioFromDatafast(rawStatus.paymentBrand),
        periodStart: planWindow.periodStart,
        periodEnd: planWindow.expiresAt,
        reference: rawStatus.resultDetails?.AuthCode || rawStatus.id || null,
      });
    }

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
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const credentialError = isDatafastCredentialError(error);
    return NextResponse.json(
      {
        error: safeErrorMessage(error, 'No se pudo consultar el pago Datafast.'),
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
