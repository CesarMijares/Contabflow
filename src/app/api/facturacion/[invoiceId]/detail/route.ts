import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type Params = { params: Promise<{ invoiceId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const { invoiceId } = await params;
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId || !invoiceId) {
      return NextResponse.json({ error: 'companyId e invoiceId son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar facturas.');
    await requireCompanyPlan(companyId, 'basic', 'Facturacion', 'consultar facturas');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const invoiceSnap = await companyRef.collection('facturas').doc(invoiceId).get();

    if (!invoiceSnap.exists) {
      return NextResponse.json({ error: 'Factura no encontrada.' }, { status: 404 });
    }

    const invoice = {
      id: invoiceSnap.id,
      ...invoiceSnap.data(),
    };

    const paymentsSnap = await companyRef
      .collection('payments_receivable')
      .where('facturaId', '==', invoiceId)
      .get();

    const payments = paymentsSnap.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((a: any, b: any) => {
        const aMillis = a.createdAt?.toMillis?.() ?? 0;
        const bMillis = b.createdAt?.toMillis?.() ?? 0;
        return bMillis - aMillis;
      });

    const paymentEntryIds = new Set(
      payments
        .map((payment: any) => payment.journalEntryId)
        .filter((entryId: unknown): entryId is string => typeof entryId === 'string' && entryId.length > 0)
    );

    const entriesSnap = await companyRef.collection('journal_entries').get();
    const linkedEntries = entriesSnap.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .filter((entry: any) => {
        const operationId = entry.reference?.operationId;
        const referenceModule = entry.reference?.module;
        return (
          operationId === invoiceId ||
          operationId === (invoice as any).numero ||
          paymentEntryIds.has(entry.id) ||
          (referenceModule === 'accounts_receivable_collection' && paymentEntryIds.has(entry.id))
        );
      })
      .sort((a: any, b: any) => {
        const aMillis = a.createdAt?.toMillis?.() ?? 0;
        const bMillis = b.createdAt?.toMillis?.() ?? 0;
        return bMillis - aMillis;
      });

    return NextResponse.json({ invoice, payments, linkedEntries });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar la factura.') },
      { status: 500 }
    );
  }
}
