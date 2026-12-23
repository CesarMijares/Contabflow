import { claveCodigo, codigosDelProducto, validarCodigoBarras } from '@/lib/barcode';
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { loadKardexConfig } from '@/lib/kardex-admin';

type ImportItem = {
  codigo_principal?: unknown;
  codigo_auxiliar?: unknown;
  codigo_barras?: unknown;
  nombre?: unknown;
  categoria_nombre?: unknown;
  unidad_medida?: unknown;
  cantidad?: unknown;
  precio_unitario?: unknown;
  tarifa_iva?: unknown;
  info_adicional?: unknown;
  proveedor_ruc?: unknown;
  proveedor_nombre?: unknown;
  proveedor_email?: unknown;
  proveedor_telefono?: unknown;
};

const clean = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const key = (value: unknown) => clean(value).toLowerCase();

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
    const items = Array.isArray(body.items) ? (body.items as ImportItem[]) : [];

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }
    if (items.length === 0) {
      return NextResponse.json({ error: 'No se recibieron productos validos.' }, { status: 400 });
    }
    if (items.length > 400) {
      return NextResponse.json({ error: 'Importa maximo 400 productos por lote.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite importar inventario.'
    );
    await requireActiveSession(request, decoded.uid);
    await requireCompanyPlan(companyId, 'basic', 'Inventario', 'importar inventario');

    const now = new Date().toISOString();
    const companyRef = adminDb.collection('companies').doc(companyId);
    const [categoriesSnap, providersSnap, productsSnap] = await Promise.all([
      companyRef.collection('product_categories').get(),
      companyRef.collection('proveedores').get(),
      companyRef.collection('productos').get(),
    ]);

    const categories = new Map<string, { id: string; nombre: string }>();
    categoriesSnap.docs.forEach((docSnap) => {
      const nombre = clean(docSnap.data().nombre);
      if (nombre) categories.set(key(nombre), { id: docSnap.id, nombre });
    });

    const providers = new Map<string, { id: string; nombre: string; ruc: string }>();
    providersSnap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const provider = { id: docSnap.id, nombre: clean(data.nombre), ruc: clean(data.ruc) };
      if (provider.ruc) providers.set(key(provider.ruc), provider);
      if (provider.nombre) providers.set(key(provider.nombre), provider);
    });

    const productsByCode = new Map<string, { id: string; created_at?: string; data: FirebaseFirestore.DocumentData }>();
    productsSnap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const code = clean(data.codigo_principal).toUpperCase();
      if (code) productsByCode.set(code, { id: docSnap.id, created_at: data.created_at, data });
    });

    // Códigos de barras ya usados (O-28): uno mal escrito o repetido no se importa, y se avisa.
    const barrasDe = new Map<string, string>();
    productsSnap.docs.forEach((d) => (d.data().codigos_barras ?? []).forEach((c: string) => barrasDe.set(c, d.id)));
    let barrasIgnoradas = 0;

    const batch = adminDb.batch();
    let creados = 0;
    let actualizados = 0;
    let existenciaIgnorada = 0;
    let kardex: Awaited<ReturnType<typeof loadKardexConfig>> | null = null;

    for (const rawItem of items) {
      const codigoPrincipal = clean(rawItem.codigo_principal).toUpperCase().slice(0, 25);
      const nombre = clean(rawItem.nombre);
      if (!codigoPrincipal || !nombre) continue;

      const categoryName = clean(rawItem.categoria_nombre) || 'Sin categoria';
      let category = categories.get(key(categoryName));
      if (!category) {
        const categoryRef = companyRef.collection('product_categories').doc();
        category = { id: categoryRef.id, nombre: categoryName };
        categories.set(key(categoryName), category);
        batch.set(categoryRef, {
          nombre: categoryName,
          descripcion: 'Creada desde carga masiva',
          created_at: now,
          updated_at: now,
          createdBy: decoded.uid,
        });
      }

      const providerLookup = key(rawItem.proveedor_ruc) || key(rawItem.proveedor_nombre);
      let provider = providerLookup ? providers.get(providerLookup) : null;
      if (!provider && providerLookup) {
        const providerRef = companyRef.collection('proveedores').doc();
        provider = {
          id: providerRef.id,
          nombre: clean(rawItem.proveedor_nombre) || `Proveedor ${clean(rawItem.proveedor_ruc)}`,
          ruc: clean(rawItem.proveedor_ruc),
        };
        providers.set(key(provider.nombre), provider);
        if (provider.ruc) providers.set(key(provider.ruc), provider);
        batch.set(providerRef, {
          nombre: provider.nombre,
          ruc: provider.ruc,
          email: clean(rawItem.proveedor_email),
          telefono: clean(rawItem.proveedor_telefono),
          tipoId: provider.ruc ? 'ruc' : 'cedula',
          estado: 'Activo',
          direccion: '',
          createdAt: now,
          updatedAt: now,
          createdBy: decoded.uid,
        });
      }

      if (kardex === null) kardex = await loadKardexConfig(companyId);
      const existing = productsByCode.get(codigoPrincipal);
      const productRef = existing
        ? companyRef.collection('productos').doc(existing.id)
        : companyRef.collection('productos').doc();

      // Kardex (ítem 59): con el Kardex activo la importación no cambia existencias (los productos
      // nuevos entran en cero; la existencia se carga con una compra o un ajuste).
      const cantidadImportada = Math.max(0, numberValue(rawItem.cantidad));
      if (kardex.activo && cantidadImportada > 0) existenciaIgnorada += 1;
      const existencia = kardex.activo
        ? existing
          ? {}
          : { cantidad: 0, kardex_valor: 0, costo_promedio: 0 }
        : { cantidad: cantidadImportada };

      // Reimportar no quita proveedores ya vinculados (H-14): suma el del archivo, si trae uno.
      const previo = existing?.data ?? {};
      const sumar = (lista: unknown, valor?: string) => Array.from(new Set([...(Array.isArray(lista) ? lista : []), valor].filter(Boolean)));

      let barras: Record<string, unknown> = {};
      const pedido = clean(rawItem.codigo_barras);
      if (pedido) {
        const r = validarCodigoBarras(pedido);
        const k = 'codigo' in r ? claveCodigo(r.codigo) : '';
        if ('error' in r || (barrasDe.has(k) && barrasDe.get(k) !== productRef.id)) barrasIgnoradas += 1;
        else {
          barras = { codigo_barras: r.codigo, codigos_barras: codigosDelProducto({ codigo_barras: r.codigo, presentaciones: previo.presentaciones }) };
          barrasDe.set(k, productRef.id);
        }
      }

      batch.set(productRef, {
        codigo_principal: codigoPrincipal,
        codigo_auxiliar: clean(rawItem.codigo_auxiliar).slice(0, 25) || null,
        ...barras,
        nombre,
        categoria_id: category.id,
        categoria_nombre: category.nombre,
        proveedor_ids: sumar(previo.proveedor_ids, provider?.id),
        proveedor_nombres: sumar(previo.proveedor_nombres, provider?.nombre),
        proveedor_rucs: sumar(previo.proveedor_rucs, provider?.ruc),
        proveedor_principal_id: provider?.id || previo.proveedor_principal_id || null,
        proveedor_principal_nombre: provider?.nombre || previo.proveedor_principal_nombre || null,
        unidad_medida: clean(rawItem.unidad_medida) || 'unidad',
        ...existencia,
        precio_unitario: numberValue(rawItem.precio_unitario),
        info_adicional: clean(rawItem.info_adicional) || null,
        tarifa_iva: clean(rawItem.tarifa_iva) || '15',
        aplica_iva_turismo: false,
        aplica_ice: false,
        codigo_ice: null,
        created_at: existing?.created_at || now,
        updated_at: now,
        updatedBy: decoded.uid,
      }, { merge: true });

      if (existing) actualizados += 1;
      else creados += 1;
    }

    await batch.commit();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'IMPORTAR',
      module: 'Inventario',
      description: `Importo inventario por lote: ${creados} creados, ${actualizados} actualizados.`,
    });

    const avisos = [
      existenciaIgnorada
        ? `Con el Kardex activo no se importan existencias: se ignoró la cantidad de ${existenciaIgnorada} producto(s). Cárgala con una compra o un ajuste de inventario.`
        : '',
      barrasIgnoradas ? `${barrasIgnoradas} código(s) de barras no se importaron porque están mal escritos o ya son de otro producto.` : '',
    ].filter(Boolean);
    return NextResponse.json({
      success: true,
      creados,
      actualizados,
      ...(avisos.length ? { aviso: avisos.join(' ') } : {}),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo importar inventario.') },
      { status: 500 }
    );
  }
}
