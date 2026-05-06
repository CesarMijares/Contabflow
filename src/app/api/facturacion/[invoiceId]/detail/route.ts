import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ invoiceId: string }> };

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
    throw new Error('Tu rol no permite consultar facturas.');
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
    throw new Error('La suscripcion actual no permite consultar facturas.');
  }

  if ((planRank[plan] ?? 0) < planRank.basic) {
    throw new Error('Facturacion requiere como minimo el plan Basico.');
  }
}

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

    await requireMember(companyId, decoded.uid);
    await requireActiveBasicPlan(companyId);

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
    return NextResponse.json(
      { error: error.message || 'No se pudo cargar la factura.' },
      { status: 500 }
    );
  }
}
