import { NextRequest, NextResponse } from 'next/server';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelEmail } from '@/lib/admin-access';
import { BILLING_PLANS, computePlanWindow, normalizeBillingPlan } from '@/lib/billing';

async function requireAdmin(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);
  const user = await adminAuth.getUser(decoded.uid);

  if (!isAdminPanelEmail(user.email)) {
    const error = new Error('No tienes acceso al panel administrativo.');
    (error as Error & { status?: number }).status = 403;
    throw error;
  }

  return {
    uid: decoded.uid,
    email: user.email || '',
  };
}

async function createBillingAuditEntry(data: Record<string, unknown>) {
  await adminDb.collection('billing_audit_log').add({
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

async function applyPlanToUserAndCompanies(
  userId: string,
  requestedPlan: ReturnType<typeof normalizeBillingPlan>,
  subscriptionStatus: string,
  billingSource: string
) {
  const planWindow = computePlanWindow(requestedPlan);
  const updatePayload = {
    plan: requestedPlan,
    subscriptionStatus,
    billingSource,
    planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
    planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
    planDurationDays: planWindow.validityDays,
    updatedAt: new Date().toISOString(),
  };

  await adminDb.collection('users').doc(userId).set(updatePayload, { merge: true });

  const companiesQuery = await adminDb
    .collection('companies')
    .where('ownerId', '==', userId)
    .get();

  if (!companiesQuery.empty) {
    const batch = adminDb.batch();
    companiesQuery.docs.forEach((companyDoc) => {
      batch.set(companyDoc.ref, updatePayload, { merge: true });
    });
    await batch.commit();
  }

  return planWindow;
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);

    const [manualRequests, stripeTransactions, bankMovements, billingAuditLog] = await Promise.all([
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
    ]);

    return NextResponse.json({
      manualRequests: manualRequests.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      stripeTransactions: stripeTransactions.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      bankMovements: bankMovements.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      billingAuditLog: billingAuditLog.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      plans: BILLING_PLANS,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo cargar el panel administrativo.' },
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
    return NextResponse.json(
      { error: error.message || 'No se pudieron cargar los movimientos bancarios.' },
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
      const planWindow = await applyPlanToUserAndCompanies(
        String(manualRequest.userId),
        requestedPlan,
        'active',
        'manual'
      );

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

      return NextResponse.json({ success: true });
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
    return NextResponse.json(
      { error: error.message || 'No se pudo procesar la solicitud.' },
      { status: error.status || 500 }
    );
  }
}
