import { isServiceProduct } from '@/lib/sales-accounts-core';
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { loadKardexConfig } from '@/lib/kardex-admin';
import { readPresentaciones } from '@/lib/presentations';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { fechaAnteriorRuta } from '@/lib/ruta';

const clean = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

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
      'Tu rol no permite consultar inventario.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Inventario', 'consultar inventario');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const hoy = hoyEcuador();
    const [productosSnap, categoriasSnap, proveedoresSnap, cargaHoySnap, cargaAyerSnap] = await Promise.all([
      companyRef.collection('productos').orderBy('created_at', 'desc').get(),
      companyRef.collection('product_categories').orderBy('nombre').get(),
      companyRef.collection('proveedores').orderBy('nombre').get(),
      // Stock en ruta: la carga de hoy y la de ayer sin cerrar (el
      // trabajo cruza la medianoche). Sin la de ayer, al día siguiente
      // el inventario parecía en cero aunque el stock siguiera en ruta.
      companyRef.collection('ruta_carga_dia').where('fecha', '==', hoy).get(),
      companyRef.collection('ruta_carga_dia').where('fecha', '==', fechaAnteriorRuta(hoy)).get(),
    ]);
    const enRuta = new Map<string, number>();
    for (const doc of [...cargaHoySnap.docs, ...cargaAyerSnap.docs.filter((d) => d.data().estadoDia !== 'cerrado')]) {
      const items = (doc.data().items ?? {}) as Record<string, any>;
      for (const [productoId, i] of Object.entries(items)) {
        const restante = Math.max(0, (Number(i.cargado) || 0) + (Number(i.traspasoNeto) || 0)
          - (Number(i.vendido) || 0) - (Number(i.consumo) || 0) - (Number(i.merma) || 0));
        enRuta.set(productoId, (enRuta.get(productoId) ?? 0) + restante);
      }
    }

    const categorias = categoriasSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        nombre: clean(data.nombre),
        descripcion: clean(data.descripcion),
        created_at: clean(data.created_at),
        updated_at: clean(data.updated_at),
      };
    });

    const proveedores = proveedoresSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        nombre: clean(data.nombre),
        ruc: clean(data.ruc),
        email: clean(data.email),
        telefono: clean(data.telefono),
        estado: clean(data.estado) || 'Activo',
      };
    });

    const productos = productosSnap.docs
      .map((docSnap) => {
        const data = docSnap.data();

        return {
          id: docSnap.id,
          codigo_principal: clean(data.codigo_principal),
          codigo_auxiliar: clean(data.codigo_auxiliar),
          codigo_barras: clean(data.codigo_barras),
          nombre: clean(data.nombre),
          categoria_id: clean(data.categoria_id),
          categoria_nombre: clean(data.categoria_nombre),
          proveedor_ids: Array.isArray(data.proveedor_ids) ? data.proveedor_ids.map(clean).filter(Boolean) : [],
          proveedor_nombres: Array.isArray(data.proveedor_nombres) ? data.proveedor_nombres.map(clean).filter(Boolean) : [],
          proveedor_rucs: Array.isArray(data.proveedor_rucs) ? data.proveedor_rucs.map(clean).filter(Boolean) : [],
          proveedor_principal_id: clean(data.proveedor_principal_id) || null,
          proveedor_principal_nombre: clean(data.proveedor_principal_nombre) || null,
          image_url: clean(data.image_url) || null,
          image_pathname: clean(data.image_pathname) || null,
          image_name: clean(data.image_name) || null,
          unidad_medida: clean(data.unidad_medida) || 'unidad',
          presentaciones: readPresentaciones(data),
          cantidad: numberValue(data.cantidad),
          enRutaHoy: enRuta.get(docSnap.id) ?? 0,
          stock_minimo: data.stock_minimo == null ? null : numberValue(data.stock_minimo),
          tipo: isServiceProduct(data) ? 'servicio' : 'producto',
          precio_unitario: numberValue(data.precio_unitario),
          info_adicional: clean(data.info_adicional),
          tarifa_iva: clean(data.tarifa_iva),
          aplica_iva_turismo: data.aplica_iva_turismo === true,
          aplica_ice: data.aplica_ice === true,
          codigo_ice: clean(data.codigo_ice),
          created_at: clean(data.created_at),
          updated_at: clean(data.updated_at),
        };
      })
      .sort((a, b) => {
        const catA = a.categoria_nombre.toLowerCase();
        const catB = b.categoria_nombre.toLowerCase();
        if (catA !== catB) return catA.localeCompare(catB);
        return a.nombre.localeCompare(b.nombre);
      });

    const kardex = await loadKardexConfig(companyId);
    return NextResponse.json({ productos, categorias, proveedores, kardexActivo: kardex.activo });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar inventario.') },
      { status: 500 }
    );
  }
}
