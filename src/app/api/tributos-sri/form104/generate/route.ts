import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  calcularFormulario104,
  type Form104Purchase,
  type Form104Sale,
} from '@/lib/form104';

type MonthlyIvaSummary = {
  ventas15: number;
  ventas0: number;
  compras15: number;
  compras0: number;
  notasCreditoEmitidas: number;
  notasCreditoRecibidas: number;
  facturasCount: number;
  comprasCount: number;
  notasCreditoCount: number;
};

const monthOptions = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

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

const readTimestampLike = (value: any) => {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value.toDate === 'function') {
    return value.toDate().toISOString().slice(0, 10);
  }
  return null;
};

const isDateInPeriod = (value: any, year: number, monthNumber: number) => {
  const normalized = readTimestampLike(value);
  if (!normalized) return false;
  const [rawYear, rawMonth] = normalized.split('-').map(Number);
  return rawYear === year && rawMonth === monthNumber;
};

const isCancelledDocument = (data: any) => {
  const status = normalize(
    [data.estado, data.estadoPago, data.estadoSRI, data.status, data.accountingStatus]
      .filter(Boolean)
      .join(' ')
  );

  return status.includes('anulad') || status.includes('cancel');
};

const itemTaxRate = (item: any, fallbackRate: number) => {
  const rate =
    item.ivaPorcentaje ??
    item.tarifaIva ??
    item.iva ??
    item.taxRate ??
    item.porcentajeIva ??
    fallbackRate;

  return numberValue(rate);
};

const normalizeIvaTariff104 = (rate: number): '0' | '5' | '15' => {
  if (rate <= 0) return '0';
  if (Math.abs(rate - 5) < 0.01) return '5';
  return '15';
};

const itemBaseAmount = (item: any, fallbackRate: number) => {
  const quantity = numberValue(item.cantidad ?? item.quantity);
  const unitPrice = numberValue(item.precioUnitario ?? item.precioCompra ?? item.price);
  const discount = numberValue(item.descuento ?? item.discount);

  if (quantity > 0 && unitPrice >= 0) {
    return Math.max(quantity * unitPrice * (1 - discount / 100), 0);
  }

  const directSubtotal = item.subtotal ?? item.baseImponible ?? item.base;
  if (directSubtotal != null) return Math.max(numberValue(directSubtotal), 0);

  const total = numberValue(item.total);
  const rate = itemTaxRate(item, fallbackRate);
  return rate > 0 ? total / (1 + rate / 100) : total;
};

const splitTaxableAndZeroBases = (data: any, fallbackRate: number) => {
  const items: any[] = Array.isArray(data.items) ? data.items : [];

  if (items.length === 0) {
    const subtotal = numberValue(data.subtotal ?? data.baseImponible);
    const iva = numberValue(data.iva ?? data.ivaTotal);
    return iva > 0 ? { taxable: subtotal, zero: 0 } : { taxable: 0, zero: subtotal };
  }

  return items.reduce<{ taxable: number; zero: number }>(
    (summary, item: any) => {
      const base = itemBaseAmount(item, fallbackRate);
      const rate = itemTaxRate(item, fallbackRate);
      if (rate > 0) {
        summary.taxable += base;
      } else {
        summary.zero += base;
      }
      return summary;
    },
    { taxable: 0, zero: 0 }
  );
};

async function buildMonthly104(companyId: string, year: number, monthNumber: number, tarifaIva: number) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const [comprasSnap, facturasSnap, notasCreditoSnap] = await Promise.all([
    companyRef.collection('compras').get(),
    companyRef.collection('facturas').get(),
    companyRef.collection('notasCredito').get(),
  ]);

  const summary: MonthlyIvaSummary = {
    ventas15: 0,
    ventas0: 0,
    compras15: 0,
    compras0: 0,
    notasCreditoEmitidas: 0,
    notasCreditoRecibidas: 0,
    facturasCount: 0,
    comprasCount: 0,
    notasCreditoCount: 0,
  };
  const source: { ventas: Form104Sale[]; compras: Form104Purchase[] } = {
    ventas: [],
    compras: [],
  };

  comprasSnap.docs.forEach((item) => {
    const data = item.data();
    if (!isDateInPeriod(data.fecha ?? data.fechaCompra ?? data.createdAt, year, monthNumber)) return;
    if (isCancelledDocument(data)) return;

    const bases = splitTaxableAndZeroBases(data, tarifaIva);
    summary.compras15 += bases.taxable;
    summary.compras0 += bases.zero;
    summary.comprasCount += 1;

    if (Array.isArray(data.items) && data.items.length > 0) {
      data.items.forEach((line: any) => {
        const rate = itemTaxRate(line, tarifaIva);
        const purchaseType = ['local', 'activoFijo', 'importacion', 'sinDerecho', 'rise'].includes(
          String(line.tipoAdquisicion || line.tipo)
        )
          ? line.tipoAdquisicion || line.tipo
          : 'local';
        source.compras.push({
          base: itemBaseAmount(line, tarifaIva),
          tarifa: normalizeIvaTariff104(rate),
          tipo: purchaseType,
          sinDerecho: Boolean(line.sinDerecho),
        });
      });
    } else {
      if (bases.taxable > 0) source.compras.push({ base: bases.taxable, tarifa: '15', tipo: 'local' });
      if (bases.zero > 0) source.compras.push({ base: bases.zero, tarifa: '0', tipo: 'local' });
    }
  });

  facturasSnap.docs.forEach((item) => {
    const data = item.data();
    if (!isDateInPeriod(data.fechaEmision ?? data.fecha ?? data.createdAt, year, monthNumber)) return;
    if (isCancelledDocument(data)) return;

    const bases = splitTaxableAndZeroBases(data, tarifaIva);
    summary.ventas15 += bases.taxable;
    summary.ventas0 += bases.zero;
    summary.facturasCount += 1;

    const isCredit = normalize(String(data.estadoPago ?? data.formaPago ?? '')).includes('pendiente');
    if (Array.isArray(data.items) && data.items.length > 0) {
      data.items.forEach((line: any) => {
        const rate = itemTaxRate(line, tarifaIva);
        source.ventas.push({
          base: itemBaseAmount(line, tarifaIva),
          tarifa: normalizeIvaTariff104(rate),
          esCredito: isCredit,
        });
      });
    } else {
      if (bases.taxable > 0) source.ventas.push({ base: bases.taxable, tarifa: '15', esCredito: isCredit });
      if (bases.zero > 0) source.ventas.push({ base: bases.zero, tarifa: '0', esCredito: isCredit });
    }
  });

  notasCreditoSnap.docs.forEach((item) => {
    const data = item.data();
    if (!isDateInPeriod(data.fecha ?? data.createdAt, year, monthNumber)) return;
    if (isCancelledDocument(data)) return;

    const bases = splitTaxableAndZeroBases(data, tarifaIva);
    const haystack = normalize(
      [
        data.tipo,
        data.modulo,
        data.origen,
        data.proveedorId ? 'proveedor compra recibida' : '',
        data.clienteId ? 'cliente venta emitida' : '',
      ]
        .filter(Boolean)
        .join(' ')
    );
    const isPurchaseCreditNote =
      haystack.includes('compra') || haystack.includes('proveedor') || haystack.includes('recibida');

    if (isPurchaseCreditNote) {
      summary.notasCreditoRecibidas += bases.taxable;
      if (bases.taxable > 0) {
        source.compras.push({
          base: 0,
          tarifa: normalizeIvaTariff104(tarifaIva),
          tipo: 'local',
          notaCredito: bases.taxable,
        });
      }
    } else {
      summary.notasCreditoEmitidas += bases.taxable;
      if (bases.taxable > 0) {
        source.ventas.push({
          base: 0,
          tarifa: normalizeIvaTariff104(tarifaIva),
          notaCredito: bases.taxable,
        });
      }
    }
    summary.notasCreditoCount += 1;
  });

  return {
    summary: {
      ...summary,
      ventas15: money(summary.ventas15),
      ventas0: money(summary.ventas0),
      compras15: money(summary.compras15),
      compras0: money(summary.compras0),
      notasCreditoEmitidas: money(summary.notasCreditoEmitidas),
      notasCreditoRecibidas: money(summary.notasCreditoRecibidas),
    },
    source,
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
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const year = Number(body.year);
    const monthNumber = Number(body.month);
    const tarifaIva = numberValue(body.tarifaIva || 15);
    const creditoAnterior = money(body.creditoAnterior);
    const retIvaRecibidas = money(body.retIvaRecibidas);
    const shouldSave = Boolean(body.save);

    if (!companyId || !year || !monthNumber || monthNumber < 1 || monthNumber > 12) {
      return NextResponse.json({ error: 'Empresa, año y mes son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite generar formularios SRI.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Tributos SRI', 'generar el formulario 104');

    const { summary, source } = await buildMonthly104(companyId, year, monthNumber, tarifaIva);
    const monthCode = String(monthNumber).padStart(2, '0');
    const result = calcularFormulario104({
      facturasVentas: source.ventas,
      facturasCompras: source.compras,
      saldoMesAnterior: creditoAnterior,
      retencionesRecibidas: retIvaRecibidas,
      periodo: `${year}-${monthCode}`,
    });

    if (shouldSave) {
      const declarationId = `104-${year}-${monthCode}`;
      const periodLabel = `${monthOptions[monthNumber - 1] ?? monthCode} ${year}`;
      await adminDb
        .collection('companies')
        .doc(companyId)
        .collection('sri_forms')
        .doc(declarationId)
        .set(
          {
            companyId,
            formCode: '104',
            formName: 'IVA mensual',
            periodYear: year,
            periodMonth: monthNumber,
            periodLabel,
            status: 'generated',
            source: 'system',
            esValida: result.esValida,
            validaciones: result.validaciones,
            vencimiento: result.vencimiento,
            resumenEjecutivo: result.resumenEjecutivo,
            casilleros: {
              ventas: result.ventas,
              compras: result.compras,
              resumen: result.resumen,
            },
            values: {
              tarifaIva,
              ventas15: summary.ventas15,
              ventas0: summary.ventas0,
              compras15: summary.compras15,
              compras0: summary.compras0,
              notasCreditoEmitidas: summary.notasCreditoEmitidas,
              notasCreditoRecibidas: summary.notasCreditoRecibidas,
              creditoAnterior,
              retIvaRecibidas,
              ivaVentas: result.ventas.cas499,
              ivaCompras: result.compras.cas564,
              creditoDisponible: result.compras.cas564 + creditoAnterior + retIvaRecibidas,
              ivaPagar: result.resumen.cas902,
              creditoAcumulado: result.resumen.cas615,
              factorProporcionalidad: result.compras.cas563,
              creditoTributarioSugerido: result.compras.cas564_sugerido,
              ivaNoCredito: result.compras.cas565,
            },
            sourceCounters: {
              facturas: summary.facturasCount,
              compras: summary.comprasCount,
              notasCredito: summary.notasCreditoCount,
            },
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: decoded.uid,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: decoded.uid,
          },
          { merge: true }
        );
    }

    return NextResponse.json({
      success: true,
      summary,
      source,
      result,
      saved: shouldSave,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo generar el formulario 104.' },
      { status: 500 }
    );
  }
}
