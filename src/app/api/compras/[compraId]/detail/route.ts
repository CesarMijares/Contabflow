import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ compraId: string }> };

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
    throw new Error('Tu rol no permite consultar compras.');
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
    throw new Error('La suscripcion actual no permite consultar compras.');
  }

  if ((planRank[plan] ?? 0) < planRank.basic) {
    throw new Error('Compras requiere como minimo el plan Basico.');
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
    const { compraId } = await params;
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId || !compraId) {
      return NextResponse.json({ error: 'companyId y compraId son obligatorios.' }, { status: 400 });
    }

    await requireMember(companyId, decoded.uid);
    await requireActiveBasicPlan(companyId);

    const companyRef = adminDb.collection('companies').doc(companyId);
    const compraSnap = await companyRef.collection('compras').doc(compraId).get();

    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'Compra no encontrada.' }, { status: 404 });
    }

    const [productosSnap, cuentasSnap, paymentsSnap] = await Promise.all([
      companyRef.collection('productos').get(),
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('payments_payable').where('compraId', '==', compraId).get(),
    ]);

    const productos = productosSnap.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((a: any, b: any) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));

    const cuentas = cuentasSnap.docs
      .map((item) => ({
        id: item.id,
        code: item.data().code ?? item.id,
        name: item.data().name ?? '',
        type: item.data().type ?? '',
        isActive: item.data().isActive !== false,
        acceptsEntries: item.data().acceptsEntries,
      }))
      .sort((a, b) => String(a.code).localeCompare(String(b.code), 'es'));

    const payments = paymentsSnap.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((a: any, b: any) => {
        const aMillis = a.createdAt?.toMillis?.() ?? 0;
        const bMillis = b.createdAt?.toMillis?.() ?? 0;
        return bMillis - aMillis;
      });

    return NextResponse.json({
      compra: {
        id: compraSnap.id,
        ...compraSnap.data(),
      },
      productos,
      cuentas,
      payments,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo cargar la compra.' },
      { status: 500 }
    );
  }
}
