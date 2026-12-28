import { NextRequest, NextResponse } from 'next/server';
import { checkDocumentCenter } from '@/lib/cost-centers-admin';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { loadKardexConfig } from '@/lib/kardex-admin';
import { HttpError } from '@/lib/http-error';
import { INVOICE_DRAFT_COUNTER, formatInvoiceDraftNumber, reserveCounter } from '@/lib/document-counter';
import { findSalesAccounts, isServiceProduct } from '@/lib/sales-accounts';
import { PaymentError, dueDate, normalizeInvoicePayment, paymentLabel, type InvoicePayment } from '@/lib/invoice-payment';
import { CONSUMIDOR_FINAL, finalConsumerProblem } from '@/lib/pos-emision';
import { baseQuantity, linePresentation, type LinePresentation } from '@/lib/presentations';

type InvoiceLine = {
  presentacionId?: string;
  forma?: LinePresentation;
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
    let pago: InvoicePayment;
    try {
      pago = normalizeInvoicePayment(body);
    } catch (error) {
      if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
    const formaPago = paymentLabel(pago);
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
          presentacionId: String(item.presentacionId ?? '').trim(),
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

    const problemaCliente = finalConsumerProblem(cliente.ruc, total);
    if (problemaCliente) return NextResponse.json({ error: problemaCliente, code: 'CONSUMIDOR_FINAL' }, { status: 400 });
    // Venta del Punto de venta (H-26): misma factura electrónica, con su punto de emisión.
    const esPos = body.canal === 'pos';
    const recibido = esPos && pago.medio === 'efectivo' ? roundMoney(body.montoRecibido) : 0;
    if (esPos && pago.medio === 'efectivo' && recibido < total) {
      return NextResponse.json({ error: 'El efectivo recibido no alcanza para el total.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite crear facturas.');
    await requireCompanyPlan(companyId, 'basic', 'Facturacion', 'crear facturas');

    // Centro de costo de la venta (ítem 65): sin dato, el de por defecto; '' = sin centro.
    const centro = await checkDocumentCenter(companyId, 'sales', body.centroCostoId);
    if ('error' in centro) return NextResponse.json({ error: centro.error }, { status: 400 });

    // Mismos criterios que el asiento al autorizar (H-15): el tipo de cuenta manda.
    const { receivable: receivableAccount, sales: salesAccount, iva: ivaAccount } = await findSalesAccounts(companyId);

    if (!receivableAccount || !salesAccount || (ivaTotal > 0 && !ivaAccount)) {
      return NextResponse.json(
        { error: 'Faltan cuentas contables para Cuentas por Cobrar, Ventas o IVA en ventas.' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const invoiceRef = companyRef.collection('facturas').doc();
    const auditRef = companyRef.collection('auditoria').doc();
    // Presentación de cada línea, resuelta con la ficha (H-05): define cuánto sale del Kardex.
    const ids = Array.from(new Set(validItems.map((item: InvoiceLine) => item.productoId).filter(Boolean))) as string[];
    const fichas = new Map(
      (await Promise.all(ids.map((id) => companyRef.collection('productos').doc(id).get()))).map((snap) => [snap.id, snap])
    );
    for (const item of validItems) {
      const forma = item.productoId ? linePresentation(fichas.get(item.productoId)?.data(), item.presentacionId) : {};
      if (!forma) {
        return NextResponse.json({ error: `La presentación elegida de ${item.descripcion} ya no existe. Vuelve a elegirla.` }, { status: 400 });
      }
      item.forma = forma;
    }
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
          current.quantity += baseQuantity({ ...item, ...item.forma });
          return;
        }
        productGroups.set(productId, {
          ref: companyRef.collection('productos').doc(productId),
          quantity: baseQuantity({ ...item, ...item.forma }),
          label: item.descripcion || item.codigo || productId,
        });
      });
    const productRefs = Array.from(productGroups.values());
    const permitirStockNegativo = productRefs.length ? (await loadKardexConfig(companyId)).permitirStockNegativo === true : false;
    const productSnaps = productRefs.map(({ ref }) => fichas.get(ref.id)!);

    for (const [index, snap] of productSnaps.entries()) {
      if (!snap.exists) {
        return NextResponse.json(
          { error: `El producto ${productRefs[index].label} no existe o no pertenece a la empresa activa.` },
          { status: 400 }
        );
      }
      // Un servicio no lleva stock (H-17).
      if (!permitirStockNegativo && !isServiceProduct(snap.data()) && numberValue(snap.data()?.cantidad) + 0.000001 < productRefs[index].quantity) {
        return NextResponse.json(
          { error: `No hay stock suficiente para facturar ${productRefs[index].label}.` },
          { status: 400 }
        );
      }
    }

    const numero = await adminDb.runTransaction(async (tx) => {
      // El borrador no mueve stock ni contabiliza: el stock se reserva al emitir y el
      // asiento se hace cuando el SRI autoriza (src/lib/invoice-authorized.ts).
      const counter = await reserveCounter(tx, companyRef, INVOICE_DRAFT_COUNTER);
      const numero = formatInvoiceDraftNumber(counter.value, hoyEcuador().replace(/-/g, ''));
      counter.commit();

      tx.set(invoiceRef, {
        numero,
        clienteId: String(cliente.ruc || '').trim() === CONSUMIDOR_FINAL && cliente.id === '__consumidor_final__' ? '' : cliente.id,
        ...(esPos ? { canal: 'pos', montoRecibido: recibido || total, cambio: recibido ? roundMoney(recibido - total) : 0 } : {}),
        clienteNombre: cliente.nombre || '',
        clienteIdentificacion: cliente.ruc || '',
        clienteEmail: cliente.email || '',
        clienteDireccion: cliente.direccion || '',
        fechaEmision,
        formaPago,
        centroCostoId: centro.id,
        // Condición (contado/crédito), medio y plazo: van al XML y deciden el cobro automático.
        pago,
        fechaVencimiento: dueDate(fechaEmision, pago),
        observaciones,
        subtotal,
        descuentoTotal,
        ivaTotal,
        total,
        cobrosTotal: 0,
        // Sin cuenta por cobrar hasta que el SRI autorice.
        saldoPendiente: 0,
        estado: 'Borrador',
        estadoPago: 'Pendiente',
        estadoSRI: 'No enviado',
        documentoFuenteUrl: documentoFuente.url || null,
        documentoFuentePathname: documentoFuente.pathname || null,
        documentoFuenteNombre: documentoFuente.nombre || null,
        documentoFuenteContentType: documentoFuente.contentType || null,
        accountingStatus: 'pendiente_autorizacion',
        journalEntryId: null,
        stockReservado: false,
        items: validItems.map((item: InvoiceLine) => ({
          productoId: item.productoId || null,
          codigo: item.codigo,
          descripcion: item.descripcion,
          cantidad: item.cantidad,
          ...item.forma,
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

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'CREAR',
        module: 'Facturacion',
        description: `Creo el borrador de factura ${numero} para ${cliente.nombre || 'cliente'} por ${total.toFixed(2)}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return numero;
    });

    return NextResponse.json({
      success: true,
      invoiceId: invoiceRef.id,
      numero,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    // Errores de negocio lanzados dentro de la transacción (p. ej. stock insuficiente).
    if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear la factura.') },
      { status: 500 }
    );
  }
}
