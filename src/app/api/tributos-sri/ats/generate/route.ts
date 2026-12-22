import { fechaDeValor } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { invoiceHasTaxEffect } from '@/lib/invoice-status';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { isOpeningDocument } from '@/lib/opening-documents';

type AtsTransaction = {
  id: string;
  tipo: 'compra' | 'venta';
  comprobante: string;
  ruc: string;
  numero: string;
  base15: number;
  base0: number;
  iva: number;
  retIrPct: number;
  retIvaPct: number;
  /** Valores retenidos exactos (comprobante de retención autorizado). */
  retIrValor?: number;
  retIvaValor?: number;
  sustento: string;
};

const numberValue = (value: unknown) => {
  const next = Number(value ?? 0);
  return Number.isFinite(next) ? next : 0;
};

const money = (value: unknown) => Number(numberValue(value).toFixed(2));

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const readTimestampLike = (value: any) => fechaDeValor(value);

const isDateInPeriod = (value: any, year: number, monthNumber: number) => {
  const normalized = readTimestampLike(value);
  if (!normalized) return false;
  const [rawYear, rawMonth] = normalized.split('-').map(Number);
  return rawYear === year && rawMonth === monthNumber;
};

const isCancelledDocument = (data: any) => {
  // Documentos de apertura (H-08): ya se declararon en el sistema anterior.
  if (isOpeningDocument(data)) return true;
  const status = normalize(
    [data.estado, data.estadoPago, data.estadoSRI, data.status, data.accountingStatus]
      .filter(Boolean)
      .join(' ')
  );

  return status.includes('anulad') || status.includes('cancel');
};

const itemTaxRate = (item: any) =>
  numberValue(
    item.ivaPorcentaje ??
      item.tarifaIva ??
      item.iva ??
      item.taxRate ??
      item.porcentajeIva
  );

const itemBaseAmount = (item: any) => {
  const quantity = numberValue(item.cantidad ?? item.quantity);
  const unitPrice = numberValue(item.precioUnitario ?? item.precioCompra ?? item.price);
  const discount = numberValue(item.descuento ?? item.discount);

  if (quantity > 0 && unitPrice >= 0) {
    return Math.max(quantity * unitPrice * (1 - discount / 100), 0);
  }

  const directSubtotal = item.subtotal ?? item.baseImponible ?? item.base;
  if (directSubtotal != null) return Math.max(numberValue(directSubtotal), 0);

  const total = numberValue(item.total);
  const rate = itemTaxRate(item);
  return rate > 0 ? total / (1 + rate / 100) : total;
};

const splitBases = (data: any) => {
  const items: any[] = Array.isArray(data.items) ? data.items : [];

  if (items.length === 0) {
    const subtotal = numberValue(data.subtotal ?? data.baseImponible);
    const iva = numberValue(data.iva ?? data.ivaTotal);
    return {
      base15: iva > 0 ? subtotal : 0,
      base0: iva > 0 ? 0 : subtotal,
      iva,
    };
  }

  return items.reduce(
    (summary, item) => {
      const base = itemBaseAmount(item);
      const rate = itemTaxRate(item);
      if (rate > 0) {
        summary.base15 += base;
        summary.iva += base * (rate / 100);
      } else {
        summary.base0 += base;
      }
      return summary;
    },
    { base15: 0, base0: 0, iva: 0 }
  );
};

const cleanId = (value: unknown) => String(value || '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const year = Number(body.year);
    const monthNumber = Number(body.month);

    if (!companyId || !year || !monthNumber || monthNumber < 1 || monthNumber > 12) {
      return NextResponse.json({ error: 'Empresa, año y mes son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite generar ATS.'
    );
    await requireCompanyPlan(companyId, 'pro', 'ATS Transaccional', 'generar ATS desde el sistema');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [comprasSnap, facturasSnap] = await Promise.all([
      companyRef.collection('compras').get(),
      companyRef.collection('facturas').get(),
    ]);

    const rows: AtsTransaction[] = [];

    comprasSnap.docs.forEach((item) => {
      const data = item.data();
      if (!isDateInPeriod(data.fecha ?? data.fechaCompra ?? data.createdAt, year, monthNumber)) return;
      if (isCancelledDocument(data)) return;

      const bases = splitBases(data);
      rows.push({
        id: `compra-${item.id}`,
        tipo: 'compra',
        comprobante: cleanId(data.tipoComprobante) || '01 - Factura',
        ruc: cleanId(data.proveedorRuc),
        numero: cleanId(data.numeroDocumento) || item.id,
        base15: money(bases.base15),
        base0: money(bases.base0),
        iva: money(numberValue(data.iva) || bases.iva),
        retIrPct: money(data.retIrPct ?? data.retencionIrPct),
        retIvaPct: money(data.retIvaPct ?? data.retencionIvaPct),
        ...(data.retIrValor != null ? { retIrValor: money(data.retIrValor), retIvaValor: money(data.retIvaValor) } : {}),
        sustento: cleanId(data.sustentoTributario) || '01 - Credito tributario IVA',
      });
    });

    facturasSnap.docs.forEach((item) => {
      const data = item.data();
      if (!isDateInPeriod(data.fechaEmision ?? data.fecha ?? data.createdAt, year, monthNumber)) return;
      if (isCancelledDocument(data)) return;
      // Como en el 104: solo ventas autorizadas por el SRI o de POS/físicas.
      if (!invoiceHasTaxEffect(data)) return;

      const bases = splitBases(data);
      rows.push({
        id: `venta-${item.id}`,
        tipo: 'venta',
        comprobante: cleanId(data.tipoComprobante) || '01 - Factura',
        ruc: cleanId(data.clienteIdentificacion),
        numero: cleanId(data.numero) || item.id,
        base15: money(bases.base15),
        base0: money(bases.base0),
        iva: money(numberValue(data.ivaTotal) || bases.iva),
        retIrPct: money(data.retIrPct ?? data.retencionIrPct),
        retIvaPct: money(data.retIvaPct ?? data.retencionIvaPct),
        sustento: cleanId(data.sustentoTributario) || '01 - Ventas locales',
      });
    });

    rows.sort((a, b) => a.tipo.localeCompare(b.tipo) || a.numero.localeCompare(b.numero));

    const summary = rows.reduce(
      (total, row) => {
        const gross = row.base15 + row.base0 + row.iva;
        if (row.tipo === 'compra') total.compras += gross;
        if (row.tipo === 'venta') total.ventas += gross;
        total.iva += row.iva;
        total.retIr += row.retIrValor ?? row.base15 * (row.retIrPct / 100);
        total.retIva += row.retIvaValor ?? row.iva * (row.retIvaPct / 100);
        return total;
      },
      { compras: 0, ventas: 0, iva: 0, retIr: 0, retIva: 0 }
    );

    return NextResponse.json({
      success: true,
      rows,
      summary: {
        compras: money(summary.compras),
        ventas: money(summary.ventas),
        iva: money(summary.iva),
        retIr: money(summary.retIr),
        retIva: money(summary.retIva),
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el ATS.') },
      { status: 500 }
    );
  }
}
