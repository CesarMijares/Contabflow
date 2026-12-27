import { NextRequest, NextResponse } from 'next/server';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth } from '@/lib/firebase-admin';
import { registerProductionOrder } from '@/lib/production-order';
import { requireActiveSession } from '@/lib/session-guard';

type IngredientInput = { productId: string; productName: string; quantity: number; unit: string };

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

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const orderNumber = clean(body.orderNumber);
    const productionDate = clean(body.productionDate);
    const finishedProductId = clean(body.finishedProductId);
    const quantityProduced = numberValue(body.quantityProduced);
    const productionUnit = clean(body.productionUnit) || 'unidad';
    // El costo no se acepta del navegador: sale del inventario (H-27).
    const ingredients: IngredientInput[] = (Array.isArray(body.ingredients) ? body.ingredients : [])
      .map((item: any) => ({
        productId: clean(item.productId),
        productName: clean(item.productName),
        quantity: numberValue(item.quantity),
        unit: clean(item.unit) || 'unidad',
      }))
      .filter((item: IngredientInput) => item.productId && item.quantity > 0);

    if (!companyId || !orderNumber || !productionDate || !finishedProductId || quantityProduced <= 0 || ingredients.length === 0) {
      return NextResponse.json(
        { error: 'Empresa, orden, fecha, producto terminado, cantidad e ingredientes son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite registrar produccion.'
    );
    await requireActiveSession(request, decoded.uid);
    await requireCompanyPlan(companyId, 'pro', 'Produccion', 'registrar ordenes de produccion', 'produccion');

    const result = await registerProductionOrder({
      companyId,
      uid: decoded.uid,
      userEmail: decoded.email || '',
      orderNumber,
      productionDate,
      finishedProductId,
      quantityProduced,
      productionUnit,
      ingredients,
      batchNumber: clean(body.batchNumber),
      shift: clean(body.shift),
      formula: clean(body.formula),
      notes: clean(body.notes),
    });

    return NextResponse.json({ success: true, orderNumber, ...result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar la orden de produccion.') },
      { status: 500 }
    );
  }
}
