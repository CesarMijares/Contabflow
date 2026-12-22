import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { invoiceBalanceCents } from '@/lib/invoice-status';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';

type Params = { params: Promise<{ paymentId: string }> };

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;
const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

function validateTotals(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + numberValue(line.debe),
      haber: sum.haber + numberValue(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.001) {
    throw new Error('El asiento de reverso del cobro esta descuadrado.');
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
    await requireActiveSession(request, decoded.uid);
    const { paymentId } = await params;
    const { companyId } = await request.json();
    const cleanCompanyId = String(companyId || '').trim();

    if (!cleanCompanyId || !paymentId) {
      return NextResponse.json({ error: 'companyId y paymentId son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(cleanCompanyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite reversar cobros a clientes.');
    await requireCompanyPlan(cleanCompanyId, 'basic', 'Cuentas por Cobrar', 'reversar cobros');

    const companyRef = adminDb.collection('companies').doc(cleanCompanyId);
    const paymentRef = companyRef.collection('payments_receivable').doc(paymentId);
    const paymentSnap = await paymentRef.get();

    if (!paymentSnap.exists) {
      return NextResponse.json({ error: 'El cobro no existe.' }, { status: 404 });
    }

    const payment = paymentSnap.data() || {};
    if (payment.status === 'reversed') {
      return NextResponse.json({ error: 'Este cobro ya fue reversado.' }, { status: 400 });
    }

    const facturaId = String(payment.facturaId || '').trim();
    const journalEntryId = String(payment.journalEntryId || '').trim();
    const amount = roundMoney(payment.amount);

    if (!facturaId || !journalEntryId || toCents(amount) <= 0) {
      return NextResponse.json({ error: 'El cobro no tiene factura, asiento o monto valido.' }, { status: 400 });
    }

    const invoiceRef = companyRef.collection('facturas').doc(facturaId);
    const invoiceSnap = await invoiceRef.get();
    if (!invoiceSnap.exists) {
      return NextResponse.json({ error: 'La factura vinculada no existe.' }, { status: 404 });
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

    const invoice = invoiceSnap.data() || {};
    const currentCollected = roundMoney(invoice.cobrosTotal);
    // Una retención recibida (H-25) se guarda como abono: al reversarla también baja retencionesTotal.
    const esRetencion = payment.method === 'retencion';
    const concepto = esRetencion ? `retención ${payment.reference || ''} recibida` : 'cobro';
    const nextCollected = Math.max(fromCents(toCents(currentCollected) - toCents(amount)), 0);
    // Las notas de crédito autorizadas siguen descontando del saldo.
    const nextBalance = Math.max(
      fromCents(invoiceBalanceCents({ ...invoice, cobrosTotal: nextCollected })),
      0
    );

    const entryRef = companyRef.collection('journal_entries').doc();
    const auditRef = companyRef.collection('auditoria').doc();

    await adminDb.runTransaction(async (tx) => {
      tx.set(entryRef, {
        companyId: cleanCompanyId,
        date: hoyEcuador(),
        description: `Reverso de ${esRetencion ? concepto : 'cobro a cliente'} ${payment.clienteNombre || ''}${payment.numero ? ` factura ${payment.numero}` : ''}`,
        status: 'POSTED',
        reference: {
          module: 'accounts_receivable_collection_reversal',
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

      tx.update(invoiceRef, {
        cobrosTotal: nextCollected,
        ...(esRetencion ? { retencionesTotal: Math.max(fromCents(toCents(invoice.retencionesTotal) - toCents(amount)), 0) } : {}),
        saldoPendiente: nextBalance,
        estadoPago: nextBalance <= 0.01 ? 'Pagada' : 'Pendiente',
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'REVERSAR',
        module: 'Cuentas por Cobrar',
        description: `Reverso ${concepto} de ${amount.toFixed(2)} a ${payment.clienteNombre || 'cliente'} con asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      paymentId,
      reversalEntryId: entryRef.id,
      cobrosTotal: nextCollected,
      saldoPendiente: nextBalance,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo reversar el cobro.') },
      { status: 500 }
    );
  }
}
