import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { purchaseBalanceCents } from '@/lib/withholding';

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type PaymentMethod = 'efectivo' | 'transferencia' | 'tarjeta_debito' | 'tarjeta_credito' | 'duna_pichincha';

type PaymentLineInput = {
  method: PaymentMethod;
  amount: number;
  reference?: string | null;
};

const validPaymentMethods = new Set<PaymentMethod>([
  'efectivo',
  'transferencia',
  'tarjeta_debito',
  'tarjeta_credito',
  'duna_pichincha',
]);

const paymentMethodLabel: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo / caja',
  transferencia: 'Transferencia / banco',
  tarjeta_debito: 'Tarjeta de débito',
  tarjeta_credito: 'Tarjeta de crédito',
  duna_pichincha: 'Duna Banco Pichincha',
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + numberValue(line.debe),
      haber: sum.haber + numberValue(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.001) {
    throw new Error('El asiento del pago está descuadrado.');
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
    await requireActiveSession(request, decoded.uid);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const compraId = String(body.compraId || '').trim();
    const date = String(body.date || '').trim();
    const rawPayments = Array.isArray(body.payments) ? body.payments : [];
    const legacyMethod = String(body.method || '').trim() as PaymentMethod;
    const legacyAmount = numberValue(body.amount);
    const legacyReference = String(body.reference || '').trim();
    const payments: PaymentLineInput[] = (rawPayments.length > 0
      ? rawPayments
      : legacyAmount > 0
        ? [{ method: legacyMethod || 'transferencia', amount: legacyAmount, reference: legacyReference }]
        : []
    )
      .map((payment: any) => ({
        method: String(payment.method || '').trim() as PaymentMethod,
        amount: roundMoney(payment.amount),
        reference: String(payment.reference || '').trim() || null,
      }))
      .filter((payment: PaymentLineInput) => payment.amount > 0);
    const amount = roundMoney(payments.reduce((sum, payment) => sum + payment.amount, 0));

    if (!companyId || !compraId || !date || amount <= 0) {
      return NextResponse.json(
        { error: 'companyId, compraId, fecha y monto son obligatorios.' },
        { status: 400 }
      );
    }

    if (payments.length === 0 || payments.some((payment) => !validPaymentMethods.has(payment.method))) {
      return NextResponse.json(
        { error: 'Agrega formas de pago válidas con monto mayor a cero.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite registrar pagos a proveedores.');
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Pagar', 'registrar pagos');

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
        : purchaseBalanceCents(compra) / 100;

    if (amount - saldoPendiente > 0.01) {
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

    const needsCash = payments.some((payment) => payment.method === 'efectivo');
    const needsBank = payments.some((payment) => payment.method !== 'efectivo');

    if (!accountsPayable || (needsCash && !cashAccount) || (needsBank && !bankAccount)) {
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
      ...payments.map((payment) => {
        const paymentAccount = payment.method === 'efectivo' ? cashAccount! : bankAccount!;
        return {
          accountId: paymentAccount.id,
          accountCode: paymentAccount.code,
          accountName: paymentAccount.name,
          debe: 0,
          haber: payment.amount,
          detalle: paymentMethodLabel[payment.method],
        };
      }),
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

    const nextPaid = roundMoney(numberValue(compra.pagosTotal) + amount);
    // El saldo descuenta también la retención autorizada.
    const nextBalance = purchaseBalanceCents({ ...compra, pagosTotal: nextPaid }) / 100;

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
        method: payments.length === 1 ? payments[0].method : 'combinado',
        reference: payments.map((payment) => payment.reference).filter(Boolean).join(' | ') || null,
        paymentBreakdown: payments.map((payment) => ({
          method: payment.method,
          methodLabel: paymentMethodLabel[payment.method],
          amount: payment.amount,
          reference: payment.reference || null,
        })),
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
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar el pago.') },
      { status: 500 }
    );
  }
}
