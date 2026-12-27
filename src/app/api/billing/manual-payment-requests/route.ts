import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { MANUAL_PAYMENT_SLA_HORAS_HABILES, notifyManualPaymentRequest } from '@/lib/manual-payment-notice';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  AUTHORIZED_BANK_ACCOUNTS,
  AuthorizedBankAccount,
  BILLING_PLANS,
  computePlanWindow,
  getAuthorizedBankAccount,
  isBillingPaymentMethod,
  isBillingPlan,
  isUpgradePath,
  normalizeBillingPlan,
  downgradeExcess,
} from '@/lib/billing';
import { getCompanySeats, PLAN_USER_LIMITS } from '@/lib/plan-limits';
import { PLAN_CATALOG } from '@/lib/plan-matrix';

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);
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

  return membershipSnap.exists;
}

async function loadAuthorizedBankAccounts() {
  try {
    const snapshot = await adminDb
      .collection('billing_bank_accounts')
      .where('isActive', '==', true)
      .orderBy('bank')
      .get();

    if (!snapshot.empty) {
      return snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      })) as (AuthorizedBankAccount & { id: string })[];
    }
  } catch {
    // fallback below
  }

  return AUTHORIZED_BANK_ACCOUNTS.map((account, index) => ({
    id: `default-${index + 1}`,
    ...account,
  }));
}

async function createBillingAuditEntry(data: Record<string, unknown>) {
  await adminDb.collection('billing_audit_log').add({
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function GET(request: NextRequest) {
  try {
    const { uid, profile } = await requireUser(request);
    const companyId = request.nextUrl.searchParams.get('companyId') || profile.activeCompanyId;

    if (!companyId) {
      return NextResponse.json({ error: 'No hay empresa activa.' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa.' }, { status: 403 });
    }

    const bankAccounts = await loadAuthorizedBankAccounts();
    let requests: Array<Record<string, any>> = [];

    try {
      const snapshot = await adminDb
        .collection('billing_manual_requests')
        .where('companyId', '==', companyId)
        .orderBy('createdAt', 'desc')
        .limit(30)
        .get();

      requests = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    } catch {
      requests = [];
    }

    return NextResponse.json({
      requests,
      bankAccounts,
      plans: BILLING_PLANS,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las solicitudes.') },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { uid, profile } = await requireUser(request);
    const body = await request.json();

    const companyId = String(body.companyId || profile.activeCompanyId || '').trim();
    const requestedPlan = normalizeBillingPlan(body.requestedPlan);
    const currentPlan = normalizeBillingPlan(body.currentPlan || profile.plan);
    const paymentMethod = String(body.paymentMethod || '').trim().toUpperCase();
    const bankName = String(body.bankName || '').trim();
    const destinationAccount = String(body.destinationAccount || '').trim();
    const amount = Number(body.amount || 0);
    const paymentDate = String(body.paymentDate || '').trim();
    const referenceNumber = String(body.referenceNumber || '').trim();
    const payerName = String(body.payerName || '').trim();
    const payerDocument = String(body.payerDocument || '').trim();
    const notes = String(body.notes || '').trim();
    const proofUrl = String(body.proofUrl || '').trim();
    const proofStoragePath = String(body.proofStoragePath || '').trim();

    if (!companyId) {
      return NextResponse.json({ error: 'No hay empresa activa.' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa.' }, { status: 403 });
    }

    if (!isBillingPlan(requestedPlan)) {
      return NextResponse.json({ error: 'Plan solicitado inválido.' }, { status: 400 });
    }

    if (!isBillingPaymentMethod(paymentMethod)) {
      return NextResponse.json({ error: 'Método de pago inválido.' }, { status: 400 });
    }

    if (!bankName || !destinationAccount || !paymentDate || !referenceNumber || !payerName) {
      return NextResponse.json(
        { error: 'Banco, cuenta destino, fecha, referencia y depositante son obligatorios.' },
        { status: 400 }
      );
    }

    // M-19: bajar de plan con excedente se bloquea con el detalle, nadie
    // pierde acceso de golpe.
    const ordenPlan = ['trial', 'basic', 'pro', 'enterprise'];
    if (ordenPlan.indexOf(requestedPlan) < ordenPlan.indexOf(currentPlan)) {
      const seats = await getCompanySeats(companyId);
      const exceso = downgradeExcess({
        planDestino: requestedPlan,
        usuariosActuales: seats.used,
        limiteUsuariosDestino: PLAN_USER_LIMITS[requestedPlan],
        empresasActuales: Array.isArray(profile.companyIds) ? profile.companyIds.length : 1,
        limiteEmpresasDestino: PLAN_CATALOG[requestedPlan].companyLimit,
      });
      if (exceso.bloqueado) {
        return NextResponse.json(
          {
            error: `Para bajar a ${BILLING_PLANS[requestedPlan].name} primero ajusta el excedente: ${exceso.usuariosExcedentes} usuario(s) y ${exceso.empresasExcedentes} empresa(s) sobre el cupo. Nadie pierde acceso mientras tanto.`,
          },
          { status: 409 }
        );
      }
    }

    if (!isUpgradePath(currentPlan, requestedPlan)) {
      return NextResponse.json(
        { error: 'La solicitud no representa una mejora válida del plan actual.' },
        { status: 400 }
      );
    }

    const bankAccounts = await loadAuthorizedBankAccounts();
    const authorizedAccount = getAuthorizedBankAccount(bankName, bankAccounts);
    if (!authorizedAccount || authorizedAccount.accountNumber !== destinationAccount) {
      return NextResponse.json(
        { error: 'La cuenta bancaria destino no corresponde a una cuenta autorizada.' },
        { status: 400 }
      );
    }

    const expectedAmount = BILLING_PLANS[requestedPlan].monthlyPrice;
    if (amount <= 0) {
      return NextResponse.json({ error: 'El monto reportado debe ser mayor a cero.' }, { status: 400 });
    }

    const companySnap = await adminDb.collection('companies').doc(companyId).get();
    const company = companySnap.data() || {};

    const duplicateReference = await adminDb
      .collection('billing_manual_requests')
      .where('companyId', '==', companyId)
      .where('referenceNumber', '==', referenceNumber)
      .limit(1)
      .get();

    if (!duplicateReference.empty) {
      return NextResponse.json(
        { error: 'La referencia ya fue reportada previamente.' },
        { status: 409 }
      );
    }

    const requestRef = await adminDb.collection('billing_manual_requests').add({
      companyId,
      companyName: company.name || 'Empresa',
      userId: uid,
      userEmail: profile.email || '',
      currentPlan,
      requestedPlan,
      requestedPlanName: BILLING_PLANS[requestedPlan].name,
      requestedPlanPrice: expectedAmount,
      requestedValidityDays: BILLING_PLANS[requestedPlan].validityDays,
      paymentMethod,
      bankName,
      destinationAccount,
      amount,
      currency: 'USD',
      paymentDate,
      referenceNumber,
      payerName,
      payerDocument: payerDocument || null,
      notes: notes || null,
      proofUrl: proofUrl || null,
      proofStoragePath: proofStoragePath || null,
      status: 'PENDING_REVIEW',
      matchedBankMovementId: null,
      matchedStripeTransactionId: null,
      adminNotes: null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await createBillingAuditEntry({
      category: 'MANUAL_REQUEST',
      action: 'CREATED',
      actorEmail: profile.email || '',
      requestId: requestRef.id,
      companyId,
      companyName: company.name || 'Empresa',
      userId: uid,
      userEmail: profile.email || '',
      currentPlan,
      requestedPlan,
      paymentMethod,
      amount,
      paymentDate,
      referenceNumber,
      bankAccountId: (authorizedAccount as any).id || null,
      bankName,
      destinationAccount,
      beneficiary: authorizedAccount.beneficiary || null,
      accountType: authorizedAccount.accountType || null,
    });

    // M-18: avisar al equipo para que la aprobación no dependa de que
    // alguien entre a mirar. Si el correo falla, la solicitud ya quedó
    // registrada y visible en la app interna.
    await notifyManualPaymentRequest({
      empresa: String(company.name || 'Empresa'),
      correoCliente: String(profile.email || ''),
      plan: BILLING_PLANS[requestedPlan].name,
      monto: Number(amount) || 0,
      metodo: String(paymentMethod),
      banco: String(bankName || ''),
      referencia: String(referenceNumber),
      fechaPago: String(paymentDate),
    }).catch((error) => {
      console.error('No se pudo avisar al equipo del pago manual:', error);
    });

    const planWindow = computePlanWindow(requestedPlan);

    return NextResponse.json({
      success: true,
      requestId: requestRef.id,
      expectedAmount,
      requestedPlan,
      projectedExpiresAt: planWindow.expiresAt.toISOString(),
      slaHorasHabiles: MANUAL_PAYMENT_SLA_HORAS_HABILES,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar la solicitud de pago.') },
      { status: 500 }
    );
  }
}
