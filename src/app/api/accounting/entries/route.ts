import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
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
      'Tu rol no permite consultar libro diario.'
    );
    await requireCompanyPlan(companyId, 'trial', 'Libro Diario', 'consultar libro diario');

    // Ítem 48: asientos por período en páginas de 50; número de asiento exacto en toda la base.
    const entriesRef = adminDb.collection('companies').doc(companyId).collection('journal_entries');
    const numero = clean(request.nextUrl.searchParams.get('numero'));
    let snap: { docs: FirebaseFirestore.DocumentSnapshot[] };
    let nextCursor: string | null = null;
    if (numero) {
      const one = await entriesRef.doc(numero).get();
      snap = { docs: one.exists ? [one] : [] };
    } else {
      const page = await pageByDate(entriesRef, 'date', parsePageParams(request.nextUrl.searchParams));
      snap = { docs: page.docs };
      nextCursor = page.nextCursor;
    }

    const entries = snap.docs.map((docSnap) => {
      const data = docSnap.data() ?? {};

      return {
        id: docSnap.id,
        status: clean(data.status) || 'DRAFT',
        description: clean(data.description),
        date: clean(data.date),
        ref: data.ref ?? data.reference ?? null,
        totals: {
          debe: Number(data.totals?.debe ?? 0),
          haber: Number(data.totals?.haber ?? 0),
        },
        createdAt: serializeTimestamp(data.createdAt),
      };
    });

    return NextResponse.json({ entries, nextCursor });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el libro diario.') },
      { status: 500 }
    );
  }
}
