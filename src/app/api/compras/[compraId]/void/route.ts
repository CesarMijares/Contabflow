import { postedByAsset, startMonth, type DepreciationRun } from '@/lib/fixed-assets';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { kardexConfigRef, applyMovesInTx } from '@/lib/kardex-admin';
import { r2, type MoveOp } from '@/lib/kardex';
import { OPENING_DOC_BLOCKED, isOpeningDocument } from '@/lib/opening-documents';
import { baseQuantity, lineFactor } from '@/lib/presentations';
import { lastPurchasePrices, type LastPrice } from '@/lib/purchase-prices';

type Params = { params: Promise<{ compraId: string }> };

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Sin otra compra vigente se usa el costo promedio del Kardex; si tampoco hay, no se toca. */
const ultimoCosto = (ultimo: LastPrice | undefined, promedio = 0) => {
  const costo = ultimo?.precio ?? promedio;
  if (!(costo > 0)) return {};
  return { ultimo_precio_compra: costo, precio_compra_unitario: costo, ultima_compra_at: ultimo?.fecha ?? null };
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const isReversedPayment = (payment: any) =>
  normalize(String(payment.status || payment.estado || '')).includes('revers');

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decoded.uid);
    const { compraId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = String(body.companyId || '').trim();
    const reason = String(body.reason || '').trim();

    if (!companyId || !compraId) {
      return NextResponse.json(
        { error: 'companyId y compraId son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite anular compras.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Compras', 'anular compras');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const compraRef = companyRef.collection('compras').doc(compraId);
    const compraSnap = await compraRef.get();

    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'Compra no encontrada.' }, { status: 404 });
    }

    const compra = compraSnap.data() || {};
    if (isOpeningDocument(compra)) return NextResponse.json({ error: OPENING_DOC_BLOCKED }, { status: 400 });
    if (normalize(String(compra.estado || '')).includes('anulad')) {
      return NextResponse.json({ error: 'La compra ya esta anulada.' }, { status: 400 });
    }

    if (compra.liquidacionId || compra.liquidacionEnCursoId) {
      return NextResponse.json(
        {
          error: `La compra está respaldada por la liquidación ${compra.liquidacionNumero || ''} ${compra.liquidacionId ? 'autorizada por el SRI' : 'en proceso en el SRI'}. Anúlala primero en el portal del SRI.`,
        },
        { status: 400 }
      );
    }

    // Una retención autorizada por el SRI no desaparece al anular la compra.
    if (compra.retencionId || Number(compra.retencionesTotal) > 0) {
      return NextResponse.json(
        {
          error: `La compra tiene la retención ${compra.retencionNumero || ''} autorizada por el SRI. Anúlala primero en el portal del SRI y regístralo antes de anular la compra.`,
        },
        { status: 400 }
      );
    }

    const paymentsSnap = await companyRef
      .collection('payments_payable')
      .where('compraId', '==', compraId)
      .get();
    const activePayments = paymentsSnap.docs.filter((item) => !isReversedPayment(item.data()));
    const activePaid = activePayments.reduce((sum, item) => sum + numberValue(item.data().amount), 0);

    if (roundMoney(activePaid) > 0) {
      return NextResponse.json(
        { error: 'No se puede anular una compra con pagos activos. Reversa los pagos primero.' },
        { status: 400 }
      );
    }

    // El activo que nació con esta compra deja de depreciarse; si ya se depreció, primero se reversa eso.
    const activosSnap = compra.tipoCompra === 'activo' ? await companyRef.collection('activos_fijos').where('compraId', '==', compraId).get() : null;
    if (activosSnap?.size) {
      const depreciado = postedByAsset((await companyRef.collection('depreciaciones').get()).docs.map((d) => d.data() as DepreciationRun));
      if (activosSnap.docs.some((d) => (depreciado.get(d.id) ?? 0) > 0)) {
        return NextResponse.json(
          { error: 'El activo de esta compra ya tiene depreciación registrada. Reversa primero esa depreciación en Activos fijos.' },
          { status: 400 }
        );
      }
    }

    const items: Array<{ productoId?: string; cantidad?: number; nombre?: string; precioCompra?: number; subtotal?: number; factor?: number }> = Array.isArray(compra.items)
      ? compra.items
      : [];
    const productGroups = new Map<
      string,
      {
        ref: FirebaseFirestore.DocumentReference;
        quantity: number;
        label: string;
      }
    >();
    items
      .filter((item) => item.productoId && numberValue(item.cantidad) > 0)
      .forEach((item) => {
        const productId = String(item.productoId);
        const current = productGroups.get(productId);
        if (current) {
          current.quantity += baseQuantity(item);
          return;
        }
        productGroups.set(productId, {
          ref: companyRef.collection('productos').doc(productId),
          quantity: baseQuantity(item),
          label: item.nombre || productId,
        });
      });
    const productRefs = Array.from(productGroups.values());

    const originalEntryId = String(compra.journalEntryId || '').trim();
    const reverseEntryRef = originalEntryId ? companyRef.collection('journal_entries').doc() : null;
    const originalLinesSnap = originalEntryId
      ? await companyRef.collection('journal_lines').where('entryId', '==', originalEntryId).get()
      : null;
    const reverseLines =
      originalLinesSnap?.docs.map((lineSnap) => {
        const line = lineSnap.data();
        return {
          accountId: line.accountId || '',
          accountCode: line.accountCode || '',
          accountName: line.accountName || '',
          debe: roundMoney(line.haber),
          haber: roundMoney(line.debe),
          detalle: `Reverso compra ${compra.numeroDocumento || compraId}`,
          // El reverso resta del mismo centro de costo que sumó la compra.
          ...(line.centroCostoId ? { centroCostoId: String(line.centroCostoId) } : {}),
        };
      }) ?? [];
    const totals = reverseLines.reduce(
      (sum, line) => ({
        debe: roundMoney(sum.debe + line.debe),
        haber: roundMoney(sum.haber + line.haber),
      }),
      { debe: 0, haber: 0 }
    );

    if (reverseEntryRef && (reverseLines.length === 0 || Math.abs(totals.debe - totals.haber) > 0.01)) {
      return NextResponse.json(
        { error: 'No se pudo construir el asiento inverso de la compra.' },
        { status: 400 }
      );
    }

    // Kardex (ítem 59): cada línea sale al costo al que entró; la última se lleva el resto del subtotal.
    const conProducto = items.filter((item) => item.productoId && numberValue(item.cantidad) > 0);
    const opsPorProducto = new Map<string, MoveOp[]>();
    let acumulado = 0;
    conProducto.forEach((item, i) => {
      const t = i === conProducto.length - 1 && compra.tipoCompra !== 'gasto' && numberValue(compra.subtotal) > 0
        ? r2(numberValue(compra.subtotal) - acumulado)
        : r2(numberValue(item.cantidad) * numberValue(item.precioCompra));
      acumulado = r2(acumulado + t);
      const ops = opsPorProducto.get(String(item.productoId)) ?? [];
      ops.push({
        tipo: 'compra_anulada',
        cantidad: baseQuantity(item),
        costo: numberValue(item.precioCompra) / lineFactor(item),
        total: t,
        fecha: hoyEcuador(),
        documento: `Compra ${compra.numeroDocumento || compraId} (anulada)`,
        detalle: reason || 'Anulación de la compra',
        origen: { module: 'compras', id: compraId },
      });
      opsPorProducto.set(String(item.productoId), ops);
    });

    // El último costo vuelve al de la compra vigente anterior (H-19).
    const previas = await companyRef.collection('compras').orderBy('fecha', 'desc').limit(300).get();
    const ultimos = lastPurchasePrices(previas.docs.filter((d) => d.id !== compraId).map((d) => d.data()));

    await adminDb.runTransaction(async (tx) => {
      const kardexActivo = productRefs.length ? (await tx.get(kardexConfigRef(companyRef))).data()?.activo === true : false;
      const productSnaps = await Promise.all(productRefs.map(({ ref }) => tx.get(ref)));

      productSnaps.forEach((productSnap, index) => {
        if (!productSnap.exists) {
          throw new Error(`El producto ${productRefs[index].label} no existe.`);
        }

        const stock = numberValue(productSnap.data()?.cantidad);
        const qty = numberValue(productRefs[index].quantity);
        if (stock + 0.000001 < qty) {
          throw new Error(
            `No hay stock suficiente para anular ${productRefs[index].label}.`
          );
        }
      });

      if (reverseEntryRef) {
        tx.set(reverseEntryRef, {
          companyId,
          date: hoyEcuador(),
          description: `Reverso de compra ${compra.numeroDocumento || compraId}`,
          status: 'POSTED',
          reference: {
            module: 'purchase_void',
            operationId: compraId,
            originalEntryId,
          },
          ref: {
            module: 'purchase_void',
            operationId: compraId,
            originalEntryId,
          },
          totals,
          lineCount: reverseLines.length,
          isBalanced: true,
          validationErrors: [],
          createdBy: decoded.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        reverseLines.forEach((line) => {
          tx.set(companyRef.collection('journal_lines').doc(), {
            entryId: reverseEntryRef.id,
            ...line,
            createdAt: FieldValue.serverTimestamp(),
          });
        });
      }

      productRefs.forEach(({ ref, quantity }, index) => {
        if (kardexActivo) {
          const plan = applyMovesInTx(tx, productSnaps[index], opsPorProducto.get(ref.id) ?? [], decoded.uid, { updatedAt: FieldValue.serverTimestamp() });
          tx.update(ref, ultimoCosto(ultimos.get(ref.id), Number(plan.fields.costo_promedio)));
          return;
        }
        tx.update(ref, {
          cantidad: numberValue(productSnaps[productRefs.findIndex((entry) => entry.ref.path === ref.path)].data()?.cantidad) - quantity,
          ...ultimoCosto(ultimos.get(ref.id)),
          updated_at: new Date().toISOString(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      activosSnap?.docs.forEach((d) =>
        tx.update(d.ref, { bajaDesde: startMonth(String(d.data().fechaUso)), updatedAt: FieldValue.serverTimestamp() })
      );

      tx.update(compraRef, {
        estado: 'Anulada',
        accountingStatus: reverseEntryRef ? 'reversado' : 'anulado',
        reverseEntryId: reverseEntryRef?.id ?? null,
        reversalJournalEntryId: reverseEntryRef?.id ?? null,
        voidedAt: FieldValue.serverTimestamp(),
        voidedBy: decoded.uid,
        voidReason: reason || null,
        canceledAt: FieldValue.serverTimestamp(),
        canceledBy: decoded.uid,
        pagosTotal: 0,
        saldoPendiente: 0,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: decoded.uid,
      });
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ANULAR',
      module: 'Compras',
      description: `Anulo compra ${compra.numeroDocumento || compraId}${reverseEntryRef ? ` con reverso ${reverseEntryRef.id}` : ''}.`,
    });

    return NextResponse.json({
      success: true,
      compraId,
      reverseEntryId: reverseEntryRef?.id ?? null,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo anular la compra.') },
      { status: 500 }
    );
  }
}
