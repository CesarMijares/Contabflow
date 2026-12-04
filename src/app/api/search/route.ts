import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type SearchResult = {
  id: string;
  type: 'cliente' | 'proveedor' | 'compra' | 'factura' | 'asiento';
  title: string;
  subtitle: string;
  href: string;
};

const clean = (value: unknown) => String(value ?? '').trim();

const normalize = (value: unknown) =>
  clean(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const includesTerm = (term: string, values: unknown[]) =>
  values.some((value) => normalize(value).includes(term));

const toMoney = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : '0.00';
};

const limitResults = (items: SearchResult[]) => items.slice(0, 8);

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const queryText = normalize(request.nextUrl.searchParams.get('q'));

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    if (queryText.length < 2) {
      return NextResponse.json({ results: [] });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite buscar información de la empresa.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Búsqueda global', 'buscar información');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [clientesSnap, proveedoresSnap, comprasSnap, facturasSnap, entriesSnap] = await Promise.all([
      companyRef.collection('clientes').limit(200).get(),
      companyRef.collection('proveedores').limit(200).get(),
      companyRef.collection('compras').orderBy('createdAt', 'desc').limit(200).get(),
      companyRef.collection('facturas').orderBy('createdAt', 'desc').limit(200).get(),
      companyRef.collection('journal_entries').orderBy('createdAt', 'desc').limit(200).get(),
    ]);

    const clientes = limitResults(
      clientesSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .filter((item: any) => includesTerm(queryText, [item.nombre, item.ruc, item.email, item.telefono]))
        .map((item: any) => ({
          id: item.id,
          type: 'cliente' as const,
          title: item.nombre || 'Cliente sin nombre',
          subtitle: [item.ruc, item.email].filter(Boolean).join(' | '),
          href: `/clientes/editar/${item.id}`,
        }))
    );

    const proveedores = limitResults(
      proveedoresSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .filter((item: any) => includesTerm(queryText, [item.nombre, item.ruc, item.email, item.telefono]))
        .map((item: any) => ({
          id: item.id,
          type: 'proveedor' as const,
          title: item.nombre || 'Proveedor sin nombre',
          subtitle: [item.ruc, item.email].filter(Boolean).join(' | '),
          href: `/proveedores/editar/${item.id}`,
        }))
    );

    const compras = limitResults(
      comprasSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .filter((item: any) =>
          includesTerm(queryText, [
            item.numeroDocumento,
            item.proveedorNombre,
            item.proveedorRuc,
            item.estado,
            item.formaPago,
          ])
        )
        .map((item: any) => ({
          id: item.id,
          type: 'compra' as const,
          title: item.numeroDocumento || item.id,
          subtitle: `${item.proveedorNombre || 'Sin proveedor'} | $${toMoney(item.total)}`,
          href: `/compras/${item.id}`,
        }))
    );

    const facturas = limitResults(
      facturasSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .filter((item: any) =>
          includesTerm(queryText, [
            item.numero,
            item.clienteNombre,
            item.clienteIdentificacion,
            item.estado,
            item.estadoPago,
            item.estadoSRI,
          ])
        )
        .map((item: any) => ({
          id: item.id,
          type: 'factura' as const,
          title: item.numero || item.id,
          subtitle: `${item.clienteNombre || 'Sin cliente'} | $${toMoney(item.total)}`,
          href: `/facturacion/${item.id}`,
        }))
    );

    const asientos = limitResults(
      entriesSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .filter((item: any) =>
          includesTerm(queryText, [item.numero, item.description, item.descripcion, item.reference, item.estado])
        )
        .map((item: any) => ({
          id: item.id,
          type: 'asiento' as const,
          title: item.numero || item.id,
          subtitle: item.description || item.descripcion || item.reference || 'Asiento contable',
          href: `/libro-diario/${item.id}`,
        }))
    );

    return NextResponse.json({
      results: [...clientes, ...proveedores, ...compras, ...facturas, ...asientos].slice(0, 25),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo ejecutar la búsqueda global.') },
      { status: 500 }
    );
  }
}
