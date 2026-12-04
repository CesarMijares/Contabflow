import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { HttpError } from '@/lib/http-error';
import { INVOICE_DRAFT_COUNTER, formatInvoiceDraftNumber, reserveCounter } from '@/lib/document-counter';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type InvoiceLine = {
  productoId: string | null;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  tarifaIva: number;
  base: number;
  iva: number;
  total: number;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const normalizeText = (value: string) =>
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

  const accounts: AccountData[] = snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) }))
    .filter((account) => account.isActive !== false && account.acceptsEntries !== false);

  const direct = accounts.find(matcher);
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => account.type === fallbackType) ?? null;
}

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + roundMoney(line.debe),
      haber: sum.haber + roundMoney(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.01) {
    throw new Error('El asiento automatico de la factura esta descuadrado.');
  }

  return totals;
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
    const cliente = body.cliente ?? {};
    const fechaEmision = String(body.fechaEmision || '').trim();
    const formaPago = String(body.formaPago || '').trim();
    const observaciones = String(body.observaciones || '').trim();
    const documentoFuente = body.documentoFuente ?? {};
    const items = Array.isArray(body.items) ? body.items : [];

    const validItems: InvoiceLine[] = items
      .map((item: any) => {
        const cantidad = numberValue(item.cantidad);
        const precioUnitario = numberValue(item.precioUnitario);
        const descuento = Math.min(Math.max(numberValue(item.descuento), 0), 100);
        const tarifaIva = Math.max(numberValue(item.tarifaIva), 0);
        const base = roundMoney(cantidad * precioUnitario * (1 - descuento / 100));
        const iva = roundMoney(base * (tarifaIva / 100));
        return {
          productoId: item.productoId ? String(item.productoId).trim() : null,
          codigo: String(item.codigo || '').trim(),
          descripcion: String(item.descripcion || '').trim(),
          cantidad,
          precioUnitario,
          descuento,
          tarifaIva,
          base,
          iva,
          total: roundMoney(base + iva),
        };
      })
      .filter((item: InvoiceLine) => item.cantidad > 0 && item.precioUnitario >= 0 && item.descripcion);

    const subtotal = roundMoney(validItems.reduce((sum: number, item: InvoiceLine) => sum + item.base, 0));
    const descuentoTotal = roundMoney(
      validItems.reduce(
        (sum: number, item: InvoiceLine) =>
          sum + item.cantidad * item.precioUnitario * (item.descuento / 100),
        0
      )
    );
    const ivaTotal = roundMoney(validItems.reduce((sum: number, item: InvoiceLine) => sum + item.iva, 0));
    const total = roundMoney(subtotal + ivaTotal);

    if (fechaEmision && fechaEmision.slice(0, 10) > hoyEcuador()) {
      return NextResponse.json(
        { error: `La fecha de emisión no puede ser posterior a hoy en Ecuador (${hoyEcuador()}).` },
        { status: 400 }
      );
    }

    if (!companyId || !cliente.id || !fechaEmision || validItems.length === 0 || total <= 0) {
      return NextResponse.json(
        { error: 'Empresa, cliente, fecha, detalle y total son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite crear facturas.');
    await requireCompanyPlan(companyId, 'basic', 'Facturacion', 'crear facturas');

    const receivableAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('cuentas por cobrar') || name.includes('clientes');
      },
      'ASSET'
    );
    const salesAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('ventas') || name.includes('ingresos');
      },
      'INCOME'
    );
    const ivaAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('iva') && (name.includes('venta') || name.includes('pagar'));
      },
      'LIABILITY'
    );

    if (!receivableAccount || !salesAccount || (ivaTotal > 0 && !ivaAccount)) {
      return NextResponse.json(
        { error: 'Faltan cuentas contables para Cuentas por Cobrar, Ventas o IVA en ventas.' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const invoiceRef = companyRef.collection('facturas').doc();
    const entryRef = companyRef.collection('journal_entries').doc();
    const auditRef = companyRef.collection('auditoria').doc();
    const productGroups = new Map<
      string,
      { ref: FirebaseFirestore.DocumentReference; quantity: number; label: string }
    >();
    validItems
      .filter((item: InvoiceLine) => item.productoId)
      .forEach((item: InvoiceLine) => {
        const productId = String(item.productoId);
        const current = productGroups.get(productId);
        if (current) {
          current.quantity += item.cantidad;
          return;
        }
        productGroups.set(productId, {
          ref: companyRef.collection('productos').doc(productId),
          quantity: item.cantidad,
          label: item.descripcion || item.codigo || productId,
        });
      });
    const productRefs = Array.from(productGroups.values());
    const productSnaps = await Promise.all(productRefs.map(({ ref }) => ref.get()));

    for (const [index, snap] of productSnaps.entries()) {
      if (!snap.exists) {
        return NextResponse.json(
          { error: `El producto ${productRefs[index].label} no existe o no pertenece a la empresa activa.` },
          { status: 400 }
        );
      }
      if (numberValue(snap.data()?.cantidad) + 0.000001 < productRefs[index].quantity) {
        return NextResponse.json(
          { error: `No hay stock suficiente para facturar ${productRefs[index].label}.` },
          { status: 400 }
        );
      }
    }

    const lines = [
      {
        accountId: receivableAccount.id,
        accountCode: receivableAccount.code || receivableAccount.id,
        accountName: receivableAccount.name || 'Cuentas por Cobrar',
        debe: total,
        haber: 0,
      },
      {
        accountId: salesAccount.id,
        accountCode: salesAccount.code || salesAccount.id,
        accountName: salesAccount.name || 'Ventas',
        debe: 0,
        haber: subtotal,
      },
      ...(ivaTotal > 0 && ivaAccount
        ? [
            {
              accountId: ivaAccount.id,
              accountCode: ivaAccount.code || ivaAccount.id,
              accountName: ivaAccount.name || 'IVA en ventas',
              debe: 0,
              haber: ivaTotal,
            },
          ]
        : []),
    ];
    const totals = validateEntry(lines);

    const numero = await adminDb.runTransaction(async (tx) => {
      // Lecturas primero (regla de Firestore): contador y stock actualizado.
      const counter = await reserveCounter(tx, companyRef, INVOICE_DRAFT_COUNTER);
      const freshProductSnaps = await Promise.all(productRefs.map(({ ref }) => tx.get(ref)));
      freshProductSnaps.forEach((snap, index) => {
        if (!snap.exists || numberValue(snap.data()?.cantidad) + 0.000001 < productRefs[index].quantity) {
          throw new HttpError(`No hay stock suficiente para facturar ${productRefs[index].label}.`, 400, 'STOCK_INSUFICIENTE');
        }
      });
      const numero = formatInvoiceDraftNumber(counter.value, hoyEcuador().replace(/-/g, ''));
      counter.commit();

      tx.set(invoiceRef, {
        numero,
        clienteId: cliente.id,
        clienteNombre: cliente.nombre || '',
        clienteIdentificacion: cliente.ruc || '',
        clienteEmail: cliente.email || '',
        clienteDireccion: cliente.direccion || '',
        fechaEmision,
        formaPago,
        observaciones,
        subtotal,
        descuentoTotal,
        ivaTotal,
        total,
        cobrosTotal: 0,
        saldoPendiente: total,
        estado: 'Borrador',
        estadoPago: 'Pendiente',
        estadoSRI: 'No enviado',
        documentoFuenteUrl: documentoFuente.url || null,
        documentoFuentePathname: documentoFuente.pathname || null,
        documentoFuenteNombre: documentoFuente.nombre || null,
        documentoFuenteContentType: documentoFuente.contentType || null,
        accountingStatus: 'contabilizado',
        journalEntryId: entryRef.id,
        items: validItems.map((item: InvoiceLine) => ({
          productoId: item.productoId || null,
          codigo: item.codigo,
          descripcion: item.descripcion,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          descuento: item.descuento,
          tarifaIva: item.tarifaIva,
          base: item.base,
          iva: item.iva,
          total: item.total,
        })),
        companyId,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(entryRef, {
        companyId,
        date: fechaEmision,
        description: `Factura a cliente ${cliente.nombre || ''} ${numero}`,
        status: 'POSTED',
        reference: {
          module: 'facturacion',
          operationId: invoiceRef.id,
        },
        ref: {
          module: 'facturacion',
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

      for (const line of lines) {
        tx.set(companyRef.collection('journal_lines').doc(), {
          entryId: entryRef.id,
          ...line,
          detalle: `Factura ${numero}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      productRefs.forEach(({ ref, quantity }, index) => {
        tx.update(ref, {
          cantidad: numberValue(freshProductSnaps[index].data()?.cantidad) - quantity,
          updated_at: new Date().toISOString(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'CREAR',
        module: 'Facturacion',
        description: `Creo factura ${numero} para ${cliente.nombre || 'cliente'} por ${total.toFixed(2)} con asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return numero;
    });

    return NextResponse.json({
      success: true,
      invoiceId: invoiceRef.id,
      entryId: entryRef.id,
      numero,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear la factura.') },
      { status: 500 }
    );
  }
}
