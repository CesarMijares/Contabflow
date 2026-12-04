import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const categoryId = clean(body.categoryId);

    if (!companyId || !categoryId) {
      return NextResponse.json({ error: 'Empresa y categoria son obligatorias.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite eliminar categorias.'
    );
    await requireActiveSession(request, decoded.uid);
    await requireCompanyPlan(companyId, 'basic', 'Inventario', 'eliminar categorias');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const categoryRef = companyRef.collection('product_categories').doc(categoryId);
    const [categorySnap, productsSnap] = await Promise.all([
      categoryRef.get(),
      companyRef.collection('productos').where('categoria_id', '==', categoryId).limit(1).get(),
    ]);

    if (!categorySnap.exists) {
      return NextResponse.json({ error: 'Categoria no encontrada.' }, { status: 404 });
    }

    if (!productsSnap.empty) {
      return NextResponse.json(
        { error: 'No se puede eliminar una categoria con productos asociados.' },
        { status: 409 }
      );
    }

    const category = categorySnap.data() || {};
    await categoryRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Inventario',
      description: `Elimino la categoria ${clean(category.nombre) || categoryId}.`,
    });

    return NextResponse.json({ success: true, categoryId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar la categoria.') },
      { status: 500 }
    );
  }
}
