import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ paymentId: string }> };

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;
const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const normalizePlan = (plan: unknown) => {
  const value = String(plan || 'trial')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (['basic', 'basico'].includes(value)) return 'basic';
  if (['pro', 'profesional'].includes(value)) return 'pro';
  if (['enterprise', 'empresarial'].includes(value)) return 'enterprise';
  return 'trial';
};

async function requireMember(companyId: string, uid: string) {
  const memberSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  if (!memberSnap.exists) {
    throw new Error('No tienes acceso a esta empresa.');
  }

  const role = String(memberSnap.data()?.role || '').toLowerCase();
  if (!['owner', 'admin', 'accountant', 'contador'].includes(role)) {
    throw new Error('Tu rol no permite reversar pagos a proveedores.');
  }
}

async function requireActiveBasicPlan(companyId: string) {
  const companySnap = await adminDb.collection('companies').doc(companyId).get();
  if (!companySnap.exists) {
    throw new Error('La empresa no existe.');
  }

  const company = companySnap.data() || {};
  const status = String(company.status || 'active').toLowerCase();
  const subscriptionStatus = String(company.subscriptionStatus || 'active').toLowerCase();
  const plan = normalizePlan(company.plan);
  const planRank: Record<string, number> = { trial: 0, basic: 1, pro: 2, enterprise: 3 };

  if (status !== 'active') {
    throw new Error('La empresa activa esta suspendida o inactiva.');
  }

  if (!['active', 'trialing'].includes(subscriptionStatus)) {
    throw new Error('La suscripcion actual no permite reversar pagos.');
  }

  if ((planRank[plan] ?? 0) < planRank.basic) {
    throw new Error('Cuentas por Pagar requiere como minimo el plan Basico.');
  }
}

function validateTotals(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + numberValue(line.debe),
      haber: sum.haber + numberValue(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.001) {
    throw new Error('El asiento de reverso del pago esta descuadrado.');
  }

  return totals;
}

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const { paymentId } = await params;
    const { companyId } = await request.json();
    const cleanCompanyId = String(companyId || '').trim();

    if (!cleanCompanyId || !paymentId) {
      return NextResponse.json({ error: 'companyId y paymentId son obligatorios.' }, { status: 400 });
    }

    await requireMember(cleanCompanyId, decoded.uid);
    await requireActiveBasicPlan(cleanCompanyId);

    const companyRef = adminDb.collection('companies').doc(cleanCompanyId);
    const paymentRef = companyRef.collection('payments_payable').doc(paymentId);
    const paymentSnap = await paymentRef.get();

    if (!paymentSnap.exists) {
      return NextResponse.json({ error: 'El pago no existe.' }, { status: 404 });
    }

    const payment = paymentSnap.data() || {};
    if (payment.status === 'reversed') {
      return NextResponse.json({ error: 'Este pago ya fue reversado.' }, { status: 400 });
    }

    const compraId = String(payment.compraId || '').trim();
    const journalEntryId = String(payment.journalEntryId || '').trim();
    const amount = roundMoney(payment.amount);

    if (!compraId || !journalEntryId || toCents(amount) <= 0) {
      return NextResponse.json({ error: 'El pago no tiene compra, asiento o monto valido.' }, { status: 400 });
    }

    const compraRef = companyRef.collection('compras').doc(compraId);
    const compraSnap = await compraRef.get();
    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'La compra vinculada no existe.' }, { status: 404 });
    }

    const linesSnap = await companyRef
      .collection('journal_lines')
      .where('entryId', '==', journalEntryId)
      .get();

    if (linesSnap.empty) {
      return NextResponse.json({ error: 'No se encontraron lineas del asiento original.' }, { status: 400 });
    }

    const reversalLines = linesSnap.docs.map((lineDoc) => {
      const line = lineDoc.data();
      return {
        accountId: line.accountId || '',
        accountCode: line.accountCode || '',
        accountName: line.accountName || '',
        debe: roundMoney(line.haber),
        haber: roundMoney(line.debe),
      };
    });
    const totals = validateTotals(reversalLines);

    const compra = compraSnap.data() || {};
    const currentPaid = roundMoney(compra.pagosTotal);
    const nextPaid = Math.max(fromCents(toCents(currentPaid) - toCents(amount)), 0);
    const nextBalance = Math.max(fromCents(toCents(compra.total) - toCents(nextPaid)), 0);

    const entryRef = companyRef.collection('journal_entries').doc();
    const auditRef = companyRef.collection('auditoria').doc();

    await adminDb.runTransaction(async (tx) => {
      tx.set(entryRef, {
        companyId: cleanCompanyId,
        date: new Date().toISOString().slice(0, 10),
        description: `Reverso de pago a proveedor ${payment.proveedorNombre || ''}${payment.numeroDocumento ? ` factura ${payment.numeroDocumento}` : ''}`,
        status: 'POSTED',
        reference: {
          module: 'accounts_payable_payment_reversal',
          operationId: paymentId,
          sourceEntryId: journalEntryId,
        },
        totals,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const line of reversalLines) {
        tx.set(companyRef.collection('journal_lines').doc(), {
          entryId: entryRef.id,
          ...line,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      tx.update(paymentRef, {
        status: 'reversed',
        reversalJournalEntryId: entryRef.id,
        reversedBy: decoded.uid,
        reversedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(compraRef, {
        pagosTotal: nextPaid,
        saldoPendiente: nextBalance,
        estado: nextBalance <= 0.01 ? 'Pagada' : 'Pendiente',
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'REVERSAR',
        module: 'Cuentas por Pagar',
        description: `Reverso pago de ${amount.toFixed(2)} a ${payment.proveedorNombre || 'proveedor'} con asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      paymentId,
      reversalEntryId: entryRef.id,
      pagosTotal: nextPaid,
      saldoPendiente: nextBalance,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo reversar el pago.' },
      { status: 500 }
    );
  }
}
