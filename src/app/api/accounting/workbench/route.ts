import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function serializeEntry(docSnap: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = docSnap.data();

  return {
    id: docSnap.id,
    date: clean(data.date),
    description: clean(data.description),
    status: clean(data.status) || 'DRAFT',
    ref: data.ref ?? data.reference ?? null,
    reference: data.reference ?? data.ref ?? null,
    totals: {
      debe: Number(data.totals?.debe ?? 0),
      haber: Number(data.totals?.haber ?? 0),
    },
    lineCount: Number(data.lineCount ?? data.draftLines?.length ?? 0),
    isBalanced: data.isBalanced === true,
    validationErrors: Array.isArray(data.validationErrors) ? data.validationErrors : [],
    draftLines: Array.isArray(data.draftLines) ? data.draftLines : [],
    createdAt: serializeTimestamp(data.createdAt),
  };
}

function serializeAccount(docSnap: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = docSnap.data();

  return {
    id: docSnap.id,
    code: clean(data.code) || docSnap.id,
    name: clean(data.name),
    type: clean(data.type),
    isActive: data.isActive !== false,
    acceptsEntries: data.acceptsEntries,
  };
}

function serializeInvoice(docSnap: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = docSnap.data();

  return {
    id: docSnap.id,
    numero: clean(data.numero) || null,
    clienteNombre: clean(data.clienteNombre) || null,
    fechaEmision: clean(data.fechaEmision) || null,
    total: Number(data.total ?? 0),
    estado: clean(data.estado) || null,
    estadoSRI: clean(data.estadoSRI) || null,
  };
}

function serializeCreditNote(docSnap: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = docSnap.data();

  return {
    id: docSnap.id,
    numero: clean(data.numero) || null,
    clienteNombre: clean(data.clienteNombre) || null,
    fecha: serializeTimestamp(data.fecha) ?? clean(data.fecha) ?? null,
    total: Number(data.total ?? 0),
    estado: clean(data.estado) || null,
  };
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar el centro de asientos.'
    );
    await requireCompanyPlan(companyId, 'trial', 'Asientos', 'consultar el centro de asientos');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [entriesSnap, accountsSnap, closedPeriodsSnap, invoicesSnap, creditNotesSnap] =
      await Promise.all([
        companyRef.collection('journal_entries').orderBy('date', 'desc').get(),
        companyRef.collection('chart_of_accounts').orderBy('code').get(),
        companyRef.collection('closed_periods').get(),
        companyRef.collection('facturas').orderBy('createdAt', 'desc').get(),
        companyRef.collection('notasCredito').get(),
      ]);

    return NextResponse.json({
      entries: entriesSnap.docs.map(serializeEntry),
      accounts: accountsSnap.docs.map(serializeAccount),
      closedPeriods: closedPeriodsSnap.docs.map((docSnap) => ({ id: docSnap.id })),
      invoices: invoicesSnap.docs.map(serializeInvoice),
      creditNotes: creditNotesSnap.docs.map(serializeCreditNote),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el centro de asientos.') },
      { status: 500 }
    );
  }
}
