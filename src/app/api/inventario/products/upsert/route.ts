import { randomUUID } from 'node:crypto';
import { isServiceProduct } from '@/lib/sales-accounts-core';
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { claveCodigo, codigosDelProducto, validarCodigoBarras } from '@/lib/barcode';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { loadKardexConfig } from '@/lib/kardex-admin';
import { readPresentaciones, reviewPresentaciones } from '@/lib/presentations';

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

    const productRef = productId
      ? companyRef.collection('productos').doc(productId)
      : companyRef.collection('productos').doc();
    const actual = productId ? (await productRef.get()).data() : undefined;
    if (productId && !actual) {
      return NextResponse.json({ error: 'Producto no encontrado.' }, { status: 404 });
    }

    // Un producto puede tener varios proveedores (H-14). Si no llega la lista, se conservan los que ya
    // tenía y se suma el principal: antes, elegir otro principal borraba a los demás.
    const proveedorId = clean(product.proveedor_principal_id);
    const pedidos: string[] = (Array.isArray(product.proveedores) ? product.proveedores : (actual?.proveedor_ids ?? [])).map(clean);
    const proveedorIds = Array.from(new Set([proveedorId, ...pedidos].filter((id) => id && !id.includes('/')))).slice(0, 50);
    const providerSnaps = await Promise.all(proveedorIds.map((id) => companyRef.collection('proveedores').doc(id).get()));
    if (proveedorId && !providerSnaps[0]?.exists) {
      return NextResponse.json({ error: 'El proveedor seleccionado no existe.' }, { status: 404 });
    }
    const proveedores = providerSnaps
      .filter((snap) => snap.exists)
      .map((snap) => ({ id: snap.id, nombre: clean(snap.data()?.nombre), ruc: clean(snap.data()?.ruc) }));
    const proveedor = proveedorId ? proveedores[0] : null;

    // Producto o servicio (H-05/H-17). Sin el campo, se conserva lo que ya era.
    const eraServicio = isServiceProduct(actual ?? { categoria_nombre: categorySnap.data()?.nombre });
    const tipo = ['producto', 'servicio'].includes(clean(product.tipo)) ? clean(product.tipo) : eraServicio ? 'servicio' : 'producto';
    const existencia = numberValue(actual?.cantidad);
    if (actual && existencia > 0) {
      if (tipo === 'servicio' && !eraServicio) {
        return NextResponse.json({ error: 'Tiene existencia: no se puede pasar a servicio. Déjala en cero con un ajuste primero.' }, { status: 400 });
      }
      const unidadActual = clean(actual.unidad_medida) || 'unidad';
      if (tipo === 'producto' && (clean(product.unidad_medida) || 'unidad') !== unidadActual) {
        return NextResponse.json({ error: `Tiene existencia en «${unidadActual}»: la unidad base no se puede cambiar.` }, { status: 400 });
      }
    }

    // Presentaciones (H-05). Si no llegan, se conservan las que tenía; un servicio no lleva.
    const revision = Array.isArray(product.presentaciones) && tipo === 'producto'
      ? reviewPresentaciones(product.presentaciones, readPresentaciones(actual), clean(product.unidad_medida) || 'unidad', () => randomUUID().slice(0, 8))
      : null;
    if (revision && 'error' in revision) return NextResponse.json({ error: revision.error }, { status: 400 });

    // Código de barras (O-28), de la unidad y de cada presentación: válido y de un solo producto.
    // Si no llega el campo, se conserva el que tenía.
    const barras = validarCodigoBarras(product.codigo_barras === undefined ? actual?.codigo_barras : product.codigo_barras);
    if ('error' in barras) return NextResponse.json({ error: barras.error }, { status: 400 });
    const formas = tipo === 'servicio' ? [] : revision ? revision.presentaciones : readPresentaciones(actual);
    for (const forma of formas) {
      if (!forma.codigo_barras) continue;
      const codigo = validarCodigoBarras(forma.codigo_barras);
      if ('error' in codigo) return NextResponse.json({ error: `«${forma.nombre}»: ${codigo.error}` }, { status: 400 });
      forma.codigo_barras = codigo.codigo;
    }
    const codigosBarras = codigosDelProducto({ codigo_barras: barras.codigo, presentaciones: formas });
    if (new Set(codigosBarras).size !== codigosBarras.length) {
      return NextResponse.json({ error: 'El mismo código de barras está en dos presentaciones. Cada una necesita el suyo.' }, { status: 400 });
    }
    if (codigosBarras.length) {
      const usados = await companyRef.collection('productos').where('codigos_barras', 'array-contains-any', codigosBarras.slice(0, 30)).get();
      const otro = usados.docs.find((d) => d.id !== productRef.id);
      if (otro) {
        const repetido = [barras.codigo, ...formas.map((x) => x.codigo_barras ?? '')].find((c) => c && (otro.data().codigos_barras ?? []).includes(claveCodigo(c)));
        return NextResponse.json({ error: `El código de barras ${repetido} ya es de «${clean(otro.data().nombre)}».` }, { status: 409 });
      }
    }

    const now = new Date().toISOString();
    const category = categorySnap.data() || {};
    const payload = {
      codigo_principal: codigoPrincipal,
      codigo_auxiliar: clean(product.codigo_auxiliar).slice(0, 25) || null,
      codigo_barras: barras.codigo || null,
      codigos_barras: codigosBarras,
      nombre,
      categoria_id: categorySnap.id,
      categoria_nombre: clean(category.nombre),
      tipo,
      proveedor_ids: proveedores.map((x) => x.id),
      proveedor_nombres: proveedores.map((x) => x.nombre).filter(Boolean),
      proveedor_rucs: proveedores.map((x) => x.ruc).filter(Boolean),
      proveedor_principal_id: proveedor?.id || null,
      proveedor_principal_nombre: proveedor ? clean(proveedor.nombre) : null,
      image_url: clean(product.image_url) || null,
      image_pathname: clean(product.image_pathname) || null,
      image_name: clean(product.image_name) || null,
      unidad_medida: clean(product.unidad_medida) || 'unidad',
      cantidad: tipo === 'servicio' ? 0 : Math.max(0, numberValue(product.cantidad)),
      stock_minimo: product.stock_minimo === null || product.stock_minimo === undefined || product.stock_minimo === '' ? null : Math.max(0, numberValue(product.stock_minimo)),
      ...(tipo === 'servicio' ? { presentaciones: [] } : revision ? { presentaciones: revision.presentaciones } : {}),
      precio_unitario: numberValue(product.precio_unitario),
      info_adicional: clean(product.info_adicional) || null,
      tarifa_iva: tarifaIva,
      aplica_iva_turismo: product.aplica_iva_turismo === true,
      aplica_ice: product.aplica_ice === true,
      codigo_ice: product.aplica_ice === true ? clean(product.codigo_ice) || '3000' : null,
      updated_at: now,
      updatedBy: decoded.uid,
    };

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
