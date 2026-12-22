import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { moneyAccountsForScreen } from '@/lib/money-accounts-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { isOpeningDocument } from '@/lib/opening-documents';

const readString = (value: unknown) => String(value ?? '').trim();

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = readString(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar compras.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Compras', 'consultar compras');

    const companyRef = adminDb.collection('companies').doc(companyId);
    // Ítem 48: compras por período (campo fecha) en páginas de 50; número exacto en toda la base.
    // solo=lista: siguiente página o cambio de fechas, sin volver a leer catálogos.
    const params = parsePageParams(request.nextUrl.searchParams);
    const numero = String(request.nextUrl.searchParams.get('numero') || '').trim();
    const soloLista = request.nextUrl.searchParams.get('solo') === 'lista';
    const comprasRef = companyRef.collection('compras');
    const page = numero
      ? { docs: (await comprasRef.where('numeroDocumento', '==', numero).get()).docs, nextCursor: null }
      : await pageByDate(comprasRef, 'fecha', params);
    // Las de apertura se ven en Cuentas por pagar, no entre las compras registradas aquí.
    const comprasSnap = { docs: page.docs.filter((d) => !isOpeningDocument(d.data())) };
    const [proveedoresSnap, productosSnap, cuentasSnap] = soloLista
      ? [{ docs: [] }, { docs: [] }, { docs: [] }]
      : await Promise.all([
          companyRef.collection('proveedores').orderBy('nombre').get(),
          companyRef.collection('productos').orderBy('nombre').get(),
          companyRef.collection('chart_of_accounts').orderBy('code').get(),
        ]);

    return NextResponse.json({
      nextCursor: page.nextCursor,
      ...(soloLista ? {} : { cuentasDinero: await moneyAccountsForScreen(companyId) }),
      proveedores: proveedoresSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          nombre: data.nombre ?? data.razon_social ?? '',
          ruc: data.ruc ?? '',
          email: data.email ?? '',
          telefono: data.telefono ?? '',
          estado: data.estado ?? 'Activo',
        };
      }),
      productos: productosSnap.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })),
      cuentas: cuentasSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          code: data.code ?? docSnap.id,
          name: data.name ?? '',
          type: data.type ?? '',
          isActive: data.isActive !== false,
          acceptsEntries: data.acceptsEntries,
        };
      }),
      compras: comprasSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          proveedorId: data.proveedorId,
          proveedorNombre: data.proveedorNombre,
          proveedorRuc: data.proveedorRuc,
          fecha: data.fecha,
          numeroDocumento: data.numeroDocumento,
          subtotal: data.subtotal,
          iva: data.iva,
          total: data.total,
          estado: data.estado,
          documentStatus: data.documentStatus,
          documentCorrectionType: data.documentCorrectionType,
          formaPago: data.formaPago,
          paymentDetails: data.paymentDetails ?? null,
          accountingStatus: data.accountingStatus,
          journalEntryId: data.journalEntryId,
          facturaImagenUrl: data.facturaImagenUrl,
          facturaImagenPathname: data.facturaImagenPathname,
          facturaImagenNombre: data.facturaImagenNombre,
          items: data.items ?? [],
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar compras.') },
      { status: 500 }
    );
  }
}
