import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const normalizePlan = (plan: unknown) => {
  const value = normalize(String(plan || 'trial').trim());
  if (['basic', 'basico'].includes(value)) return 'basic';
  if (['pro', 'profesional'].includes(value)) return 'pro';
  if (['enterprise', 'empresarial'].includes(value)) return 'enterprise';
  return 'trial';
};

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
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
    throw new Error('Tu rol no permite registrar pagos a proveedores.');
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
    throw new Error('La suscripcion actual no permite registrar pagos.');
  }

  if ((planRank[plan] ?? 0) < planRank.basic) {
    throw new Error('Cuentas por Pagar requiere como minimo el plan Basico.');
  }
}

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + numberValue(line.debe),
      haber: sum.haber + numberValue(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.001) {
    throw new Error('El asiento del pago esta descuadrado.');
  }

  return totals;
}

async function findAccount(
  companyId: string,
  matcher: (account: AccountData) => boolean,
  fallbackType?: string
) {
  const snap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('chart_of_accounts')
    .get();

  const accounts: AccountData[] = snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) }))
    .filter((account) => account.isActive !== false && account.acceptsEntries !== false);

  const direct = accounts.find(matcher);
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => account.type === fallbackType) ?? null;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const compraId = String(body.compraId || '').trim();
    const amount = numberValue(body.amount);
    const date = String(body.date || '').trim();
    const method = String(body.method || '').trim();
    const reference = String(body.reference || '').trim();

    if (!companyId || !compraId || !date || amount <= 0) {
      return NextResponse.json(
        { error: 'companyId, compraId, fecha y monto son obligatorios.' },
        { status: 400 }
      );
    }

    await requireMember(companyId, decoded.uid);
    await requireActiveBasicPlan(companyId);

    const compraRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('compras')
      .doc(compraId);
    const compraSnap = await compraRef.get();

    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'La compra no existe.' }, { status: 404 });
    }

    const compra = compraSnap.data() || {};
    const estado = normalize(String(compra.estado || ''));
    if (estado.includes('anulad')) {
      return NextResponse.json({ error: 'No se puede pagar una compra anulada.' }, { status: 400 });
    }

    const saldoPendiente =
      compra.saldoPendiente != null
        ? Math.max(numberValue(compra.saldoPendiente), 0)
        : Math.max(numberValue(compra.total) - numberValue(compra.pagosTotal), 0);

    if (amount > saldoPendiente) {
      return NextResponse.json(
        { error: 'El pago no puede superar el saldo pendiente.' },
        { status: 400 }
      );
    }

    const accountsPayable = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('cuentas por pagar') || name.includes('proveedores');
      },
      'LIABILITY'
    );
    const cashAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('caja') || name.includes('efectivo');
      },
      'ASSET'
    );
    const bankAccount = await findAccount(
      companyId,
      (account) => normalize(String(account.name || '')).includes('banco'),
      'ASSET'
    );
    const paymentAccount = method === 'efectivo' ? cashAccount : bankAccount;

    if (!accountsPayable || !paymentAccount) {
      return NextResponse.json(
        { error: 'Faltan cuentas contables para Cuentas por Pagar o la forma de pago.' },
        { status: 400 }
      );
    }

    const lines = [
      {
        accountId: accountsPayable.id,
        accountCode: accountsPayable.code,
        accountName: accountsPayable.name,
        debe: amount,
        haber: 0,
      },
      {
        accountId: paymentAccount.id,
        accountCode: paymentAccount.code,
        accountName: paymentAccount.name,
        debe: 0,
        haber: amount,
      },
    ];
    const totals = validateEntry(lines);

    const entryRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('journal_entries')
      .doc();
    const paymentRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('payments_payable')
      .doc();
    const auditRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('auditoria')
      .doc();

    const nextPaid = numberValue(compra.pagosTotal) + amount;
    const nextBalance = Math.max(numberValue(compra.total) - nextPaid, 0);

    await adminDb.runTransaction(async (tx) => {
      tx.set(entryRef, {
        companyId,
        date,
        description: `Pago a proveedor ${compra.proveedorNombre || ''}${compra.numeroDocumento ? ` factura ${compra.numeroDocumento}` : ''}`,
        status: 'POSTED',
        reference: {
          module: 'accounts_payable_payment',
          operationId: compraId,
        },
        totals,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const line of lines) {
        const lineRef = adminDb
          .collection('companies')
          .doc(companyId)
          .collection('journal_lines')
          .doc();
        tx.set(lineRef, {
          entryId: entryRef.id,
          ...line,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(paymentRef, {
        companyId,
        compraId,
        proveedorId: compra.proveedorId || '',
        proveedorNombre: compra.proveedorNombre || '',
        numeroDocumento: compra.numeroDocumento || null,
        amount,
        date,
        method,
        reference: reference || null,
        journalEntryId: entryRef.id,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.update(compraRef, {
        pagosTotal: nextPaid,
        saldoPendiente: nextBalance,
        estado: nextBalance <= 0.01 ? 'Pagada' : 'Pendiente',
        lastPaymentAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'PAGAR',
        module: 'Cuentas por Pagar',
        description: `Registro pago de ${amount.toFixed(2)} a ${compra.proveedorNombre || 'proveedor'} con asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      paymentId: paymentRef.id,
      entryId: entryRef.id,
      pagosTotal: nextPaid,
      saldoPendiente: nextBalance,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo registrar el pago.' },
      { status: 500 }
    );
  }
}
