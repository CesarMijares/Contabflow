import { isServiceProduct } from '@/lib/sales-accounts-core';
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { ambienteOf, documentNumberOf, posSerie } from '@/lib/pos-emision';
import { readPresentaciones } from '@/lib/presentations';

const DEFAULT_POS_CONFIG = {
  prefijo: 'POS-001-001',
  secuencial_actual: 0,
  iva_porcentaje: 15,
  descontar_inventario: true,
  consumidor_final_nombre: 'Consumidor Final',
};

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
      'Tu rol no permite consultar POS Ventas.'
    );
    await requireCompanyPlan(companyId, 'basic', 'POS Ventas', 'consultar datos POS');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [clientesSnap, productosSnap, configSnap, firmaSnap, obligacionesSnap, companySnap] = await Promise.all([
      companyRef.collection('clientes').orderBy('nombre').get(),
      companyRef.collection('productos').orderBy('nombre').get(),
      companyRef.collection('config').doc('facturacion_fisica').get(),
      companyRef.collection('config').doc('perfil_firma').get(),
      companyRef.collection('config').doc('obligaciones').get(),
      companyRef.get(),
    ]);
    // Solo un negocio popular (RIMPE) vende con nota de venta; los demás emiten factura electrónica (H-26).
    const firma = firmaSnap.data() ?? {};
    const serie = posSerie(firma, configSnap.data());
    const emision = {
      electronica: obligacionesSnap.data()?.negocio_popular !== true,
      serie: serie.clave,
      proxima: documentNumberOf(serie, serie.ultimo + 1),
      ambiente: ambienteOf(firma),
      empresa: clean(firma.razon_social) || clean(companySnap.data()?.legalName) || clean(companySnap.data()?.name),
      ruc: clean(companySnap.data()?.ruc),
    };

    const config = configSnap.exists
      ? {
          ...DEFAULT_POS_CONFIG,
          ...configSnap.data(),
        }
      : DEFAULT_POS_CONFIG;

    const clientes = clientesSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        nombre: clean(data.nombre) || clean(data.razon_social),
        ruc: clean(data.ruc),
        email: clean(data.email),
        telefono: clean(data.telefono),
        direccion: clean(data.direccion),
      };
    });

    const productos = productosSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        codigo_principal: clean(data.codigo_principal) || clean(data.codigo) || docSnap.id,
        codigo_auxiliar: clean(data.codigo_auxiliar),
        codigo_barras: clean(data.codigo_barras),
        nombre: clean(data.nombre),
        categoria_nombre: clean(data.categoria_nombre) || clean(data.categoria),
        unidad_medida: clean(data.unidad_medida) || 'unidad',
        presentaciones: readPresentaciones(data),
        cantidad: numberValue(data.cantidad),
        precio_unitario: numberValue(data.precio_unitario),
        es_servicio: isServiceProduct(data),
        tarifa_iva: clean(data.tarifa_iva),
        image_pathname: clean(data.image_pathname) || null,
      };
    });

    return NextResponse.json({ clientes, productos, config, emision });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar datos POS.') },
      { status: 500 }
    );
  }
}
