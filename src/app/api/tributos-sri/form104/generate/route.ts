import { receivedVatWithheld } from '@/lib/received-withholding-admin';
import { fechaDeValor } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { invoiceHasTaxEffect } from '@/lib/invoice-status';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { taxPaymentAccount } from '@/lib/money-accounts-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  calcularFormulario104,
  type Form104Purchase,
  type Form104Sale,
} from '@/lib/form104';
import {
  calculateDraftMetadata,
  normalizeLines,
  type AccountingLineInput,
} from '@/lib/accounting-admin';
import { recordUsage } from '@/lib/usage-admin';
import { isOpeningDocument } from '@/lib/opening-documents';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type MonthlyIvaSummary = {
  ventas15: number;
  ventas0: number;
  compras15: number;
  compras0: number;
  notasCreditoEmitidas: number;
  notasCreditoRecibidas: number;
  notasDebitoEmitidas: number;
  notasDebitoRecibidas: number;
  facturasCount: number;
  /** Facturas del período que NO se declaran: borradores, pendientes o rechazadas por el SRI. */
  facturasNoAutorizadas: number;
  ventasNoAutorizadas: number;
  comprasCount: number;
  notasCreditoCount: number;
  notasDebitoCount: number;
};

type SourceDetail = {
  id: string;
  type: 'compra' | 'factura' | 'notaCredito' | 'notaDebito';
  document: string;
  thirdParty: string;
  date: string;
  base15: number;
  base0: number;
  iva: number;
  status: string;
  href: string;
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

const findAccount = (
  accounts: AccountData[],
  options: {
    include: string[];
    types?: AccountData['type'][];
  }
) => {
  const include = options.include.map(normalize);
  return (
    accounts.find((account) => {
      const haystack = normalize(`${account.code || ''} ${account.name || ''} ${account.type || ''}`);
      const validType = !options.types || options.types.includes(account.type);
      const acceptsEntries = account.acceptsEntries !== false;
      return account.isActive !== false && acceptsEntries && validType && include.every((term) => haystack.includes(term));
    }) ?? null
  );
};

const makeLine = (
  account: AccountData | null,
  debe: number,
  haber: number
): AccountingLineInput => ({
  accountId: account?.id ?? '',
  accountCode: account?.code ?? account?.id ?? '',
  accountName: account?.name ?? '',
  debe: money(debe),
  haber: money(haber),
});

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
  if (data.excludeFrom104 === true || data.usedForTax === false) return true;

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
    const subtotal = numberValue(data.subtotal ?? data.baseImponible ?? data.base);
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
  const [comprasSnap, facturasSnap, notasCreditoSnap, notasDebitoSnap] = await Promise.all([
    companyRef.collection('compras').get(),
    companyRef.collection('facturas').get(),
    companyRef.collection('notasCredito').get(),
    companyRef.collection('notasDebito').get(),
  ]);

  const summary: MonthlyIvaSummary = {
    ventas15: 0,
    ventas0: 0,
    compras15: 0,
    compras0: 0,
    notasCreditoEmitidas: 0,
    notasCreditoRecibidas: 0,
    notasDebitoEmitidas: 0,
    notasDebitoRecibidas: 0,
    facturasCount: 0,
    facturasNoAutorizadas: 0,
    ventasNoAutorizadas: 0,
    comprasCount: 0,
    notasCreditoCount: 0,
    notasDebitoCount: 0,
  };
  const source: { ventas: Form104Sale[]; compras: Form104Purchase[] } = {
    ventas: [],
    compras: [],
  };
  const sourceDetails: SourceDetail[] = [];
  const purchaseDocumentKeys = new Set<string>();
  const salesDocumentKeys = new Set<string>();

  comprasSnap.docs.forEach((item) => {
    const data = item.data();
    if (isCancelledDocument(data)) return;

    [data.numeroDocumento, data.numeroFactura, data.referencia, item.id]
      .filter(Boolean)
      .forEach((value) => purchaseDocumentKeys.add(normalize(String(value))));

    if (!isDateInPeriod(data.fecha ?? data.fechaCompra ?? data.createdAt, year, monthNumber)) return;

    const bases = splitTaxableAndZeroBases(data, tarifaIva);
    const ivaDocumento = numberValue(data.iva ?? data.ivaTotal);
    summary.compras15 += bases.taxable;
    summary.compras0 += bases.zero;
    summary.comprasCount += 1;
    sourceDetails.push({
      id: item.id,
      type: 'compra',
      document: data.numeroDocumento || data.referencia || item.id,
      thirdParty: data.proveedorNombre || data.proveedorRuc || 'Proveedor',
      date: readTimestampLike(data.fecha ?? data.fechaCompra ?? data.createdAt) || '',
      base15: money(bases.taxable),
      base0: money(bases.zero),
      iva: money(ivaDocumento),
      status: data.documentStatus || data.estado || data.accountingStatus || '',
      href: `/compras/${item.id}`,
    });

    if (Array.isArray(data.items) && data.items.length > 0) {
      data.items.forEach((line: any) => {
        const rate = itemTaxRate(line, tarifaIva);
        const purchaseType = ['local', 'activoFijo', 'importacion', 'sinDerecho', 'rise'].includes(
          String(line.tipoAdquisicion || line.tipo)
        )
          ? line.tipoAdquisicion || line.tipo
          : data.tipoCompra === 'activo'
            ? 'activoFijo'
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
    if (isCancelledDocument(data)) return;

    [data.numeroFactura, data.numeroDocumento, data.secuencial, item.id]
      .filter(Boolean)
      .forEach((value) => salesDocumentKeys.add(normalize(String(value))));

    if (!isDateInPeriod(data.fechaEmision ?? data.fecha ?? data.createdAt, year, monthNumber)) return;

    // Solo se declaran las ventas con validez tributaria: facturas electrónicas AUTORIZADAS
    // por el SRI y facturas físicas o de POS (que no pasan por el SRI). Un borrador, una
    // factura pendiente o una rechazada no se declara; se informa aparte.
    if (!invoiceHasTaxEffect(data)) {
      summary.facturasNoAutorizadas += 1;
      summary.ventasNoAutorizadas = money(summary.ventasNoAutorizadas + numberValue(data.subtotal));
      return;
    }

    const bases = splitTaxableAndZeroBases(data, tarifaIva);
    const ivaDocumento = numberValue(data.iva ?? data.ivaTotal);
    summary.ventas15 += bases.taxable;
    summary.ventas0 += bases.zero;
    summary.facturasCount += 1;
    sourceDetails.push({
      id: item.id,
      type: 'factura',
      document: data.numeroFactura || data.numeroDocumento || data.secuencial || item.id,
      thirdParty: data.clienteNombre || data.clienteRuc || 'Cliente',
      date: readTimestampLike(data.fechaEmision ?? data.fecha ?? data.createdAt) || '',
      base15: money(bases.taxable),
      base0: money(bases.zero),
      iva: money(ivaDocumento),
      status: data.estado || data.estadoPago || data.accountingStatus || '',
      href: `/facturacion/${item.id}`,
    });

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
    // Solo cuentan las notas de crédito con efecto tributario: las autorizadas por el SRI
    // (o las antiguas marcadas como emitidas antes de la emisión electrónica). Un borrador
    // o una nota rechazada no se declara.
    const estadoSri = String(data.estadoSRI || '').toUpperCase();
    const vigente = estadoSri === 'AUTORIZADO' || (!data.claveAcceso && !data.facturaId && data.estado === 'emitida');
    if (!vigente) return;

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
    sourceDetails.push({
      id: item.id,
      type: 'notaCredito',
      document: data.numeroDocumento || data.numeroNotaCredito || item.id,
      thirdParty: data.proveedorNombre || data.clienteNombre || data.ruc || 'Tercero',
      date: readTimestampLike(data.fecha ?? data.createdAt) || '',
      base15: money(bases.taxable),
      base0: money(bases.zero),
      iva: money(numberValue(data.iva ?? data.ivaTotal)),
      status: data.estado || data.accountingStatus || '',
      href: `/notas-credito`,
    });
    summary.notasCreditoCount += 1;
  });

  notasDebitoSnap.docs.forEach((item) => {
    const data = item.data();
    if (!isDateInPeriod(data.issueDate ?? data.fecha ?? data.createdAt, year, monthNumber)) return;
    if (isCancelledDocument(data)) return;

    const bases = splitTaxableAndZeroBases(data, tarifaIva);
    const documentKey = normalize(String(data.relatedDocument || data.numeroDocumento || data.numero || item.id));
    const haystack = normalize(
      [
        data.tipo,
        data.modulo,
        data.origen,
        data.sourceType,
        data.compraId ? 'compra proveedor recibida' : '',
        data.proveedorId ? 'compra proveedor recibida' : '',
        data.facturaId ? 'venta cliente emitida' : '',
        data.clienteId ? 'venta cliente emitida' : '',
      ]
        .filter(Boolean)
        .join(' ')
    );
    const isPurchaseDebitNote =
      haystack.includes('compra') ||
      haystack.includes('proveedor') ||
      haystack.includes('recibida') ||
      purchaseDocumentKeys.has(documentKey);
    const isSaleDebitNote =
      haystack.includes('venta') ||
      haystack.includes('cliente') ||
      haystack.includes('emitida') ||
      salesDocumentKeys.has(documentKey);

    // Una nota de débito emitida a un cliente solo se declara si el SRI la autorizó.
    // Las recibidas de proveedores (compras) no pasan por nuestra emisión.
    const esCompra = isPurchaseDebitNote && !isSaleDebitNote;
    if (!esCompra && String(data.estadoSRI || '').toUpperCase() !== 'AUTORIZADO') return;

    if (esCompra) {
      summary.compras15 += bases.taxable;
      summary.compras0 += bases.zero;
      summary.notasDebitoRecibidas += bases.taxable;
      if (bases.taxable > 0) source.compras.push({ base: bases.taxable, tarifa: normalizeIvaTariff104(tarifaIva), tipo: 'local' });
      if (bases.zero > 0) source.compras.push({ base: bases.zero, tarifa: '0', tipo: 'local' });
    } else {
      summary.ventas15 += bases.taxable;
      summary.ventas0 += bases.zero;
      summary.notasDebitoEmitidas += bases.taxable;
      if (bases.taxable > 0) source.ventas.push({ base: bases.taxable, tarifa: normalizeIvaTariff104(tarifaIva) });
      if (bases.zero > 0) source.ventas.push({ base: bases.zero, tarifa: '0' });
    }

    sourceDetails.push({
      id: item.id,
      type: 'notaDebito',
      document: data.numeroDocumento || data.numero || data.relatedDocument || item.id,
      thirdParty: data.thirdPartyName || data.proveedorNombre || data.clienteNombre || data.thirdPartyRuc || 'Tercero',
      date: readTimestampLike(data.issueDate ?? data.fecha ?? data.createdAt) || '',
      base15: money(bases.taxable),
      base0: money(bases.zero),
      iva: money(numberValue(data.iva ?? data.ivaTotal)),
      status: data.estado || data.sriStatus || data.accountingStatus || '',
      href: '/notas-debito',
    });
    summary.notasDebitoCount += 1;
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
      notasDebitoEmitidas: money(summary.notasDebitoEmitidas),
      notasDebitoRecibidas: money(summary.notasDebitoRecibidas),
    },
    source,
    sourceDetails,
  };
}

async function createDraft(params: {
  companyId: string;
  uid: string;
  date: string;
  description: string;
  operationId: string;
  lines: AccountingLineInput[];
}) {
  const validLines = params.lines.filter(
    (line) => line.accountId && (numberValue(line.debe) > 0 || numberValue(line.haber) > 0)
  );
  const normalizedLines = normalizeLines(validLines);
  const metadata = calculateDraftMetadata(normalizedLines);

  if (!metadata.isBalanced || metadata.validationErrors.length > 0) {
    throw new Error(
      `No se pudo generar ${params.description}: ${metadata.validationErrors.join(' ')}`
    );
  }

  const entryRef = adminDb
    .collection('companies')
    .doc(params.companyId)
    .collection('journal_entries')
    .doc();

  await entryRef.set({
    companyId: params.companyId,
    date: params.date,
    description: params.description,
    status: 'DRAFT',
    ref: {
      module: 'tributos-sri',
      operationId: params.operationId,
    },
    reference: {
      module: 'tributos-sri',
      operationId: params.operationId,
    },
    draftLines: metadata.lines,
    totals: metadata.totals,
    lineCount: metadata.lineCount,
    isBalanced: metadata.isBalanced,
    validationErrors: metadata.validationErrors,
    createdBy: params.uid,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return entryRef.id;
}

async function createForm104Drafts(params: {
  companyId: string;
  uid: string;
  year: number;
  monthNumber: number;
  monthLabel: string;
  result: ReturnType<typeof calcularFormulario104>;
}) {
  const accountsSnap = await adminDb
    .collection('companies')
    .doc(params.companyId)
    .collection('chart_of_accounts')
    .get();
  const accounts: AccountData[] = accountsSnap.docs.map((item) => ({
    id: item.id,
    ...(item.data() as Omit<AccountData, 'id'>),
  }));

  const ivaVentasAccount =
    findAccount(accounts, { include: ['iva', 'ventas'], types: ['LIABILITY'] }) ??
    findAccount(accounts, { include: ['iva', 'cobrado'], types: ['LIABILITY'] });
  const ivaComprasAccount =
    findAccount(accounts, { include: ['iva', 'compras'], types: ['ASSET'] }) ??
    findAccount(accounts, { include: ['credito', 'tributario', 'iva'], types: ['ASSET'] });
  const ivaPagarAccount = findAccount(accounts, {
    include: ['iva', 'pagar'],
    types: ['LIABILITY'],
  });
  const creditoIvaAccount =
    findAccount(accounts, { include: ['credito', 'tributario', 'iva'], types: ['ASSET'] }) ??
    ivaComprasAccount;
  // O-26: la cuenta asignada a «Impuestos del SRI».
  const bancosAccount = await taxPaymentAccount(params.companyId);

  if (!ivaVentasAccount || !ivaComprasAccount) {
    const missing = [
      !ivaVentasAccount && 'IVA en Ventas',
      !ivaComprasAccount && 'IVA en Compras',
    ].filter(Boolean);
    throw new Error(`Faltan cuentas base para el 104: ${missing.join(', ')}.`);
  }

  const monthCode = String(params.monthNumber).padStart(2, '0');
  const liquidationDate = `${params.year}-${monthCode}-28`;
  const ivaVentas = money(params.result.ventas.cas499);
  const ivaCompras = money(params.result.compras.cas564);
  const ivaPagar = money(params.result.resumen.cas902);
  const creditoAcumulado = money(params.result.resumen.cas615);

  const entries: string[] = [];
  const liquidationLines =
    ivaPagar > 0
      ? [
          makeLine(ivaVentasAccount, ivaVentas, 0),
          makeLine(ivaComprasAccount, 0, ivaCompras),
          makeLine(ivaPagarAccount, 0, ivaPagar),
        ]
      : [
          makeLine(ivaVentasAccount, ivaVentas, 0),
          makeLine(creditoIvaAccount, creditoAcumulado, 0),
          makeLine(ivaComprasAccount, 0, ivaCompras),
        ];

  entries.push(
    await createDraft({
      companyId: params.companyId,
      uid: params.uid,
      date: liquidationDate,
      description: `Liquidacion IVA ${params.monthLabel} ${params.year}`,
      operationId: `IVA-${params.year}-${monthCode}-LIQ`,
      lines: liquidationLines,
    })
  );

  if (ivaPagar > 0) {
    if (!ivaPagarAccount || !bancosAccount) {
      const missing = [
        !ivaPagarAccount && 'IVA por Pagar al SRI',
        !bancosAccount && 'Bancos o Caja',
      ].filter(Boolean);
      throw new Error(`Faltan cuentas para el asiento de pago: ${missing.join(', ')}.`);
    }

    entries.push(
      await createDraft({
        companyId: params.companyId,
        uid: params.uid,
        date: liquidationDate,
        description: `Pago IVA SRI ${params.monthLabel} ${params.year}`,
        operationId: `IVA-${params.year}-${monthCode}-PAGO`,
        lines: [
          makeLine(ivaPagarAccount, ivaPagar, 0),
          makeLine(bancosAccount, 0, ivaPagar),
        ],
      })
    );
  }

  return entries;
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
    const shouldSave = Boolean(body.save);
    const shouldCreateDrafts = Boolean(body.createDrafts);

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

    const [{ summary, source, sourceDetails }, retIvaRegistradas] = await Promise.all([
      buildMonthly104(companyId, year, monthNumber, tarifaIva),
      receivedVatWithheld(companyId, year, monthNumber),
    ]);
    // Casillero 609: lo registrado en Cuentas por cobrar, salvo que el usuario escriba otro valor.
    const retIvaRecibidas = body.retIvaRecibidas == null ? retIvaRegistradas : money(body.retIvaRecibidas);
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
              notasDebitoEmitidas: summary.notasDebitoEmitidas,
              notasDebitoRecibidas: summary.notasDebitoRecibidas,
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
              notasDebito: summary.notasDebitoCount,
            },
            sourceDetails,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: decoded.uid,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: decoded.uid,
          },
          { merge: true }
        );
      await recordUsage(companyId, 'declaracion_104');
    }

    const draftEntries = shouldCreateDrafts
      ? await createForm104Drafts({
          companyId,
          uid: decoded.uid,
          year,
          monthNumber,
          monthLabel: monthOptions[monthNumber - 1] ?? monthCode,
          result,
        })
      : [];

    return NextResponse.json({
      success: true,
      summary,
      source,
      sourceDetails,
      result,
      retIvaRegistradas,
      saved: shouldSave,
      draftEntries,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el formulario 104.') },
      { status: 500 }
    );
  }
}
