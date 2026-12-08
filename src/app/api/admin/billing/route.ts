import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import {
  AUTHORIZED_BANK_ACCOUNTS,
  AuthorizedBankAccount,
  BILLING_PLANS,
  normalizeBillingPlan,
} from '@/lib/billing';
import { applyBillingPlanToUserAndCompanies } from '@/lib/billing-admin';
import { createSubscriptionInvoiceDraftSafely, medioFromManualPayment } from '@/lib/platform-billing';

async function requireAdmin(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);
  const user = await adminAuth.getUser(decoded.uid);
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
  const profile = (userSnap.data() || {}) as Record<string, any>;

  if (
    profile.adminPanelAccess === true ||
    profile.isAdmin === true ||
    profile.isSuperAdmin === true
  ) {
    return {
      uid: decoded.uid,
      email: user.email || '',
      profile,
    };
  }

  if (!isAdminPanelUser(user)) {
    const activeCompanyId = String(profile.activeCompanyId || '').trim();

    if (activeCompanyId) {
      const membershipSnap = await adminDb
        .collection('companies')
        .doc(activeCompanyId)
        .collection('users')
        .doc(decoded.uid)
        .get();

      const membership = (membershipSnap.data() || {}) as Record<string, any>;
      const membershipRole = String(membership.role || '').toLowerCase();

      if (membershipSnap.exists && ['owner', 'admin'].includes(membershipRole)) {
        return {
          uid: decoded.uid,
          email: user.email || '',
          profile,
        };
      }
    }

    const error = new Error('No tienes acceso al panel administrativo.');
    (error as Error & { status?: number }).status = 403;
    throw error;
  }

  return {
    uid: decoded.uid,
    email: user.email || '',
    profile,
  };
}

async function createBillingAuditEntry(data: Record<string, unknown>) {
  await adminDb.collection('billing_audit_log').add({
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

async function loadAuthorizedBankAccounts() {
  const snapshot = await adminDb
    .collection('billing_bank_accounts')
    .orderBy('bank')
    .get();

  if (!snapshot.empty) {
    return snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    })) as Array<AuthorizedBankAccount & { id: string }>;
  }

  const batch = adminDb.batch();
  const seeded = AUTHORIZED_BANK_ACCOUNTS.map((account) => {
    const ref = adminDb.collection('billing_bank_accounts').doc();
    batch.set(ref, {
      ...account,
      isActive: account.isActive ?? true,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { id: ref.id, ...account, isActive: account.isActive ?? true };
  });
  await batch.commit();

  return seeded;
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);

    const [manualRequests, stripeTransactions, bankMovements, billingAuditLog, bankAccounts] = await Promise.all([
      adminDb
        .collection('billing_manual_requests')
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get(),
      adminDb
        .collection('billing_transactions')
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get(),
      adminDb
        .collection('billing_bank_movements')
        .orderBy('transactionDate', 'desc')
        .limit(100)
        .get(),
      adminDb
        .collection('billing_audit_log')
        .orderBy('createdAt', 'desc')
        .limit(200)
        .get(),
      loadAuthorizedBankAccounts(),
    ]);

    return NextResponse.json({
      manualRequests: manualRequests.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      stripeTransactions: stripeTransactions.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      bankMovements: bankMovements.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      billingAuditLog: billingAuditLog.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      bankAccounts,
      plans: BILLING_PLANS,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el panel administrativo.') },
      { status: error.status || 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminUser = await requireAdmin(request);
    const body = await request.json();

    if (!Array.isArray(body.movements) || body.movements.length === 0) {
      return NextResponse.json({ error: 'No se enviaron movimientos bancarios.' }, { status: 400 });
    }

    const batch = adminDb.batch();
    body.movements.forEach((movement: any) => {
      const ref = adminDb.collection('billing_bank_movements').doc();
      batch.set(ref, {
        bankName: String(movement.bankName || '').trim(),
        accountNumber: String(movement.accountNumber || '').trim(),
        transactionDate: String(movement.transactionDate || '').trim(),
        referenceNumber: String(movement.referenceNumber || '').trim(),
        description: String(movement.description || '').trim(),
        amount: Number(movement.amount || 0),
        currency: String(movement.currency || 'USD').trim().toUpperCase(),
        matchedRequestId: null,
        matchedBy: null,
        uploadedBy: adminUser.email,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });
    await batch.commit();

    await createBillingAuditEntry({
      category: 'BANK_RECONCILIATION',
      action: 'BANK_STATEMENT_IMPORTED',
      actorEmail: adminUser.email,
      movementsCount: body.movements.length,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar los movimientos bancarios.') },
      { status: error.status || 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const adminUser = await requireAdmin(request);
    const body = await request.json();
    const requestId = String(body.requestId || '').trim();
    const action = String(body.action || '').trim().toUpperCase();

    if (!requestId || !action) {
      return NextResponse.json({ error: 'requestId y action son obligatorios.' }, { status: 400 });
    }

    const manualRequestRef = adminDb.collection('billing_manual_requests').doc(requestId);
    const manualRequestSnap = await manualRequestRef.get();

    if (!manualRequestSnap.exists) {
      return NextResponse.json({ error: 'La solicitud no existe.' }, { status: 404 });
    }

    const manualRequest = manualRequestSnap.data() as Record<string, any>;
    const previousStatus = String(manualRequest.status || 'PENDING_REVIEW');
    const adminNotes = body.adminNotes || manualRequest.adminNotes || null;
    const matchedBankMovementId =
      body.matchedBankMovementId || manualRequest.matchedBankMovementId || null;

    if (action === 'APPROVE') {
      const requestedPlan = normalizeBillingPlan(manualRequest.requestedPlan);
      const planWindow = await applyBillingPlanToUserAndCompanies({
        userId: String(manualRequest.userId),
        requestedPlan,
        subscriptionStatus: 'active',
        billingSource: 'manual',
        targetCompanyId: manualRequest.companyId ? String(manualRequest.companyId) : null,
      });

      await manualRequestRef.set(
        {
          status: 'APPROVED',
          matchedBankMovementId,
          approvedBy: adminUser.email,
          approvedAt: admin.firestore.FieldValue.serverTimestamp(),
          adminNotes,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      if (matchedBankMovementId) {
        await adminDb.collection('billing_bank_movements').doc(String(matchedBankMovementId)).set(
          {
            matchedRequestId: requestId,
            matchedBy: adminUser.email,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      // Factura propia de ContabFlow por este cobro (queda en borrador para emitirla).
      const facturaSuscripcion = await createSubscriptionInvoiceDraftSafely({
        source: 'manual',
        paymentId: requestId,
        customerCompanyId: String(manualRequest.companyId || ''),
        customerUserId: manualRequest.userId ? String(manualRequest.userId) : null,
        plan: requestedPlan,
        amount: Number(manualRequest.amount || manualRequest.requestedPlanPrice || 0),
        medio: medioFromManualPayment(),
        periodStart: planWindow.activatedAt,
        periodEnd: planWindow.expiresAt,
        reference: manualRequest.referenceNumber ? String(manualRequest.referenceNumber) : null,
      });

      await createBillingAuditEntry({
        category: 'MANUAL_REQUEST',
        action: 'APPROVED',
        actorEmail: adminUser.email,
        requestId,
        companyId: manualRequest.companyId || null,
        companyName: manualRequest.companyName || null,
        userId: manualRequest.userId || null,
        userEmail: manualRequest.userEmail || null,
        previousStatus,
        nextStatus: 'APPROVED',
        requestedPlan,
        matchedBankMovementId,
        adminNotes,
        planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
        planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
      });

      return NextResponse.json({ success: true, facturaSuscripcion });
    }

    if (action === 'OBSERVE') {
      const nextAdminNotes = body.adminNotes || 'Solicitud observada por administración.';

      await manualRequestRef.set(
        {
          status: 'OBSERVED',
          adminNotes: nextAdminNotes,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      await createBillingAuditEntry({
        category: 'MANUAL_REQUEST',
        action: 'OBSERVED',
        actorEmail: adminUser.email,
        requestId,
        companyId: manualRequest.companyId || null,
        userId: manualRequest.userId || null,
        previousStatus,
        nextStatus: 'OBSERVED',
        adminNotes: nextAdminNotes,
      });

      return NextResponse.json({ success: true });
    }

    if (action === 'REJECT') {
      const nextRejectionReason =
        body.rejectionReason || 'Solicitud rechazada por administración.';

      await manualRequestRef.set(
        {
          status: 'REJECTED',
          rejectionReason: nextRejectionReason,
          adminNotes: body.adminNotes || null,
          rejectedBy: adminUser.email,
          rejectedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      await createBillingAuditEntry({
        category: 'MANUAL_REQUEST',
        action: 'REJECTED',
        actorEmail: adminUser.email,
        requestId,
        companyId: manualRequest.companyId || null,
        userId: manualRequest.userId || null,
        previousStatus,
        nextStatus: 'REJECTED',
        rejectionReason: nextRejectionReason,
        adminNotes: body.adminNotes || null,
      });

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Acción no soportada.' }, { status: 400 });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo procesar la solicitud.') },
      { status: error.status || 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const adminUser = await requireAdmin(request);
    const body = await request.json();

    const bankId = String(body.bankId || '').trim();
    const bank = String(body.bank || '').trim();
    const accountNumber = String(body.accountNumber || '').trim();
    const beneficiary = String(body.beneficiary || '').trim();
    const accountType = String(body.accountType || '').trim();
    const isActive = body.isActive !== false;

    if (!bank || !accountNumber || !beneficiary || !accountType) {
      return NextResponse.json(
        { error: 'Banco, número de cuenta, beneficiario y tipo de cuenta son obligatorios.' },
        { status: 400 }
      );
    }

    const normalizedBank = bank.trim().toLowerCase();
    const normalizedAccountNumber = accountNumber.replace(/\s+/g, '').trim();
    const existingSnapshot = await adminDb
      .collection('billing_bank_accounts')
      .get();

    const duplicate = existingSnapshot.docs.find((doc) => {
      if (doc.id === bankId) return false;

      const data = doc.data() as Record<string, any>;
      const existingBank = String(
        data.normalizedBank || data.bank || ''
      )
        .trim()
        .toLowerCase();
      const existingAccount = String(
        data.normalizedAccountNumber || data.accountNumber || ''
      )
        .replace(/\s+/g, '')
        .trim();

      return existingBank === normalizedBank && existingAccount === normalizedAccountNumber;
    });
    if (duplicate) {
      return NextResponse.json(
        { error: 'Ya existe una cuenta bancaria registrada con ese banco y número de cuenta.' },
        { status: 409 }
      );
    }

    const ref = bankId
      ? adminDb.collection('billing_bank_accounts').doc(bankId)
      : adminDb.collection('billing_bank_accounts').doc();

    await ref.set(
      {
        bank,
        accountNumber,
        normalizedBank,
        normalizedAccountNumber,
        beneficiary,
        accountType,
        isActive,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(bankId
          ? {}
          : {
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            }),
      },
      { merge: true }
    );

    await createBillingAuditEntry({
      category: 'BANK_ACCOUNT',
      action: bankId ? 'UPDATED' : 'CREATED',
      actorEmail: adminUser.email,
      bankAccountId: ref.id,
      bank,
      accountNumber,
      beneficiary,
      accountType,
      isActive,
    });

    return NextResponse.json({ success: true, bankAccountId: ref.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar la cuenta bancaria.') },
      { status: error.status || 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const adminUser = await requireAdmin(request);
    const bankId = String(request.nextUrl.searchParams.get('bankId') || '').trim();

    if (!bankId) {
      return NextResponse.json({ error: 'bankId es obligatorio.' }, { status: 400 });
    }

    await adminDb.collection('billing_bank_accounts').doc(bankId).set(
      {
        isActive: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await createBillingAuditEntry({
      category: 'BANK_ACCOUNT',
      action: 'DEACTIVATED',
      actorEmail: adminUser.email,
      bankAccountId: bankId,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo desactivar la cuenta bancaria.') },
      { status: error.status || 500 }
    );
  }
}

