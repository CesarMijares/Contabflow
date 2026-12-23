import { fechaDeValor, hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { isOpeningDocument } from '@/lib/opening-documents';
import { readPresentaciones } from '@/lib/presentations';

const toDateString = (value: any) => fechaDeValor(value) ?? hoyEcuador();

const toNumber = (value: unknown) => {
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
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar facturación.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Facturación', 'consultar facturas');

    const companyRef = adminDb.collection('companies').doc(companyId);
    // Ítem 48: facturas por período en páginas de 50; número exacto en toda la base.
    // solo=lista: siguiente página o cambio de período, sin volver a leer catálogos.
    const params = parsePageParams(request.nextUrl.searchParams);
    const numero = String(request.nextUrl.searchParams.get('numero') || '').trim();
    const soloLista = request.nextUrl.searchParams.get('solo') === 'lista';
    const facturasRef = companyRef.collection('facturas');
    const page = numero
      ? { docs: (await facturasRef.where('numero', '==', numero).get()).docs, nextCursor: null }
      : await pageByDate(facturasRef, 'fechaEmision', params);
    const [companySnap, issuerSnap, clientsSnap, productsSnap] = soloLista
      ? [null, null, null, null]
      : await Promise.all([
          companyRef.get(),
          companyRef.collection('config').doc('perfil_firma').get(),
          companyRef.collection('clientes').orderBy('nombre').get(),
          companyRef.collection('productos').orderBy('nombre').get(),
        ]);

    const companyData = companySnap?.exists ? companySnap.data() || {} : {};
    const issuerData = issuerSnap?.exists ? issuerSnap.data() || {} : {};

    const empresa = companySnap?.exists
      ? {
          ...companyData,
          name:
            issuerData.nombre_comercial ||
            issuerData.razon_social ||
            companyData.name ||
            companyData.legalName ||
            '',
          ruc: issuerData.ruc || companyData.ruc || '',
          direccion: issuerData.direccion_matriz || companyData.direccion || '',
          sriIssuer: {
            ...(companyData.sriIssuer || {}),
            razon_social:
              issuerData.razon_social || companyData.sriIssuer?.razon_social || '',
            nombre_comercial:
              issuerData.nombre_comercial || companyData.sriIssuer?.nombre_comercial || '',
            direccion_matriz:
              issuerData.direccion_matriz || companyData.sriIssuer?.direccion_matriz || '',
          },
        }
      : null;

    // Las de apertura se ven en Cuentas por cobrar, no entre las facturas emitidas aquí.
    const facturas = page.docs.filter((d) => !isOpeningDocument(d.data())).map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        numero: data.numero ?? docSnap.id,
        clienteId: data.clienteId ?? null,
        clienteNombre: data.clienteNombre ?? 'Sin cliente',
        clienteIdentificacion: data.clienteIdentificacion ?? '',
        notasCreditoTotal: toNumber(data.notasCreditoTotal),
        fechaEmision: toDateString(data.fechaEmision),
        total: toNumber(data.total),
        estado: data.estado ?? 'Borrador',
        estadoPago: data.estadoPago ?? 'Pendiente',
        estadoSRI: data.estadoSRI ?? 'No enviado',
        sriProximoReintento:
          typeof data.sriReintento?.proximo?.toDate === 'function'
            ? data.sriReintento.proximo.toDate().toISOString()
            : null,
        sriRequiereRevision: data.sriRequiereRevision === true,
        documentoFuenteNombre: data.documentoFuenteNombre ?? null,
        documentoFuentePathname: data.documentoFuentePathname ?? null,
      };
    });

    const clientes = (clientsSnap?.docs ?? []).map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        nombre: data.nombre ?? '',
        ruc: data.ruc ?? '',
        email: data.email ?? '',
        telefono: data.telefono ?? '',
        direccion: data.direccion ?? '',
      };
    });

    const productos = (productsSnap?.docs ?? []).map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        codigo_principal: data.codigo_principal ?? '',
        codigo_barras: data.codigo_barras ?? '',
        nombre: data.nombre ?? '',
        precio_unitario: toNumber(data.precio_unitario),
        tarifa_iva: data.tarifa_iva ?? '0',
        unidad_medida: data.unidad_medida ?? 'unidad',
        presentaciones: readPresentaciones(data),
        info_adicional: data.info_adicional ?? '',
      };
    });

    if (soloLista) return NextResponse.json({ facturas, nextCursor: page.nextCursor });
    return NextResponse.json({ empresa, facturas, clientes, productos, nextCursor: page.nextCursor });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar la información de facturación.') },
      { status: 500 }
    );
  }
}
