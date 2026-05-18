import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type PurchaseLineInput = {
  productId: string;
  codigo?: string;
  nombre?: string;
  unidad?: string;
  cantidad: number;
  precioCompra: number;
  precioVenta: number;
  ivaPorcentaje: number;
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
    const imageData = body.facturaImagen ?? {};
    const items: PurchaseLineInput[] = Array.isArray(body.items) ? body.items : [];

    if (!companyId || !proveedor.id || !fecha || items.length === 0) {
      return NextResponse.json(
        { error: 'Empresa, proveedor, fecha e items son obligatorios.' },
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

    const validLines = items
      .map((line) => ({
        productId: String(line.productId || '').trim(),
        codigo: String(line.codigo || '').trim(),
        nombre: String(line.nombre || '').trim(),
        unidad: String(line.unidad || '').trim(),
        cantidad: numberValue(line.cantidad),
        precioCompra: numberValue(line.precioCompra),
        precioVenta: numberValue(line.precioVenta),
        ivaPorcentaje: numberValue(line.ivaPorcentaje),
      }))
      .filter((line) => line.productId && line.cantidad > 0 && line.precioCompra >= 0 && line.precioVenta >= 0);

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
        { error: 'Agrega al menos un producto con cantidad y precio de compra.' },
        { status: 400 }
      );
    }

    const inventoryAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('inventario') || name.includes('mercaderia');
      },
      'ASSET'
    );
    const ivaAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('iva') && (name.includes('compra') || name.includes('credito'));
      },
      'ASSET'
    );
    const accountsPayable = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('cuentas por pagar') || name.includes('proveedores');
      },
      'LIABILITY'
    );
    const cashAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalize(String(account.name || ''));
        return name.includes('caja') || name.includes('efectivo');
      },
      'ASSET'
    );
    const bankAccount = await findAccount(
      companyId,
      (account) => normalize(String(account.name || '')).includes('banco'),
      'ASSET'
    );
    const creditAccount =
      formaPago === 'credito'
        ? accountsPayable
        : formaPago === 'efectivo'
          ? cashAccount
          : bankAccount;

    if (!inventoryAccount || !ivaAccount || !creditAccount) {
      return NextResponse.json(
        { error: 'Faltan cuentas para inventario, IVA en compras o forma de pago.' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const compraRef = companyRef.collection('compras').doc();
    const entryRef = companyRef.collection('journal_entries').doc();
    const now = new Date().toISOString();

    const productGroups = new Map<
      string,
      { ref: FirebaseFirestore.DocumentReference; lines: typeof validLines }
    >();
    validLines.forEach((line) => {
      const current = productGroups.get(line.productId);
      if (current) {
        current.lines.push(line);
        return;
      }
      productGroups.set(line.productId, {
        ref: companyRef.collection('productos').doc(line.productId),
        lines: [line],
      });
    });
    const productRefs = Array.from(productGroups.values()).map((group) => group.ref);
    const productSnaps = await Promise.all(productRefs.map((ref) => ref.get()));

    for (const snap of productSnaps) {
      if (!snap.exists) {
        return NextResponse.json(
          { error: `El producto ${snap.id} no existe o no pertenece a la empresa activa.` },
          { status: 400 }
        );
      }
    }
    const productSnapById = new Map(productSnaps.map((snap) => [snap.id, snap]));

    const lines = [
      {
        accountId: inventoryAccount.id,
        accountCode: inventoryAccount.code || inventoryAccount.id,
        accountName: inventoryAccount.name || 'Inventario',
        debe: subtotal,
        haber: 0,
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

    await adminDb.runTransaction(async (tx) => {
      tx.set(compraRef, {
        proveedorId: proveedor.id,
        proveedorNombre: proveedor.nombre || '',
        proveedorRuc: proveedor.ruc || '',
        fecha,
        numeroDocumento: numeroDocumento || null,
        formaPago,
        subtotal,
        iva,
        total,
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
          productoId: line.productId,
          codigo: line.codigo,
          nombre: line.nombre,
          unidad: line.unidad,
          cantidad: line.cantidad,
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
        const productSnap = productSnapById.get(productId)!;
        const line = group.lines[group.lines.length - 1];
        const product = productSnap.data() || {};
        const quantityToAdd = group.lines.reduce((sum, item) => sum + item.cantidad, 0);
        const proveedorIds = Array.from(new Set([...(product.proveedor_ids ?? []), proveedor.id]));
        const proveedorNombres = Array.from(new Set([...(product.proveedor_nombres ?? []), proveedor.nombre || '']));
        const proveedorRucs = proveedor.ruc
          ? Array.from(new Set([...(product.proveedor_rucs ?? []), proveedor.ruc]))
          : product.proveedor_rucs ?? [];

        tx.update(group.ref, {
          cantidad: numberValue(product.cantidad) + quantityToAdd,
          precio_compra_unitario: line.precioCompra,
          ultimo_precio_compra: line.precioCompra,
          ultima_compra_at: fecha,
          ultimo_proveedor_id: proveedor.id,
          ultimo_proveedor_nombre: proveedor.nombre || '',
          precio_unitario: line.precioVenta,
          proveedor_ids: proveedorIds,
          proveedor_nombres: proveedorNombres.filter(Boolean),
          proveedor_rucs: proveedorRucs.filter(Boolean),
          proveedor_principal_id: product.proveedor_principal_id || proveedor.id,
          proveedor_principal_nombre: product.proveedor_principal_nombre || proveedor.nombre || '',
          updated_at: now,
        });
      });

      validLines.forEach((line) => {
        tx.set(companyRef.collection('purchase_price_history').doc(), {
          compraId: compraRef.id,
          proveedorId: proveedor.id,
          proveedorNombre: proveedor.nombre || '',
          productoId: line.productId,
          codigo: line.codigo,
          nombre: line.nombre,
          fecha,
          cantidad: line.cantidad,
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
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo registrar la compra.' },
      { status: 500 }
    );
  }
}
