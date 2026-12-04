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
    const nombre = clean(body.nombre);
    const descripcion = clean(body.descripcion);

    if (!companyId || !nombre) {
      return NextResponse.json({ error: 'Empresa y nombre de categoria son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite gestionar categorias.'
    );
    await requireActiveSession(request, decoded.uid);
    await requireCompanyPlan(companyId, 'basic', 'Inventario', 'gestionar categorias');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const now = new Date().toISOString();
    const categoryRef = categoryId
      ? companyRef.collection('product_categories').doc(categoryId)
      : companyRef.collection('product_categories').doc();

    if (categoryId) {
      const categorySnap = await categoryRef.get();
      if (!categorySnap.exists) {
        return NextResponse.json({ error: 'Categoria no encontrada.' }, { status: 404 });
      }

      const productsSnap = await companyRef
        .collection('productos')
        .where('categoria_id', '==', categoryId)
        .get();
      const batch = adminDb.batch();
      batch.update(categoryRef, {
        nombre,
        descripcion: descripcion || null,
        updated_at: now,
        updatedBy: decoded.uid,
      });
      productsSnap.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          categoria_nombre: nombre,
          updated_at: now,
          updatedBy: decoded.uid,
        });
      });
      await batch.commit();
    } else {
      await categoryRef.set({
        nombre,
        descripcion: descripcion || null,
        created_at: now,
        updated_at: now,
        createdBy: decoded.uid,
      });
    }

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: categoryId ? 'EDITAR' : 'CREAR',
      module: 'Inventario',
      description: `${categoryId ? 'Actualizo' : 'Creo'} la categoria ${nombre}.`,
    });

    return NextResponse.json({ success: true, categoryId: categoryRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar la categoria.') },
      { status: 500 }
    );
  }
}
