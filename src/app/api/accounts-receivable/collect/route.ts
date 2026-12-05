import { NextRequest, NextResponse } from 'next/server';
import { invoiceHasReceivable } from '@/lib/invoice-status';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;
const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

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

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + numberValue(line.debe),
      haber: sum.haber + numberValue(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.001) {
    throw new Error('El asiento del cobro esta descuadrado.');
  }

  return totals;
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
    const facturaId = String(body.facturaId || '').trim();
    const amount = roundMoney(body.amount);
    const date = String(body.date || '').trim();
    const method = String(body.method || '').trim();
    const reference = String(body.reference || '').trim();

    if (!companyId || !facturaId || !date || toCents(amount) <= 0) {
      return NextResponse.json(
        { error: 'companyId, facturaId, fecha y monto son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite registrar cobros a clientes.');
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Cobrar', 'registrar cobros');

    const invoiceRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('facturas')
      .doc(facturaId);
    const invoiceSnap = await invoiceRef.get();

    if (!invoiceSnap.exists) {
      return NextResponse.json({ error: 'La factura no existe.' }, { status: 404 });
    }

    const invoice = invoiceSnap.data() || {};
    const status = normalize(`${invoice.estado || ''} ${invoice.estadoPago || ''} ${invoice.estadoSRI || ''}`);
    if (status.includes('anulad')) {
      return NextResponse.json({ error: 'No se puede cobrar una factura anulada.' }, { status: 400 });
    }
    // Solo existe la cuenta por cobrar cuando la factura está contabilizada
    // (autorizada por el SRI, de POS, o un borrador antiguo ya contabilizado).
    if (!invoiceHasReceivable(invoice)) {
      return NextResponse.json(
        { error: 'La factura todavía no está autorizada por el SRI: emítela antes de registrar cobros.' },
        { status: 400 }
      );
    }

    const balance =
      invoice.saldoPendiente != null
        ? Math.max(roundMoney(invoice.saldoPendiente), 0)
        : Math.max(fromCents(toCents(invoice.total) - toCents(invoice.cobrosTotal) - toCents(invoice.notasCreditoTotal)), 0);

    if (toCents(amount) > toCents(balance)) {
      return NextResponse.json(
        { error: 'El cobro no puede superar el saldo pendiente.' },
        { status: 400 }
      );
    }

    const accountsReceivable = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('cuentas por cobrar') || name.includes('clientes');
      },
      'ASSET'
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
    const collectionAccount = method === 'efectivo' ? cashAccount : bankAccount;

    if (!accountsReceivable || !collectionAccount) {
      return NextResponse.json(
        { error: 'Faltan cuentas contables para Cuentas por Cobrar o la forma de cobro.' },
        { status: 400 }
      );
    }

    const lines = [
      {
        accountId: collectionAccount.id,
        accountCode: collectionAccount.code,
        accountName: collectionAccount.name,
        debe: amount,
        haber: 0,
      },
      {
        accountId: accountsReceivable.id,
        accountCode: accountsReceivable.code,
        accountName: accountsReceivable.name,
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
      .collection('payments_receivable')
      .doc();
    const auditRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('auditoria')
      .doc();

    const nextCollected = fromCents(toCents(invoice.cobrosTotal) + toCents(amount));
    // Las notas de crédito autorizadas también reducen lo que el cliente debe.
    const nextBalance = Math.max(
      fromCents(toCents(invoice.total) - toCents(nextCollected) - toCents(invoice.notasCreditoTotal)),
      0
    );

    await adminDb.runTransaction(async (tx) => {
      tx.set(entryRef, {
        companyId,
        date,
        description: `Cobro a cliente ${invoice.clienteNombre || ''}${invoice.numero ? ` factura ${invoice.numero}` : ''}`,
        status: 'POSTED',
        reference: {
          module: 'accounts_receivable_collection',
          operationId: facturaId,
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
        facturaId,
        clienteId: invoice.clienteId || '',
        clienteNombre: invoice.clienteNombre || '',
        numero: invoice.numero || null,
        amount,
        date,
        method,
        reference: reference || null,
        journalEntryId: entryRef.id,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.update(invoiceRef, {
        cobrosTotal: nextCollected,
        saldoPendiente: nextBalance,
        estadoPago: nextBalance <= 0.01 ? 'Pagada' : 'Pendiente',
        lastCollectionAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'COBRAR',
        module: 'Cuentas por Cobrar',
        description: `Registro cobro de ${amount.toFixed(2)} a ${invoice.clienteNombre || 'cliente'} con asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      paymentId: paymentRef.id,
      entryId: entryRef.id,
      cobrosTotal: nextCollected,
      saldoPendiente: nextBalance,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar el cobro.') },
      { status: 500 }
    );
  }
}
