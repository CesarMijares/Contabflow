import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { averageCost, stateOf } from '@/lib/kardex';
import { isServiceProduct } from '@/lib/sales-accounts-core';

const clean = (value: unknown) => String(value ?? '').trim();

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
      'Tu rol no permite consultar produccion.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Produccion', 'consultar ordenes de produccion', 'produccion');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [productsSnap, ordersSnap] = await Promise.all([
      companyRef.collection('productos').orderBy('nombre').get(),
      companyRef.collection('production_orders').orderBy('createdAt', 'desc').get(),
    ]);

    const products = productsSnap.docs.filter((docSnap) => !isServiceProduct(docSnap.data())).map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        codigo_principal: clean(data.codigo_principal),
        nombre: clean(data.nombre),
        // Costo promedio del inventario, no el precio de venta (H-27).
        costo: averageCost(stateOf(data)),
        cantidad: Number(data.cantidad ?? 0),
        info_adicional: clean(data.info_adicional),
        unidad_medida: clean(data.unidad_medida) || 'unidad',
      };
    });

    const orders = ordersSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        orderNumber: clean(data.orderNumber) || docSnap.id,
        productionDate: clean(data.productionDate) || hoyEcuador(),
        finishedProductId: clean(data.finishedProductId),
        finishedProductName: clean(data.finishedProductName),
        quantityProduced: Number(data.quantityProduced ?? 0),
        productionUnit: clean(data.productionUnit) || 'unidad',
        totalCost: Number(data.totalCost ?? 0),
        unitCost: Number(data.unitCost ?? 0),
        status: clean(data.status) || 'Pendiente de contabilizar',
        accountingMessage: clean(data.accountingMessage),
        linkedJournalEntryId: clean(data.linkedJournalEntryId) || null,
        batchNumber: clean(data.batchNumber),
        shift: clean(data.shift),
        formula: clean(data.formula),
        notes: clean(data.notes),
      };
    });

    return NextResponse.json({ products, orders });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar datos de produccion.') },
      { status: 500 }
    );
  }
}
