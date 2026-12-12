import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { loadKardexConfig } from '@/lib/kardex-admin';

const clean = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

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
    const product = body.product ?? {};

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite gestionar inventario.'
    );
    await requireActiveSession(request, decoded.uid);
    await requireCompanyPlan(companyId, 'basic', 'Inventario', 'gestionar inventario');

    const codigoPrincipal = clean(product.codigo_principal).toUpperCase().slice(0, 25);
    const nombre = clean(product.nombre);
    const categoriaId = clean(product.categoria_id);
    const tarifaIva = clean(product.tarifa_iva);

    if (!codigoPrincipal || !nombre || !categoriaId || !tarifaIva) {
      return NextResponse.json(
        { error: 'Codigo, nombre, categoria y tarifa IVA son obligatorios.' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const categoryRef = companyRef.collection('product_categories').doc(categoriaId);
    const categorySnap = await categoryRef.get();
    if (!categorySnap.exists) {
      return NextResponse.json({ error: 'La categoria seleccionada no existe.' }, { status: 404 });
    }

    const proveedorId = clean(product.proveedor_principal_id);
    let proveedor: FirebaseFirestore.DocumentData | null = null;
    if (proveedorId) {
      const providerSnap = await companyRef.collection('proveedores').doc(proveedorId).get();
      if (!providerSnap.exists) {
        return NextResponse.json({ error: 'El proveedor seleccionado no existe.' }, { status: 404 });
      }
      proveedor = { id: providerSnap.id, ...providerSnap.data() };
    }

    const now = new Date().toISOString();
    const category = categorySnap.data() || {};
    const payload = {
      codigo_principal: codigoPrincipal,
      codigo_auxiliar: clean(product.codigo_auxiliar).slice(0, 25) || null,
      nombre,
      categoria_id: categorySnap.id,
      categoria_nombre: clean(category.nombre),
      proveedor_ids: proveedor ? [proveedor.id] : [],
      proveedor_nombres: proveedor ? [clean(proveedor.nombre)] : [],
      proveedor_rucs: proveedor?.ruc ? [clean(proveedor.ruc)] : [],
      proveedor_principal_id: proveedor?.id || null,
      proveedor_principal_nombre: proveedor ? clean(proveedor.nombre) : null,
      image_url: clean(product.image_url) || null,
      image_pathname: clean(product.image_pathname) || null,
      image_name: clean(product.image_name) || null,
      unidad_medida: clean(product.unidad_medida) || 'unidad',
      cantidad: Math.max(0, numberValue(product.cantidad)),
      stock_minimo: product.stock_minimo === null || product.stock_minimo === undefined || product.stock_minimo === '' ? null : Math.max(0, numberValue(product.stock_minimo)),
      precio_unitario: numberValue(product.precio_unitario),
      info_adicional: clean(product.info_adicional) || null,
      tarifa_iva: tarifaIva,
      aplica_iva_turismo: product.aplica_iva_turismo === true,
      aplica_ice: product.aplica_ice === true,
      codigo_ice: product.aplica_ice === true ? clean(product.codigo_ice) || '3000' : null,
      updated_at: now,
      updatedBy: decoded.uid,
    };

    const productRef = productId
      ? companyRef.collection('productos').doc(productId)
      : companyRef.collection('productos').doc();

    // Kardex (ítem 59): con el Kardex activo la existencia no se edita aquí; cambia solo con
    // compras, ventas y ajustes de inventario, para que cada cambio deje su movimiento y su asiento.
    const kardex = await loadKardexConfig(companyId);
    const { cantidad: cantidadPedida, ...sinCantidad } = payload;
    if (kardex.activo && !productId && cantidadPedida > 0) {
      return NextResponse.json(
        { error: 'Con el Kardex activo, la existencia inicial entra con una compra o con un ajuste de inventario (alta).' },
        { status: 400 }
      );
    }

    if (productId) {
      const productSnap = await productRef.get();
      if (!productSnap.exists) {
        return NextResponse.json({ error: 'Producto no encontrado.' }, { status: 404 });
      }
      await productRef.update(kardex.activo ? sinCantidad : payload);
    } else {
      await productRef.set({
        ...payload,
        ...(kardex.activo ? { cantidad: 0, kardex_valor: 0, costo_promedio: 0 } : {}),
        created_at: now,
        createdBy: decoded.uid,
      });
    }

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: productId ? 'EDITAR' : 'CREAR',
      module: 'Inventario',
      description: `${productId ? 'Actualizo' : 'Creo'} el producto ${nombre} (${codigoPrincipal}).`,
    });

    return NextResponse.json({ success: true, productId: productRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar el producto.') },
      { status: 500 }
    );
  }
}
