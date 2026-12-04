import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type IngredientInput = {
  productId: string;
  productCode: string;
  productName: string;
  inventoryUnit: string;
  quantity: number;
  unit: string;
  unitCost: number;
  subtotal: number;
};

const clean = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const money = (value: unknown) => Math.round(numberValue(value) * 10000) / 10000;
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

async function findAccount(
  companyId: string,
  matcher: (account: AccountData) => boolean,
  fallbackType?: string
) {
  const snap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('chart_of_accounts')
    .get();

  const accounts = snap.docs
    .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() as Omit<AccountData, 'id'>) }))
    .filter((account) => account.isActive !== false && account.acceptsEntries !== false);

  const direct = accounts.find(matcher);
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => account.type === fallbackType) ?? null;
}

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (summary, line) => ({
      debe: Math.round((summary.debe + numberValue(line.debe)) * 100) / 100,
      haber: Math.round((summary.haber + numberValue(line.haber)) * 100) / 100,
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.01) {
    throw new Error('El asiento automatico de produccion esta descuadrado.');
  }

  return totals;
}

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
    const ingredients: IngredientInput[] = Array.isArray(body.ingredients)
      ? body.ingredients
          .map((item: any) => ({
            productId: clean(item.productId),
            productCode: clean(item.productCode),
            productName: clean(item.productName),
            inventoryUnit: clean(item.inventoryUnit) || 'unidad',
            quantity: numberValue(item.quantity),
            unit: clean(item.unit) || 'unidad',
            unitCost: money(item.unitCost),
            subtotal: money(item.subtotal),
          }))
          .filter((item: IngredientInput) => item.productId && item.quantity > 0 && item.subtotal >= 0)
      : [];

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
    await requireCompanyPlan(companyId, 'pro', 'Produccion', 'registrar ordenes de produccion');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const finishedProductSnap = await companyRef.collection('productos').doc(finishedProductId).get();
    if (!finishedProductSnap.exists) {
      return NextResponse.json({ error: 'El producto terminado no existe.' }, { status: 404 });
    }

    const ingredientSnaps = await Promise.all(
      ingredients.map((ingredient) => companyRef.collection('productos').doc(ingredient.productId).get())
    );
    for (const [index, snap] of ingredientSnaps.entries()) {
      if (!snap.exists) {
        return NextResponse.json(
          { error: `El ingrediente ${ingredients[index].productName || ingredients[index].productId} no existe.` },
          { status: 404 }
        );
      }
    }

    const finishedProduct = finishedProductSnap.data() || {};
    const totalCost = money(ingredients.reduce((sum, ingredient) => sum + ingredient.subtotal, 0));
    const unitCost = quantityProduced > 0 ? money(totalCost / quantityProduced) : 0;

    if (totalCost <= 0) {
      return NextResponse.json(
        { error: 'La orden de produccion debe tener un costo total mayor a cero.' },
        { status: 400 }
      );
    }

    const inventoryAccount = await findAccount(
      companyId,
      (account) => normalize(String(account.name || '')).includes('inventario'),
      'ASSET'
    );
    const productionCreditAccount =
      (await findAccount(
        companyId,
        (account) => {
          const name = normalize(String(account.name || ''));
          return name.includes('materia prima') || name.includes('produccion en proceso');
        }
      )) ??
      (await findAccount(
        companyId,
        (account) => {
          const name = normalize(String(account.name || ''));
          return name.includes('ajuste') && name.includes('inventario');
        },
        'EXPENSE'
      ));

    let status = 'Pendiente de contabilizar';
    let accountingMessage =
      'La orden se guardo, pero no se encontro una configuracion contable suficiente para contabilizarla automaticamente.';
    let linkedJournalEntryId: string | null = null;
    const orderRef = companyRef.collection('production_orders').doc();
    const entryRef = companyRef.collection('journal_entries').doc();
    const auditRef = companyRef.collection('auditoria').doc();

    const lines =
      inventoryAccount && productionCreditAccount
        ? [
            {
              accountId: inventoryAccount.id,
              accountCode: inventoryAccount.code || inventoryAccount.id,
              accountName: inventoryAccount.name || 'Inventario',
              debe: totalCost,
              haber: 0,
            },
            {
              accountId: productionCreditAccount.id,
              accountCode: productionCreditAccount.code || productionCreditAccount.id,
              accountName: productionCreditAccount.name || 'Produccion en proceso',
              debe: 0,
              haber: totalCost,
            },
          ]
        : [];

    const totals = lines.length > 0 ? validateEntry(lines) : null;
    if (lines.length > 0) {
      status = 'Contabilizada';
      linkedJournalEntryId = entryRef.id;
      accountingMessage = `Se genero el asiento contable ${entryRef.id}.`;
    }

    await adminDb.runTransaction(async (tx) => {
      tx.set(orderRef, {
        companyId,
        orderNumber,
        productionDate,
        finishedProductId,
        finishedProductName: `${clean(finishedProduct.codigo_principal)} - ${clean(finishedProduct.nombre)}`,
        quantityProduced,
        productionUnit: clean(body.productionUnit) || 'unidad',
        totalCost,
        unitCost,
        batchNumber: clean(body.batchNumber),
        shift: clean(body.shift),
        formula: clean(body.formula),
        notes: clean(body.notes),
        ingredients,
        status,
        accountingMessage,
        linkedJournalEntryId,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (linkedJournalEntryId && totals) {
        tx.set(entryRef, {
          companyId,
          date: productionDate,
          description: `Produccion ${orderNumber} de ${clean(finishedProduct.nombre)}`,
          status: 'POSTED',
          reference: {
            module: 'produccion',
            operationId: orderRef.id,
            orderNumber,
          },
          ref: {
            module: 'produccion',
            operationId: orderRef.id,
            orderNumber,
          },
          totals,
          lineCount: lines.length,
          isBalanced: true,
          validationErrors: [],
          createdBy: decoded.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        lines.forEach((line) => {
          tx.set(companyRef.collection('journal_lines').doc(), {
            entryId: entryRef.id,
            ...line,
            detalle: `Produccion ${orderNumber}`,
            createdAt: FieldValue.serverTimestamp(),
          });
        });
      }

      tx.set(auditRef, {
        companyId,
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'CREAR',
        module: 'Produccion',
        description: `Registro la orden ${orderNumber} para ${clean(finishedProduct.nombre)} por ${totalCost.toFixed(2)} con estado ${status}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      orderId: orderRef.id,
      orderNumber,
      status,
      accountingMessage,
      linkedJournalEntryId,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar la orden de produccion.') },
      { status: 500 }
    );
  }
}
