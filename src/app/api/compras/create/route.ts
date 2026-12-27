import { categoryOfAccount, isFixedAssetAccount, suggestAccounts, validateAsset, type FixedAsset } from '@/lib/fixed-assets';
import { loadAssets } from '@/lib/fixed-assets-admin';
import { NextRequest, NextResponse } from 'next/server';
import { checkDocumentCenter } from '@/lib/cost-centers-admin';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { moneyAccountFor } from '@/lib/money-accounts-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { findKardexAccounts, kardexConfigRef, writeMovementsInTx } from '@/lib/kardex-admin';
import { planMoves, r2 } from '@/lib/kardex';
import { buscarCompraDuplicada } from '@/lib/compra-duplicada';
import { findPayableAccount, isServiceProduct } from '@/lib/sales-accounts';
import { baseQuantity, lineFactor, linePresentation, readPresentaciones, type LinePresentation } from '@/lib/presentations';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type PurchaseLineInput = {
  productId?: string;
  codigo?: string;
  nombre?: string;
  unidad?: string;
  cantidad: number;
  precioCompra: number;
  precioVenta: number;
  ivaPorcentaje: number;
  isNewProduct?: boolean;
  presentacionId?: unknown;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const normalizeDocumentNumber = (value: unknown) => String(value || '').trim().slice(0, 18);
const clean = (value: unknown) => String(value ?? '').trim();
const cleanProductCode = (value: unknown, fallback: string) => {
  const code = clean(value).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 25);
  return code || fallback.slice(0, 25);
};

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: roundMoney(sum.debe + numberValue(line.debe)),
      haber: roundMoney(sum.haber + numberValue(line.haber)),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.01) {
    throw new Error('El asiento automatico de la compra esta descuadrado.');
  }

  return totals;
}

async function ensureOcrCategory(
  companyRef: FirebaseFirestore.DocumentReference,
  uid: string
) {
  const categoriesSnap = await companyRef.collection('product_categories').get();
  const existing = categoriesSnap.docs.find((docSnap) => {
    const data = docSnap.data();
    return normalize(String(data.nombre || '')) === 'compras ocr';
  });

  if (existing) {
    const data = existing.data();
    return { id: existing.id, nombre: clean(data.nombre) || 'Compras OCR' };
  }

  const categoryRef = companyRef.collection('product_categories').doc();
  await categoryRef.set({
    nombre: 'Compras OCR',
    descripcion: 'Productos creados automaticamente desde facturas escaneadas.',
    created_at: new Date().toISOString(),
    createdBy: uid,
    updated_at: new Date().toISOString(),
  });

  return { id: categoryRef.id, nombre: 'Compras OCR' };
}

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

  const accounts: AccountData[] = snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) }))
    .filter((account) => account.isActive !== false && account.acceptsEntries !== false);

  const direct = accounts.find(matcher);
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => account.type === fallbackType) ?? null;
}

function ventaPorForma(product: FirebaseFirestore.DocumentData, lines: { precioVenta: number; forma: LinePresentation }[]) {
  const base = [...lines].reverse().find((l) => !l.forma.presentacionId);
  const porId = new Map(lines.filter((l) => l.forma.presentacionId).map((l) => [l.forma.presentacionId, l.precioVenta]));
  return {
    ...(base ? { precio_unitario: base.precioVenta } : {}),
    ...(porId.size
      ? { presentaciones: readPresentaciones(product).map((p) => (porId.has(p.id) ? { ...p, precio: porId.get(p.id)! } : p)) }
      : {}),
  };
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decoded.uid);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const proveedor = body.proveedor ?? {};
    const fecha = String(body.fecha || '').trim();
    const numeroDocumento = normalizeDocumentNumber(body.numeroDocumento);
    const formaPago = String(body.formaPago || 'credito').trim();
    const paymentDetails = body.paymentDetails ?? {};
    const imageData = body.facturaImagen ?? {};
    const items: PurchaseLineInput[] = Array.isArray(body.items) ? body.items : [];
    // Ítem 65: "mercaderia" va a Inventario (como siempre); "gasto" va a una cuenta de gasto con su
    // centro de costo y no mueve stock ni crea productos.
    // "activo" (H-23) va a una cuenta de activo fijo y, si se pide, se agrega a Activos fijos.
    const tipoCompra: 'mercaderia' | 'gasto' | 'activo' = ['gasto', 'activo'].includes(body.tipoCompra) ? body.tipoCompra : 'mercaderia';
    const esActivo = tipoCompra === 'activo';
    const esGasto = tipoCompra === 'gasto';
    const sinInventario = esGasto || esActivo;

    if (!companyId || !proveedor.id || !fecha || items.length === 0) {
      return NextResponse.json(
        { error: 'Empresa, proveedor, fecha e items son obligatorios.' },
        { status: 400 }
      );
    }

    if (formaPago === 'transferencia' && !clean(paymentDetails.reference)) {
      return NextResponse.json(
        { error: 'El número de referencia es obligatorio para pagos por transferencia.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite registrar compras.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Compras', 'registrar compras');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const ocrCategory = sinInventario ? { id: '', nombre: '' } : await ensureOcrCategory(companyRef, decoded.uid);

    const validLines = items
      .map((line) => {
        if (sinInventario) {
          // Concepto de gasto o activo: sin producto ni precio de venta.
          return {
            productId: '',
            isNewProduct: false,
            codigo: '',
            nombre: clean(line.nombre).slice(0, 120),
            unidad: esActivo ? 'unidad' : clean(line.unidad).slice(0, 30) || 'servicio',
            cantidad: numberValue(line.cantidad),
            precioCompra: numberValue(line.precioCompra),
            precioVenta: 0,
            ivaPorcentaje: numberValue(line.ivaPorcentaje),
            categoryId: '',
            categoryName: '',
            presentacionId: '',
            forma: {} as LinePresentation,
          };
        }
        const providedProductId = clean(line.productId);
        const isNewProduct = line.isNewProduct === true || !providedProductId;
        const generatedRef = isNewProduct ? companyRef.collection('productos').doc() : null;
        const productId = providedProductId || generatedRef?.id || '';
        return {
          productId,
          isNewProduct,
          codigo: cleanProductCode(line.codigo, `OCR-${productId.slice(0, 8).toUpperCase()}`),
          nombre: clean(line.nombre).slice(0, 120),
          unidad: clean(line.unidad).slice(0, 30) || 'unidad',
          cantidad: numberValue(line.cantidad),
          precioCompra: numberValue(line.precioCompra),
          precioVenta: numberValue(line.precioVenta),
          ivaPorcentaje: numberValue(line.ivaPorcentaje),
          categoryId: ocrCategory.id,
          categoryName: ocrCategory.nombre,
          presentacionId: isNewProduct ? '' : clean(line.presentacionId),
          forma: {} as LinePresentation,
        };
      })
      .filter((line) => (sinInventario || line.productId) && line.nombre && line.cantidad > 0 && line.precioCompra >= 0 && line.precioVenta >= 0);

    const subtotal = roundMoney(
      validLines.reduce((sum, line) => sum + line.cantidad * line.precioCompra, 0)
    );
    const iva = roundMoney(
      validLines.reduce(
        (sum, line) => sum + line.cantidad * line.precioCompra * (line.ivaPorcentaje / 100),
        0
      )
    );
    const total = roundMoney(subtotal + iva);

    if (validLines.length === 0 || total <= 0) {
      return NextResponse.json(
        { error: sinInventario ? 'Agrega al menos un concepto con cantidad y valor.' : 'Agrega al menos un producto con cantidad y precio de compra.' },
        { status: 400 }
      );
    }

    // M-22: misma factura por dos vías (SRI/XML/foto/manual) no se registra dos veces.
    if (body.confirmarDuplicado !== true && (numeroDocumento || clean(body.claveAcceso))) {
      const [porNumero, porClave] = await Promise.all([
        numeroDocumento
          ? companyRef.collection('compras').where('numeroDocumento', '==', numeroDocumento).limit(20).get()
          : Promise.resolve(null),
        clean(body.claveAcceso)
          ? companyRef.collection('compras').where('claveAcceso', '==', clean(body.claveAcceso)).limit(5).get()
          : Promise.resolve(null),
      ]);
      const existentes = [...(porNumero?.docs ?? []), ...(porClave?.docs ?? [])].map((d) => ({ id: d.id, ...d.data() }));
      const duplicada = buscarCompraDuplicada(existentes, {
        proveedorId: String(proveedor.id),
        numeroDocumento,
        claveAcceso: clean(body.claveAcceso),
        total,
      });
      if (duplicada) {
        return NextResponse.json(
          {
            error: `Esta compra ya está registrada (${numeroDocumento || 'mismo comprobante'} por ${total.toFixed(2)}). Si de verdad es otra, confirma que quieres registrarla igual.`,
            duplicado: true,
            compraId: duplicada.id,
          },
          { status: 409 }
        );
      }
    }

    // La misma cuenta de inventario que el Kardex (H-09): elegida en su configuración o la que tiene saldo.
    const inventoryAccount = (await findKardexAccounts(companyId, ['inventario'])).inventario ?? null;
    const ivaAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('iva') && (name.includes('compra') || name.includes('credito'));
      },
      'ASSET'
    );
    const accountsPayable = await findPayableAccount(companyId);
    // O-26: de contado sale de la cuenta elegida o de la asignada a «Compras de contado».
    const creditAccount =
      formaPago === 'credito' ? accountsPayable : await moneyAccountFor(companyId, 'compras', formaPago, paymentDetails.cuentaId);

    if ((!sinInventario && !inventoryAccount) || !ivaAccount || !creditAccount) {
      return NextResponse.json(
        { error: 'Faltan cuentas para inventario, IVA en compras o forma de pago.' },
        { status: 400 }
      );
    }

    // Compra de gasto: la cuenta debe ser de gasto y aceptar movimientos; el centro, válido.
    let debitAccount = inventoryAccount as AccountData;
    let centroCostoId = '';
    if (esGasto) {
      const expenseSnap = await companyRef.collection('chart_of_accounts').doc(clean(body.expenseAccountId) || '_').get();
      const expense = expenseSnap.exists ? ({ id: expenseSnap.id, ...(expenseSnap.data() as Omit<AccountData, 'id'>) } as AccountData) : null;
      if (!expense || expense.type !== 'EXPENSE' || expense.isActive === false || expense.acceptsEntries === false) {
        return NextResponse.json({ error: 'Elige una cuenta de gasto que acepte movimientos.' }, { status: 400 });
      }
      const centro = await checkDocumentCenter(companyId, 'purchases', body.centroCostoId);
      if ('error' in centro) return NextResponse.json({ error: centro.error }, { status: 400 });
      debitAccount = expense;
      centroCostoId = centro.id;
    }

    // Compra de activo fijo: su cuenta y, si se pide, un activo por línea listo para depreciarse.
    const activos: Omit<FixedAsset, 'id'>[] = [];
    if (esActivo) {
      const { accounts } = await loadAssets(companyId);
      const cuenta = accounts.find((a) => a.id === clean(body.assetAccountId));
      if (!cuenta || !isFixedAssetAccount(cuenta)) {
        return NextResponse.json({ error: 'Elige una cuenta de activo fijo que acepte movimientos.' }, { status: 400 });
      }
      debitAccount = cuenta as AccountData;
      if (body.activo?.registrar === true) {
        const categoria = categoryOfAccount(cuenta.name);
        const sugeridas = suggestAccounts(categoria, accounts);
        if (!sugeridas.cuentaDepAcumId || !sugeridas.cuentaGastoId) {
          return NextResponse.json(
            { error: 'Tu plan de cuentas no tiene «Depreciación acumulada» o «Gasto de depreciación». Desmarca «Agregarlo también a Activos fijos» o crea esas cuentas.' },
            { status: 400 }
          );
        }
        for (const line of validLines) {
          const checked = validateAsset({
            nombre: line.cantidad > 1 ? `${line.nombre} (${line.cantidad})` : line.nombre,
            categoria,
            fechaUso: fecha,
            costo: roundMoney(line.cantidad * line.precioCompra),
            vidaUtilMeses: body.activo.vidaUtilMeses,
            cuentaActivoId: cuenta.id,
            cuentaDepAcumId: sugeridas.cuentaDepAcumId,
            cuentaGastoId: sugeridas.cuentaGastoId,
            compraRef: numeroDocumento,
          });
          if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
          activos.push(checked.asset);
        }
      }
    }

    const compraRef = companyRef.collection('compras').doc();
    const entryRef = companyRef.collection('journal_entries').doc();
    const now = new Date().toISOString();

    const productGroups = new Map<
      string,
      { ref: FirebaseFirestore.DocumentReference; lines: typeof validLines; isNewProduct: boolean }
    >();
    // Las compras de gasto no tocan productos ni stock.
    (sinInventario ? [] : validLines).forEach((line) => {
      const current = productGroups.get(line.productId);
      if (current) {
        current.lines.push(line);
        current.isNewProduct = current.isNewProduct || line.isNewProduct;
        return;
      }
      productGroups.set(line.productId, {
        ref: companyRef.collection('productos').doc(line.productId),
        lines: [line],
        isNewProduct: line.isNewProduct,
      });
    });
    const existingProductGroups = Array.from(productGroups.values()).filter((group) => !group.isNewProduct);
    const productRefs = existingProductGroups.map((group) => group.ref);
    const productSnaps = await Promise.all(productRefs.map((ref) => ref.get()));

    for (const snap of productSnaps) {
      if (!snap.exists) {
        return NextResponse.json(
          { error: `El producto ${snap.id} no existe o no pertenece a la empresa activa.` },
          { status: 400 }
        );
      }
    }
    const servicio = productSnaps.find((snap) => isServiceProduct(snap.data()));
    if (servicio) {
      return NextResponse.json(
        { error: `«${servicio.data()?.nombre || servicio.id}» es un servicio y no lleva inventario. Regístralo como compra de gasto.` },
        { status: 400 }
      );
    }
    const productSnapById = new Map(productSnaps.map((snap) => [snap.id, snap]));
    // Presentación de cada línea según la ficha (H-05): 100 sacos de 25 kg entran como 2.500 kg.
    for (const line of validLines) {
      if (!line.presentacionId) continue;
      const forma = linePresentation(productSnapById.get(line.productId)?.data(), line.presentacionId);
      if (!forma) {
        return NextResponse.json({ error: `La presentación elegida de ${line.nombre} ya no existe. Vuelve a elegirla.` }, { status: 400 });
      }
      line.forma = forma;
      line.unidad = forma.presentacion ?? line.unidad;
    }

    const lines = [
      {
        accountId: debitAccount.id,
        accountCode: debitAccount.code || debitAccount.id,
        accountName: debitAccount.name || (esActivo ? 'Activo fijo' : esGasto ? 'Gasto' : 'Inventario'),
        debe: subtotal,
        haber: 0,
        ...(centroCostoId ? { centroCostoId } : {}),
      },
      {
        accountId: ivaAccount.id,
        accountCode: ivaAccount.code || ivaAccount.id,
        accountName: ivaAccount.name || 'IVA en compras',
        debe: iva,
        haber: 0,
      },
      {
        accountId: creditAccount.id,
        accountCode: creditAccount.code || creditAccount.id,
        accountName: creditAccount.name || 'Forma de pago',
        debe: 0,
        haber: total,
      },
    ];
    const totals = validateEntry(lines);
    const isCredit = formaPago === 'credito';

    // Kardex (ítem 59): total de cada línea redondeado; la última se lleva el resto para que la suma
    // sea exactamente el subtotal que va a Inventario en el asiento.
    const kardexLineTotals = new Map<(typeof validLines)[number], number>();
    if (!sinInventario) {
      let acumulado = 0;
      validLines.forEach((line, i) => {
        const t = i === validLines.length - 1 ? r2(subtotal - acumulado) : r2(line.cantidad * line.precioCompra);
        acumulado = r2(acumulado + t);
        kardexLineTotals.set(line, t);
      });
    }

    await adminDb.runTransaction(async (tx) => {
      // Lecturas primero (regla de Firestore): el Kardex y la existencia actual de cada producto.
      const kardexActivo = sinInventario ? false : (await tx.get(kardexConfigRef(companyRef))).data()?.activo === true;
      if (kardexActivo) {
        const frescos = await Promise.all(productRefs.map((ref) => tx.get(ref)));
        frescos.forEach((snap) => productSnapById.set(snap.id, snap));
      }

      tx.set(compraRef, {
        proveedorId: proveedor.id,
        proveedorNombre: proveedor.nombre || '',
        proveedorRuc: proveedor.ruc || '',
        fecha,
        numeroDocumento: numeroDocumento || null,
        formaPago,
        paymentDetails: {
          cuentaId: formaPago === 'credito' ? '' : creditAccount.id,
          cuentaNombre: formaPago === 'credito' ? '' : creditAccount.name,
          bankName: formaPago === 'transferencia' && creditAccount && 'etiqueta' in creditAccount ? String(creditAccount.etiqueta) : '',
          reference: formaPago === 'transferencia' ? clean(paymentDetails.reference) : '',
        },
        subtotal,
        iva,
        total,
        tipoCompra,
        ...(esGasto ? { expenseAccountId: debitAccount.id, centroCostoId } : {}),
        ...(esActivo ? { assetAccountId: debitAccount.id } : {}),
        facturaImagenUrl: imageData.url || null,
        facturaImagenPathname: imageData.pathname || null,
        facturaImagenNombre: imageData.nombre || null,
        facturaImagenContentType: imageData.contentType || null,
        estado: isCredit ? 'Pendiente' : 'Pagada',
        pagosTotal: isCredit ? 0 : total,
        saldoPendiente: isCredit ? total : 0,
        accountingStatus: 'contabilizado',
        journalEntryId: entryRef.id,
        journalPostedAt: FieldValue.serverTimestamp(),
        items: validLines.map((line) => ({
          productoId: line.productId || null,
          codigo: line.codigo,
          nombre: line.nombre,
          unidad: line.unidad,
          cantidad: line.cantidad,
          ...line.forma,
          precioCompra: line.precioCompra,
          precioVenta: line.precioVenta,
          ivaPorcentaje: line.ivaPorcentaje,
          subtotal: roundMoney(line.cantidad * line.precioCompra),
        })),
        companyId,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: decoded.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const activo of activos) {
        tx.set(companyRef.collection('activos_fijos').doc(), {
          ...activo,
          compraId: compraRef.id,
          createdBy: decoded.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(entryRef, {
        companyId,
        date: fecha,
        description: `Compra a ${proveedor.nombre || ''}${numeroDocumento ? ` segun ${numeroDocumento}` : ''}`,
        status: 'POSTED',
        reference: {
          module: 'purchases',
          operationId: compraRef.id,
        },
        ref: {
          module: 'purchases',
          operationId: compraRef.id,
        },
        totals,
        lineCount: lines.length,
        isBalanced: true,
        validationErrors: [],
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const line of lines) {
        tx.set(companyRef.collection('journal_lines').doc(), {
          entryId: entryRef.id,
          ...line,
          detalle: `Compra ${numeroDocumento || compraRef.id}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      productGroups.forEach((group, productId) => {
        const line = group.lines[group.lines.length - 1];
        const productSnap = productSnapById.get(productId);
        const product = productSnap?.data() || {};
        const quantityToAdd = group.lines.reduce((sum, item) => sum + baseQuantity({ ...item, ...item.forma }), 0);
        const proveedorIds = Array.from(new Set([...(product.proveedor_ids ?? []), proveedor.id]));
        const proveedorNombres = Array.from(new Set([...(product.proveedor_nombres ?? []), proveedor.nombre || '']));
        const proveedorRucs = proveedor.ruc
          ? Array.from(new Set([...(product.proveedor_rucs ?? []), proveedor.ruc]))
          : product.proveedor_rucs ?? [];

        const kardex = kardexActivo
          ? planMoves(
              { id: productId, data: group.isNewProduct ? { nombre: line.nombre, codigo_principal: line.codigo } : product },
              group.lines.map((item) => ({
                tipo: 'compra' as const,
                cantidad: baseQuantity({ ...item, ...item.forma }),
                costo: item.precioCompra / lineFactor(item.forma),
                total: kardexLineTotals.get(item),
                fecha,
                documento: `Compra ${numeroDocumento || compraRef.id}`,
                detalle: proveedor.nombre || '',
                origen: { module: 'compras', id: compraRef.id },
              }))
            )
          : null;
        if (kardex) writeMovementsInTx(tx, group.ref, kardex.movements, decoded.uid);

        const productPayload = {
          cantidad: numberValue(product.cantidad) + quantityToAdd,
          ...(kardex ? kardex.fields : {}),
          precio_compra_unitario: line.precioCompra / lineFactor(line.forma),
          ultimo_precio_compra: line.precioCompra / lineFactor(line.forma),
          ultima_compra_at: fecha,
          ultimo_proveedor_id: proveedor.id,
          ultimo_proveedor_nombre: proveedor.nombre || '',
          // El precio de venta de una presentación es suyo; el del producto es el de la unidad base.
          ...ventaPorForma(product, group.lines),
          proveedor_ids: proveedorIds,
          proveedor_nombres: proveedorNombres.filter(Boolean),
          proveedor_rucs: proveedorRucs.filter(Boolean),
          proveedor_principal_id: product.proveedor_principal_id || proveedor.id,
          proveedor_principal_nombre: product.proveedor_principal_nombre || proveedor.nombre || '',
          updated_at: now,
        };

        if (group.isNewProduct) {
          tx.set(group.ref, {
            codigo_principal: line.codigo,
            codigo_auxiliar: null,
            nombre: line.nombre,
            categoria_id: line.categoryId,
            categoria_nombre: line.categoryName,
            unidad_medida: line.unidad,
            info_adicional: 'Creado desde OCR de compra.',
            tarifa_iva: String(line.ivaPorcentaje),
            aplica_iva_turismo: false,
            aplica_ice: false,
            codigo_ice: null,
            image_url: null,
            image_pathname: null,
            image_name: null,
            ...productPayload,
            created_at: now,
            createdBy: decoded.uid,
            updatedBy: decoded.uid,
          });
          return;
        }

        tx.update(group.ref, productPayload);
      });

      (sinInventario ? [] : validLines).forEach((line) => {
        tx.set(companyRef.collection('purchase_price_history').doc(), {
          compraId: compraRef.id,
          proveedorId: proveedor.id,
          proveedorNombre: proveedor.nombre || '',
          productoId: line.productId,
          codigo: line.codigo,
          nombre: line.nombre,
          fecha,
          cantidad: line.cantidad,
          ...line.forma,
          precioCompra: line.precioCompra,
          precioVenta: line.precioVenta,
          createdAt: FieldValue.serverTimestamp(),
        });
      });
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Compras',
      description: `Registro compra a ${proveedor.nombre || 'proveedor'} por ${total.toFixed(2)}. Asiento ${entryRef.id}.`,
    });

    return NextResponse.json({
      success: true,
      compraId: compraRef.id,
      entryId: entryRef.id,
      total,
      saldoPendiente: isCredit ? total : 0,
      activosCreados: activos.length,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar la compra.') },
      { status: 500 }
    );
  }
}
