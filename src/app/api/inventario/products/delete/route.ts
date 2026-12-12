import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { loadKardexConfig } from '@/lib/kardex-admin';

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
    const productId = clean(body.productId);
    const deleteAll = body.deleteAll === true;

    if (!companyId || (!productId && !deleteAll)) {
      return NextResponse.json({ error: 'Empresa y producto son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite eliminar productos.'
    );
    await requireActiveSession(request, decoded.uid);
    await requireCompanyPlan(companyId, 'basic', 'Inventario', 'eliminar productos');

    const companyRef = adminDb.collection('companies').doc(companyId);
    // Kardex (ítem 59): no se borra mercadería con existencia o valor; primero se da de baja con un ajuste.
    const kardex = await loadKardexConfig(companyId);

    if (deleteAll) {
      if (kardex.activo) {
        return NextResponse.json({ error: 'Con el Kardex activo no se puede borrar todo el inventario de una vez.' }, { status: 409 });
      }
      const productsSnap = await companyRef.collection('productos').get();
      const batch = adminDb.batch();
      productsSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
      await batch.commit();

      await createAuditRecordAdmin({
        companyId,
        uid: decoded.uid,
        action: 'ELIMINAR',
        module: 'Inventario',
        description: `Elimino ${productsSnap.size} productos del inventario.`,
      });

      return NextResponse.json({ success: true, deleted: productsSnap.size });
    }

    const productRef = companyRef.collection('productos').doc(productId);
    const productSnap = await productRef.get();
    if (!productSnap.exists) {
      return NextResponse.json({ error: 'Producto no encontrado.' }, { status: 404 });
    }

    const product = productSnap.data() || {};
    if (kardex.activo && (Math.abs(Number(product.cantidad) || 0) > 1e-6 || Math.abs(Number(product.kardex_valor) || 0) >= 0.01)) {
      return NextResponse.json(
        { error: 'El producto tiene existencia en el Kardex. Dale de baja con un ajuste de inventario antes de borrarlo.' },
        { status: 409 }
      );
    }
    await productRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Inventario',
      description: `Elimino el producto ${clean(product.nombre) || productId}.`,
    });

    return NextResponse.json({ success: true, productId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar el producto.') },
      { status: 500 }
    );
  }
}
