import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { checkDocumentCenter } from '@/lib/cost-centers-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { applyMovesInTx, kardexConfigRef, postSaleCostSafely } from '@/lib/kardex-admin';
import { addDocCost, type DocCost, type MoveOp } from '@/lib/kardex';
import { accountType, findSalesAccounts, serviceProductIds, splitSalesBase, usableAccounts } from '@/lib/sales-accounts';
import { baseQuantity, linePresentation } from '@/lib/presentations';
import { HttpError } from '@/lib/http-error';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type PosCartItem = {
  productId: string;
  codigo: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  precioUnitario: number;
  ivaPorcentaje: number;
  presentacionId: string;
};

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
const money = (value: unknown) => Math.round(numberValue(value) * 100) / 100;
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

  const accounts: AccountData[] = usableAccounts(
    snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) }))
  );

  // El tipo manda (H-15): una cuenta de caja tiene que ser un activo, aunque otra cuenta diga «caja».
  const direct = accounts.find((account) => (!fallbackType || accountType(account) === fallbackType) && matcher(account));
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => accountType(account) === fallbackType) ?? null;
}

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: money(sum.debe + money(line.debe)),
      haber: money(sum.haber + money(line.haber)),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.01) {
    throw new Error('El asiento automatico de la venta POS esta descuadrado.');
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
    const cliente = body.cliente ?? {};
    const paymentMethod = clean(body.paymentMethod) || 'efectivo';
    const amountReceived = money(body.amountReceived);
    const rawCart = Array.isArray(body.items) ? body.items : [];
    const cart: PosCartItem[] = rawCart
      .map((item: any) => ({
        productId: clean(item.productId),
        codigo: clean(item.codigo),
        nombre: clean(item.nombre),
        unidad: clean(item.unidad) || 'unidad',
        cantidad: numberValue(item.cantidad),
        precioUnitario: money(item.precioUnitario),
        ivaPorcentaje: numberValue(item.ivaPorcentaje),
        presentacionId: clean(item.presentacionId),
      }))
      .filter((item: PosCartItem) => item.productId && item.nombre && item.cantidad > 0 && item.precioUnitario >= 0);

    if (!companyId || cart.length === 0) {
      return NextResponse.json({ error: 'Empresa y detalle de venta son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite registrar ventas POS.'
    );
    await requireCompanyPlan(companyId, 'basic', 'POS Ventas', 'registrar ventas POS');

    // Centro de costo de la venta (ítem 65): sin dato, el de por defecto; '' = sin centro.
    const centro = await checkDocumentCenter(companyId, 'sales', body.centroCostoId);
    if ('error' in centro) return NextResponse.json({ error: centro.error }, { status: 400 });

    const subtotal = money(cart.reduce((sum, item) => sum + item.cantidad * item.precioUnitario, 0));
    const iva = money(
      cart.reduce((sum, item) => sum + item.cantidad * item.precioUnitario * (item.ivaPorcentaje / 100), 0)
    );
    const total = money(subtotal + iva);
    const change = money(amountReceived - total);

    if (total <= 0) {
      return NextResponse.json({ error: 'El total de la venta debe ser mayor a cero.' }, { status: 400 });
    }
    if (paymentMethod === 'efectivo' && amountReceived + 0.000001 < total) {
      return NextResponse.json({ error: 'El efectivo recibido no puede ser menor al total.' }, { status: 400 });
    }

    const debitAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        if (paymentMethod === 'efectivo') return name.includes('efectivo') || name.includes('caja');
        return name.includes('banco');
      },
      'ASSET'
    );
    // Ventas por tarifa e IVA con los mismos criterios que la factura electrónica (H-15).
    const [salesAccounts, servicios] = await Promise.all([
      findSalesAccounts(companyId),
      serviceProductIds(companyId, cart.map((item) => item.productId)),
    ]);
    const revenueAccount = salesAccounts.sales;
    const ivaAccount = salesAccounts.iva;

    if (!debitAccount || !revenueAccount || (iva > 0 && !ivaAccount)) {
      return NextResponse.json(
        { error: 'Faltan cuentas validas para caja/bancos, ingresos o IVA por pagar.' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const configRef = companyRef.collection('config').doc('facturacion_fisica');
    const invoiceRef = companyRef.collection('facturas').doc();
    const entryRef = companyRef.collection('journal_entries').doc();
    const auditRef = companyRef.collection('auditoria').doc();
    const productRefs = cart.map((item) => companyRef.collection('productos').doc(item.productId));
    const date = clean(body.fechaEmision) || hoyEcuador();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > hoyEcuador()) {
      return NextResponse.json({ error: 'La fecha de la venta no es válida o es futura.' }, { status: 400 });
    }
    // Solo un negocio popular (RIMPE) puede vender con nota de venta (H-26).
    if ((await companyRef.collection('config').doc('obligaciones').get()).data()?.negocio_popular !== true) {
      return NextResponse.json({ error: 'Tu empresa debe emitir factura electrónica. Actualiza la página del Punto de venta e intenta de nuevo.' }, { status: 409 });
    }

    const result = await adminDb.runTransaction(async (tx) => {
      const [configSnap, kardexSnap, ...productSnaps] = await Promise.all([
        tx.get(configRef),
        tx.get(kardexConfigRef(companyRef)),
        ...productRefs.map((ref) => tx.get(ref)),
      ]);
      const kardexActivo = kardexSnap.data()?.activo === true;
      const posConfig = {
        ...DEFAULT_POS_CONFIG,
        ...(configSnap.exists ? configSnap.data() : {}),
      };
      const numero = `${posConfig.prefijo}-${String(numberValue(posConfig.secuencial_actual) + 1).padStart(9, '0')}`;

      // Presentación de cada línea según la ficha, y cantidad en unidad base por producto (H-05).
      const formas = cart.map((item, index) => {
        const forma = linePresentation(productSnaps[index].data(), item.presentacionId);
        if (!forma) throw new HttpError(`La presentación elegida de ${item.nombre} ya no existe. Vuelve a elegirla.`, 400, 'PRESENTACION');
        return forma;
      });
      const enBase = cart.map((item, index) => baseQuantity({ cantidad: item.cantidad, ...formas[index] }));
      const pedido = new Map<string, number>();
      cart.forEach((item, index) => pedido.set(item.productId, (pedido.get(item.productId) ?? 0) + enBase[index]));

      if (posConfig.descontar_inventario !== false) {
        productSnaps.forEach((snap, index) => {
          if (!snap.exists) {
            throw new Error(`El producto ${cart[index].nombre} no existe.`);
          }
          const stock = numberValue(snap.data()?.cantidad);
          if (!servicios.has(snap.id) && stock + 0.000001 < (pedido.get(snap.id) ?? 0)) {
            throw new Error(`No hay stock suficiente para vender ${cart[index].nombre}.`);
          }
        });
      }

      const lines = [
        {
          accountId: debitAccount.id,
          accountCode: debitAccount.code || debitAccount.id,
          accountName: debitAccount.name || 'Caja / Bancos',
          debe: total,
          haber: 0,
        },
        ...splitSalesBase(
          salesAccounts,
          cart.map((item) => ({
            base: item.cantidad * item.precioUnitario,
            tarifaIva: item.ivaPorcentaje,
            esServicio: servicios.has(item.productId),
          })),
          Math.round(subtotal * 100)
        ).map((g) => ({
          accountId: g.account.id,
          accountCode: g.account.code || g.account.id,
          accountName: g.account.name || 'Ventas',
          debe: 0,
          haber: g.cents / 100,
          ...(centro.id ? { centroCostoId: centro.id } : {}),
        })),
        ...(iva > 0 && ivaAccount
          ? [
              {
                accountId: ivaAccount.id,
                accountCode: ivaAccount.code || ivaAccount.id,
                accountName: ivaAccount.name || 'IVA por Pagar',
                debe: 0,
                haber: iva,
              },
            ]
          : []),
      ];
      const totals = validateEntry(lines);

      const kardexCosto: DocCost = {};
      if (posConfig.descontar_inventario !== false && kardexActivo) {
        // Kardex (ítem 59): una sola actualización por producto, con un movimiento por línea.
        const porProducto = new Map<string, { snap: (typeof productSnaps)[number]; ops: MoveOp[] }>();
        cart.forEach((item, index) => {
          if (servicios.has(item.productId)) return; // sin stock ni costo (H-17)
          const entry = porProducto.get(item.productId) ?? { snap: productSnaps[index], ops: [] };
          entry.ops.push({
            tipo: 'pos',
            cantidad: enBase[index],
            fecha: date,
            documento: `Nota de venta POS ${numero}`,
            detalle: clean(cliente.nombre) || posConfig.consumidor_final_nombre,
            origen: { module: 'facturas', id: invoiceRef.id },
          });
          porProducto.set(item.productId, entry);
        });
        for (const [, { snap, ops }] of porProducto) {
          const plan = applyMovesInTx(tx, snap, ops, decoded.uid, { updatedAt: FieldValue.serverTimestamp() });
          plan.steps.forEach((step) => addDocCost(kardexCosto, snap.id, step));
        }
      } else if (posConfig.descontar_inventario !== false) {
        // Una sola actualización por producto, aunque esté en varias líneas.
        const vistos = new Set<string>();
        productRefs.forEach((ref, index) => {
          if (servicios.has(ref.id) || vistos.has(ref.id)) return;
          vistos.add(ref.id);
          tx.update(ref, {
            cantidad: Math.round((numberValue(productSnaps[index].data()?.cantidad) - (pedido.get(ref.id) ?? 0)) * 1e6) / 1e6,
            updated_at: new Date().toISOString(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
      }

      tx.set(invoiceRef, {
        numero,
        tipo: 'POS',
        clienteId: clean(cliente.id) === '__consumidor_final__' ? null : clean(cliente.id),
        clienteNombre: clean(cliente.nombre) || posConfig.consumidor_final_nombre,
        clienteIdentificacion: clean(cliente.ruc) || '9999999999999',
        clienteDireccion: clean(cliente.direccion),
        fechaEmision: date,
        subtotal,
        descuentoTotal: 0,
        ivaTotal: iva,
        total,
        estado: 'Emitida',
        estadoPago: 'Pagada',
        estadoSRI: 'No aplica',
        formaPago: paymentMethod,
        montoRecibido: paymentMethod === 'efectivo' ? amountReceived : total,
        cambio: paymentMethod === 'efectivo' ? Math.max(change, 0) : 0,
        origen: 'pos',
        accountingStatus: 'contabilizado',
        journalEntryId: entryRef.id,
        ...(Object.keys(kardexCosto).length ? { kardexCosto } : {}),
        items: cart.map((item, index) => ({
          productoId: item.productId,
          codigo: item.codigo,
          descripcion: item.nombre,
          unidad: formas[index].presentacion ?? item.unidad,
          cantidad: item.cantidad,
          ...formas[index],
          precioUnitario: item.precioUnitario,
          ivaPorcentaje: item.ivaPorcentaje,
          total: money(item.cantidad * item.precioUnitario),
        })),
        companyId,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        configRef,
        {
          ...posConfig,
          secuencial_actual: numberValue(posConfig.secuencial_actual) + 1,
          updated_at: new Date().toISOString(),
          updatedBy: decoded.uid,
        },
        { merge: true }
      );

      tx.set(entryRef, {
        companyId,
        date,
        description: `Venta POS ${numero} a ${clean(cliente.nombre) || posConfig.consumidor_final_nombre}`,
        status: 'POSTED',
        reference: {
          module: 'pos',
          operationId: invoiceRef.id,
        },
        ref: {
          module: 'pos',
          operationId: invoiceRef.id,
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
          detalle: `Venta POS ${numero}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'CREAR',
        module: 'POS',
        description: `Registro venta POS ${numero} por ${total.toFixed(2)}. Asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { invoiceId: invoiceRef.id, entryId: entryRef.id, numero };
    });

    await postSaleCostSafely(companyId, result.invoiceId);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar la venta POS.') },
      { status: error instanceof HttpError ? error.status : 500 }
    );
  }
}
