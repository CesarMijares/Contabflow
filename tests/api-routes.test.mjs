import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';

const makeDoc = (id, data) => ({
  id,
  data: () => data,
});

const normalize = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const includesTerm = (term, values) => values.some((value) => normalize(value).includes(term));

const walkSourceFiles = (dir, extensions = new Set(['.ts', '.tsx'])) => {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const path = `${dir}/${entry}`;
    const stat = statSync(path);
    if (stat.isDirectory()) {
      files.push(...walkSourceFiles(path, extensions));
      continue;
    }
    if ([...extensions].some((extension) => path.endsWith(extension))) {
      files.push(path);
    }
  }
  return files;
};

const isCancelledDocument = (data) => {
  const status = [data.estado, data.estadoPago, data.estadoSRI, data.status, data.accountingStatus]
    .filter(Boolean)
    .join(' ');
  const normalized = normalize(status);
  return data.excludeFrom104 === true || data.usedForTax === false || normalized.includes('anulad') || normalized.includes('cancel');
};

const sortByCreatedAtDesc = (docs) =>
  [...docs].sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0));

const mapPurchaseListResponse = ({ proveedores, productos, cuentas, compras }) => ({
  proveedores: proveedores.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      nombre: data.nombre ?? data.razon_social ?? '',
      ruc: data.ruc ?? '',
      email: data.email ?? '',
      telefono: data.telefono ?? '',
      estado: data.estado ?? 'Activo',
    };
  }),
  productos: productos.map((docSnap) => ({
    id: docSnap.id,
    ...docSnap.data(),
  })),
  cuentas: cuentas.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      code: data.code ?? docSnap.id,
      name: data.name ?? '',
      type: data.type ?? '',
      isActive: data.isActive !== false,
      acceptsEntries: data.acceptsEntries,
    };
  }),
  compras: compras.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      proveedorId: data.proveedorId,
      proveedorNombre: data.proveedorNombre,
      proveedorRuc: data.proveedorRuc,
      fecha: data.fecha,
      numeroDocumento: data.numeroDocumento,
      subtotal: data.subtotal,
      iva: data.iva,
      total: data.total,
      estado: data.estado,
      formaPago: data.formaPago,
      accountingStatus: data.accountingStatus,
      journalEntryId: data.journalEntryId,
      facturaImagenUrl: data.facturaImagenUrl,
      facturaImagenPathname: data.facturaImagenPathname,
      facturaImagenNombre: data.facturaImagenNombre,
      items: data.items ?? [],
    };
  }),
});

const numberValue = (value) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const providerPurchaseBalance = (purchase) => {
  if (purchase.saldoPendiente != null) return Math.max(numberValue(purchase.saldoPendiente), 0);
  return Math.max(numberValue(purchase.total) - numberValue(purchase.pagosTotal), 0);
};

const mapProviderPurchasesResponse = (docs, providerId) => {
  const compras = sortByCreatedAtDesc(docs)
    .filter((docSnap) => docSnap.data().proveedorId === providerId)
    .map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        fecha: data.fecha,
        numeroDocumento: data.numeroDocumento,
        total: data.total,
        pagosTotal: data.pagosTotal,
        saldoPendiente: data.saldoPendiente,
        estado: data.estado,
        journalEntryId: data.journalEntryId,
        items: data.items ?? [],
      };
    });

  const totals = compras.reduce(
    (summary, compra) => ({
      count: summary.count + 1,
      totalComprado: summary.totalComprado + numberValue(compra.total),
      totalPagado: summary.totalPagado + numberValue(compra.pagosTotal),
      saldoPendiente: summary.saldoPendiente + providerPurchaseBalance(compra),
    }),
    { count: 0, totalComprado: 0, totalPagado: 0, saldoPendiente: 0 }
  );

  return { compras, totals };
};

const mapClientListResponse = (docs) =>
  docs.map((docSnap) => ({
    id: docSnap.id,
    ...docSnap.data(),
  }));

const mapFacturacionListResponse = ({ company, issuer, facturas, clientes, productos }) => ({
  empresa: {
    ...company,
    name: issuer.nombre_comercial || issuer.razon_social || company.name || company.legalName || '',
    ruc: issuer.ruc || company.ruc || '',
    direccion: issuer.direccion_matriz || company.direccion || '',
    sriIssuer: {
      ...(company.sriIssuer || {}),
      razon_social: issuer.razon_social || company.sriIssuer?.razon_social || '',
      nombre_comercial: issuer.nombre_comercial || company.sriIssuer?.nombre_comercial || '',
      direccion_matriz: issuer.direccion_matriz || company.sriIssuer?.direccion_matriz || '',
    },
  },
  facturas: facturas.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      numero: data.numero ?? docSnap.id,
      clienteNombre: data.clienteNombre ?? 'Sin cliente',
      clienteIdentificacion: data.clienteIdentificacion ?? '',
      fechaEmision: typeof data.fechaEmision === 'string' ? data.fechaEmision.slice(0, 10) : '2026-05-06',
      total: Number(data.total ?? 0),
      estado: data.estado ?? 'Borrador',
      estadoPago: data.estadoPago ?? 'Pendiente',
      estadoSRI: data.estadoSRI ?? 'No enviado',
    };
  }),
  clientes: clientes.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })),
  productos: productos.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })),
});

const mapGlobalSearchResults = ({ term, clientes = [], proveedores = [], compras = [], facturas = [], asientos = [] }) => {
  const queryText = normalize(term);
  return [
    ...clientes
      .filter((item) => includesTerm(queryText, [item.nombre, item.ruc, item.email, item.telefono]))
      .map((item) => ({ type: 'cliente', title: item.nombre, href: `/clientes/editar/${item.id}` })),
    ...proveedores
      .filter((item) => includesTerm(queryText, [item.nombre, item.ruc, item.email, item.telefono]))
      .map((item) => ({ type: 'proveedor', title: item.nombre, href: `/proveedores/editar/${item.id}` })),
    ...compras
      .filter((item) => includesTerm(queryText, [item.numeroDocumento, item.proveedorNombre, item.proveedorRuc]))
      .map((item) => ({ type: 'compra', title: item.numeroDocumento, href: `/compras/${item.id}` })),
    ...facturas
      .filter((item) => includesTerm(queryText, [item.numero, item.clienteNombre, item.clienteIdentificacion]))
      .map((item) => ({ type: 'factura', title: item.numero, href: `/facturacion/${item.id}` })),
    ...asientos
      .filter((item) => includesTerm(queryText, [item.numero, item.description, item.descripcion, item.reference]))
      .map((item) => ({ type: 'asiento', title: item.numero || item.id, href: `/libro-diario/${item.id}` })),
  ];
};

const paymentMethods = new Set([
  'efectivo',
  'transferencia',
  'tarjeta_debito',
  'tarjeta_credito',
  'duna_pichincha',
]);

const roundMoney = (value) => Math.round(numberValue(value) * 100) / 100;
const toCents = (value) => Math.round(numberValue(value) * 100);
const fromCents = (value) => value / 100;

const entryTotals = (lines) =>
  lines.reduce(
    (sum, line) => ({
      debe: roundMoney(sum.debe + numberValue(line.debe)),
      haber: roundMoney(sum.haber + numberValue(line.haber)),
    }),
    { debe: 0, haber: 0 }
  );

const buildPayablePaymentContract = ({ purchase, payments }) => {
  const normalizedPayments = payments
    .map((payment) => ({
      method: String(payment.method || '').trim(),
      amount: roundMoney(payment.amount),
      reference: String(payment.reference || '').trim() || null,
    }))
    .filter((payment) => payment.amount > 0);
  const amount = roundMoney(normalizedPayments.reduce((sum, payment) => sum + payment.amount, 0));

  if (normalizedPayments.length === 0 || normalizedPayments.some((payment) => !paymentMethods.has(payment.method))) {
    return { status: 400, error: 'Agrega formas de pago validas con monto mayor a cero.' };
  }

  const balance =
    purchase.saldoPendiente != null
      ? Math.max(roundMoney(purchase.saldoPendiente), 0)
      : Math.max(roundMoney(numberValue(purchase.total) - numberValue(purchase.pagosTotal)), 0);

  if (amount - balance > 0.01) {
    return { status: 400, error: 'El pago no puede superar el saldo pendiente.' };
  }

  const lines = [
    { accountId: 'cxp', debe: amount, haber: 0 },
    ...normalizedPayments.map((payment) => ({
      accountId: payment.method === 'efectivo' ? 'cash' : 'bank',
      debe: 0,
      haber: payment.amount,
    })),
  ];
  const totals = entryTotals(lines);
  const nextPaid = roundMoney(numberValue(purchase.pagosTotal) + amount);
  const nextBalance = Math.max(roundMoney(numberValue(purchase.total) - nextPaid), 0);

  return {
    status: 200,
    amount,
    method: normalizedPayments.length === 1 ? normalizedPayments[0].method : 'combinado',
    totals,
    nextPaid,
    nextBalance,
    nextEstado: nextBalance <= 0.01 ? 'Pagada' : 'Pendiente',
  };
};

const buildReceivableCollectionContract = ({ invoice, amount, method = 'transferencia' }) => {
  const roundedAmount = roundMoney(amount);
  const balance =
    invoice.saldoPendiente != null
      ? Math.max(roundMoney(invoice.saldoPendiente), 0)
      : Math.max(fromCents(toCents(invoice.total) - toCents(invoice.cobrosTotal)), 0);

  if (toCents(roundedAmount) <= 0) {
    return { status: 400, error: 'companyId, facturaId, fecha y monto son obligatorios.' };
  }

  if (toCents(roundedAmount) > toCents(balance)) {
    return { status: 400, error: 'El cobro no puede superar el saldo pendiente.' };
  }

  const lines = [
    { accountId: method === 'efectivo' ? 'cash' : 'bank', debe: roundedAmount, haber: 0 },
    { accountId: 'cxc', debe: 0, haber: roundedAmount },
  ];
  const totals = entryTotals(lines);
  const nextCollected = fromCents(toCents(invoice.cobrosTotal) + toCents(roundedAmount));
  const nextBalance = Math.max(fromCents(toCents(invoice.total) - toCents(nextCollected)), 0);

  return {
    status: 200,
    totals,
    nextCollected,
    nextBalance,
    nextEstadoPago: nextBalance <= 0.01 ? 'Pagada' : 'Pendiente',
  };
};

const planRank = { trial: 0, basic: 1, pro: 2, enterprise: 3 };
const isUpgradePath = (currentPlan, requestedPlan) =>
  planRank[requestedPlan] > planRank[currentPlan];

const extractCheckoutIdFromResourcePath = (resourcePath) => {
  const match = String(resourcePath || '').match(/\/v1\/checkouts\/([^/]+)\/payment/i);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
};

const validateDatafastStatusContract = ({ transaction, resourcePath }) => {
  const resourceCheckoutId = extractCheckoutIdFromResourcePath(resourcePath);
  const storedCheckoutId = String(transaction.checkoutId || '').trim();

  if (!resourceCheckoutId) {
    return { status: 400, providerStatus: 'invalid_resource_path' };
  }

  if (storedCheckoutId && storedCheckoutId !== resourceCheckoutId) {
    return { status: 409, providerStatus: 'checkout_mismatch' };
  }

  return { status: 200, resourceCheckoutId };
};

const buildForm104SourceContract = ({ compras = [], facturas = [], notasDebito = [] }) => {
  const purchaseKeys = new Set();
  const salesKeys = new Set();
  const sourceDetails = [];

  compras.forEach((doc) => {
    if (isCancelledDocument(doc)) return;
    [doc.numeroDocumento, doc.id].filter(Boolean).forEach((value) => purchaseKeys.add(normalize(String(value))));
    sourceDetails.push({ type: 'compra', href: `/compras/${doc.id}`, base15: numberValue(doc.base15), iva: numberValue(doc.iva) });
  });

  facturas.forEach((doc) => {
    if (isCancelledDocument(doc)) return;
    [doc.numeroFactura, doc.id].filter(Boolean).forEach((value) => salesKeys.add(normalize(String(value))));
    sourceDetails.push({ type: 'factura', href: `/facturacion/${doc.id}`, base15: numberValue(doc.base15), iva: numberValue(doc.iva) });
  });

  notasDebito.forEach((doc) => {
    if (isCancelledDocument(doc)) return;
    const documentKey = normalize(String(doc.relatedDocument || doc.numeroDocumento || doc.id));
    const isPurchaseDebitNote = Boolean(doc.compraId || doc.proveedorId || purchaseKeys.has(documentKey));
    sourceDetails.push({
      type: 'notaDebito',
      bucket: isPurchaseDebitNote ? 'compras' : 'ventas',
      href: '/notas-debito',
      base15: numberValue(doc.base15),
      iva: numberValue(doc.iva),
    });
  });

  return sourceDetails;
};

const form102TraceMap = {
  currentAssets: ['349', '499'],
  operatingIncome: ['6012', '6999', '741', '832'],
  costsAndExpenses: ['751', '759', '832'],
  gastosPersonales: ['773', '774', '775', '776', '777', '796', '797', '828'],
  retencionesFuente: ['845'],
};

const buildForm102TraceDetail = ({ account, amount, target, entryIds = [], manual = false }) => ({
  code: manual ? 'MANUAL' : account.code,
  name: manual ? target : account.name,
  target,
  casilleros: form102TraceMap[target] ?? [],
  entryIds,
  lineCount: entryIds.length,
  sourceKind: manual ? 'manual' : 'contable',
  amount: roundMoney(amount),
});

const canClientWriteSriForm = () => false;

const mapForm102StatusResponse = ({ id = '102-2025', data = null, year = 2025 }) => {
  if (!data) {
    return { success: true, exists: false, declaration: null };
  }

  const isForm102 = String(data.formCode || '') === '102' && Number(data.periodYear) === year;
  return {
    success: true,
    exists: isForm102,
    declaration: isForm102
      ? {
          id,
          formCode: data.formCode,
          formName: data.formName ?? 'IR Persona Natural Obligada',
          periodYear: data.periodYear,
          periodLabel: data.periodLabel ?? String(year),
          status: data.status ?? 'generated',
          source: data.source ?? 'system',
          updatedAt: data.updatedAt ?? null,
          updatedBy: data.updatedBy ?? null,
          esValida: data.esValida ?? null,
        }
      : null,
  };
};

const officialSriWorkbenchMetadata = {
  f104a: { code: '104A', title: 'IVA Semestral', category: 'Declaraciones IVA', frequency: 'Semestral' },
  f103: { code: '103', title: 'Retenciones en la Fuente IR', category: 'Retenciones', frequency: 'Mensual' },
  f102: { code: '102', title: 'IR Persona Natural Obligada', category: 'Impuesto a la Renta', frequency: 'Anual' },
};

const sanitizeWorkbenchValues = (values) =>
  Object.fromEntries(
    Object.entries(values ?? {}).filter(([, value]) => {
      const type = typeof value;
      return value == null || type === 'string' || type === 'number' || type === 'boolean';
    })
  );

const buildSriWorkbenchSaveContract = ({ formKey, values }) => {
  const metadata = officialSriWorkbenchMetadata[formKey];
  if (!metadata) return { status: 400, error: 'Empresa y formulario oficial son obligatorios.' };
  return {
    status: 200,
    docId: formKey,
    payload: {
      ...metadata,
      source: 'manual_workbench',
      values: sanitizeWorkbenchValues(values),
    },
  };
};

const sriWorkbenchStatusMessage = (state) =>
  ({
    loading: 'Consultando hoja de trabajo guardada desde API segura.',
    empty: 'No hay una hoja de trabajo guardada para este formulario.',
    loaded: 'Hoja de trabajo cargada desde API segura.',
    saved: 'Formulario guardado por API segura.',
    error: 'No se pudo guardar el formulario.',
  })[state];

describe('secure purchase list API contract', () => {
  it('maps all purchase screen datasets without exposing Firestore snapshots', () => {
    const result = mapPurchaseListResponse({
      proveedores: [makeDoc('prov1', { razon_social: 'Proveedor Uno', ruc: '1790012345001' })],
      productos: [makeDoc('prod1', { nombre: 'Flor de jamaica', cantidad: 10 })],
      cuentas: [makeDoc('1101', { name: 'Banco', type: 'ASSET', isActive: true })],
      compras: [
        makeDoc('compra1', {
          proveedorId: 'prov1',
          proveedorNombre: 'Proveedor Uno',
          proveedorRuc: '1790012345001',
          fecha: '2026-05-06',
          numeroDocumento: '001-001-000000123',
          subtotal: 100,
          iva: 15,
          total: 115,
          estado: 'Pendiente',
          formaPago: 'credito',
          accountingStatus: 'contabilizado',
          journalEntryId: 'entry1',
          facturaImagenPathname: 'company-assets/demo/factura.webp',
          items: [{ productoId: 'prod1', cantidad: 1 }],
        }),
      ],
    });

    assert.equal(result.proveedores[0].nombre, 'Proveedor Uno');
    assert.equal(result.productos[0].id, 'prod1');
    assert.equal(result.cuentas[0].code, '1101');
    assert.equal(result.compras[0].journalEntryId, 'entry1');
    assert.deepEqual(Object.keys(result.compras[0]).includes('data'), false);
  });
});

describe('secure provider purchases API contract', () => {
  it('filters by provider and returns totals used by the provider card', () => {
    const docs = [
      makeDoc('old', {
        proveedorId: 'prov1',
        numeroDocumento: '001',
        total: 100,
        pagosTotal: 25,
        saldoPendiente: 75,
        createdAt: { toMillis: () => 1 },
      }),
      makeDoc('new', {
        proveedorId: 'prov1',
        numeroDocumento: '002',
        total: 50,
        pagosTotal: 50,
        saldoPendiente: 0,
        createdAt: { toMillis: () => 2 },
      }),
      makeDoc('other', {
        proveedorId: 'prov2',
        total: 1000,
        pagosTotal: 0,
        createdAt: { toMillis: () => 3 },
      }),
    ];

    const result = mapProviderPurchasesResponse(docs, 'prov1');

    assert.deepEqual(result.compras.map((item) => item.id), ['new', 'old']);
    assert.deepEqual(result.totals, {
      count: 2,
      totalComprado: 150,
      totalPagado: 75,
      saldoPendiente: 75,
    });
  });
});

describe('secure clients API contract', () => {
  it('returns plain client documents for the clients screen', () => {
    const result = mapClientListResponse([
      makeDoc('cli1', {
        nombre: 'DXN Trading Ecuador',
        ruc: '1792376211001',
        email: 'cliente@contabflow.app',
        estado: 'Activo',
      }),
    ]);

    assert.equal(result[0].id, 'cli1');
    assert.equal(result[0].nombre, 'DXN Trading Ecuador');
    assert.equal(Object.keys(result[0]).includes('data'), false);
  });
});

describe('secure invoice list API contract', () => {
  it('merges issuer config and invoice datasets for the billing screen', () => {
    const result = mapFacturacionListResponse({
      company: { name: 'Demo', legalName: 'Demo Legal', ruc: '0990000000001', currency: 'USD' },
      issuer: {
        razon_social: 'ContabFlow Demo S.A.',
        nombre_comercial: 'ContabFlow',
        ruc: '1799999999001',
        direccion_matriz: 'Quito',
      },
      facturas: [
        makeDoc('fac1', {
          numero: '001-001-000000001',
          clienteNombre: 'Cliente Uno',
          clienteIdentificacion: '0912345678001',
          fechaEmision: '2026-05-06',
          total: 115,
        }),
      ],
      clientes: [makeDoc('cli1', { nombre: 'Cliente Uno' })],
      productos: [makeDoc('prod1', { nombre: 'Producto Uno' })],
    });

    assert.equal(result.empresa.ruc, '1799999999001');
    assert.equal(result.facturas[0].estadoPago, 'Pendiente');
    assert.equal(result.clientes[0].id, 'cli1');
    assert.equal(result.productos[0].id, 'prod1');
  });
});

describe('global search API contract', () => {
  it('finds documents across modules and returns navigable links', () => {
    const result = mapGlobalSearchResults({
      term: 'pichincha',
      clientes: [{ id: 'cli1', nombre: 'Cliente Banco Pichincha', ruc: '1' }],
      proveedores: [{ id: 'prov1', nombre: 'Proveedor General', ruc: '2' }],
      compras: [{ id: 'compra1', numeroDocumento: '001', proveedorNombre: 'Banco Pichincha' }],
      facturas: [{ id: 'fac1', numero: 'F001', clienteNombre: 'Cliente Uno' }],
      asientos: [{ id: 'entry1', numero: 'A001', description: 'Pago banco pichincha' }],
    });

    assert.deepEqual(
      result.map((item) => item.href),
      ['/clientes/editar/cli1', '/compras/compra1', '/libro-diario/entry1']
    );
  });
});

describe('critical accounting API contracts', () => {
  it('accepts combined payable payments only when their sum does not exceed pending balance', () => {
    const result = buildPayablePaymentContract({
      purchase: { total: 84.51, pagosTotal: 0, saldoPendiente: 84.51 },
      payments: [
        { method: 'efectivo', amount: 20 },
        { method: 'tarjeta_credito', amount: 50.25 },
        { method: 'duna_pichincha', amount: 14.26 },
      ],
    });

    assert.equal(result.status, 200);
    assert.equal(result.method, 'combinado');
    assert.deepEqual(result.totals, { debe: 84.51, haber: 84.51 });
    assert.equal(result.nextBalance, 0);
    assert.equal(result.nextEstado, 'Pagada');

    const overpaid = buildPayablePaymentContract({
      purchase: { total: 84.51, pagosTotal: 0, saldoPendiente: 84.51 },
      payments: [{ method: 'transferencia', amount: 84.53 }],
    });
    assert.equal(overpaid.status, 400);

    const invalidMethod = buildPayablePaymentContract({
      purchase: { total: 10, pagosTotal: 0, saldoPendiente: 10 },
      payments: [{ method: 'cheque_desconocido', amount: 10 }],
    });
    assert.equal(invalidMethod.status, 400);
  });

  it('keeps receivable collection validation cent-based and balanced', () => {
    const result = buildReceivableCollectionContract({
      invoice: { total: 189.44, cobrosTotal: 0, saldoPendiente: 189.44 },
      amount: 189.439999,
      method: 'transferencia',
    });

    assert.equal(result.status, 200);
    assert.deepEqual(result.totals, { debe: 189.44, haber: 189.44 });
    assert.equal(result.nextBalance, 0);
    assert.equal(result.nextEstadoPago, 'Pagada');

    const overCollected = buildReceivableCollectionContract({
      invoice: { total: 189.44, cobrosTotal: 0, saldoPendiente: 189.44 },
      amount: 189.45,
    });
    assert.equal(overCollected.status, 400);
  });

  it('enforces Datafast upgrade-only checkout and checkout status matching', () => {
    assert.equal(isUpgradePath('basic', 'pro'), true);
    assert.equal(isUpgradePath('pro', 'enterprise'), true);
    assert.equal(isUpgradePath('enterprise', 'pro'), false);
    assert.equal(isUpgradePath('pro', 'basic'), false);

    assert.deepEqual(
      validateDatafastStatusContract({
        transaction: { checkoutId: 'ABC123.uat01-vm-tx04' },
        resourcePath: '/v1/checkouts/ABC123.uat01-vm-tx04/payment',
      }),
      { status: 200, resourceCheckoutId: 'ABC123.uat01-vm-tx04' }
    );

    assert.equal(
      validateDatafastStatusContract({
        transaction: { checkoutId: 'ABC123.uat01-vm-tx04' },
        resourcePath: '/v1/checkouts/OTHER.uat01-vm-tx04/payment',
      }).status,
      409
    );

    assert.equal(
      validateDatafastStatusContract({
        transaction: { checkoutId: 'ABC123.uat01-vm-tx04' },
        resourcePath: '/bad/path',
      }).providerStatus,
      'invalid_resource_path'
    );
  });

  it('keeps manual, Stripe and Datafast billing aligned on the same plan fields', () => {
    const billingAdmin = readFileSync('src/lib/billing-admin.ts', 'utf8');
    // El billing manual del equipo vive en la app interna (apps/admin), no en la app de clientes.
    const stripeWebhook = readFileSync('src/app/api/stripe/webhook/route.ts', 'utf8');
    const datafastStatus = readFileSync('src/app/api/billing/datafast/status/route.ts', 'utf8');
    const datafastDiagnostics = readFileSync('src/lib/datafast.ts', 'utf8');

    for (const field of ['plan', 'subscriptionStatus', 'billingSource', 'planActivatedAt', 'planExpiresAt', 'planDurationDays']) {
      assert.match(billingAdmin, new RegExp(field));
    }

    assert.match(billingAdmin, /buildBillingPlanPayload/);
    assert.match(billingAdmin, /applyBillingPlanToUserAndCompanies/);
    assert.match(billingAdmin, /where\('ownerId', '==', userId\)/);
    assert.match(billingAdmin, /targetCompanyId/);

    assert.match(stripeWebhook, /applyBillingPlanToUserAndCompanies/);
    assert.match(stripeWebhook, /billingSource: 'stripe'/);
    assert.match(datafastStatus, /applyBillingPlanToUserAndCompanies/);
    assert.match(datafastStatus, /billingSource: 'datafast'/);

    assert.match(datafastDiagnostics, /checklist/);
    assert.match(datafastDiagnostics, /DATAFAST_AUTH_FORMAT/);
    assert.match(datafastDiagnostics, /DATAFAST_MID/);
    assert.match(datafastDiagnostics, /DATAFAST_TID/);
  });

  it('builds Form 104 trace details excluding cancelled documents and classifying debit notes', () => {
    const details = buildForm104SourceContract({
      compras: [
        { id: 'compra1', numeroDocumento: '001-001-000000123', base15: 100, iva: 15, estado: 'Pendiente' },
        { id: 'compra2', numeroDocumento: '001-001-000000124', base15: 999, iva: 149.85, estado: 'Anulada' },
      ],
      facturas: [
        { id: 'factura1', numeroFactura: '001-002-000000001', base15: 200, iva: 30, estado: 'Emitida' },
        { id: 'factura2', numeroFactura: '001-002-000000002', base15: 500, iva: 75, estadoSRI: 'Anulado' },
      ],
      notasDebito: [
        { id: 'nd1', relatedDocument: '001-001-000000123', base15: 10, iva: 1.5 },
        { id: 'nd2', facturaId: 'factura1', relatedDocument: '001-002-000000001', base15: 20, iva: 3 },
      ],
    });

    assert.deepEqual(
      details.map((item) => [item.type, item.href, item.bucket ?? null, item.base15]),
      [
        ['compra', '/compras/compra1', null, 100],
        ['factura', '/facturacion/factura1', null, 200],
        ['notaDebito', '/notas-debito', 'compras', 10],
        ['notaDebito', '/notas-debito', 'ventas', 20],
      ]
    );
  });

  it('exposes Form 102 traceability by account, entry and target casilleros', () => {
    const incomeTrace = buildForm102TraceDetail({
      account: { code: '4101', name: 'Ventas locales' },
      amount: 1250,
      target: 'operatingIncome',
      entryIds: ['entry-sale-1', 'entry-sale-2'],
    });
    const expenseTrace = buildForm102TraceDetail({
      account: { code: '5101', name: 'Gasto arriendo' },
      amount: 300,
      target: 'costsAndExpenses',
      entryIds: ['entry-expense-1'],
    });
    const manualTrace = buildForm102TraceDetail({
      account: {},
      amount: 120,
      target: 'retencionesFuente',
      manual: true,
    });

    assert.deepEqual(incomeTrace.casilleros, ['6012', '6999', '741', '832']);
    assert.equal(incomeTrace.entryIds.length, 2);
    assert.equal(expenseTrace.casilleros.includes('832'), true);
    assert.equal(manualTrace.code, 'MANUAL');
    assert.equal(manualTrace.sourceKind, 'manual');
    assert.deepEqual(manualTrace.casilleros, ['845']);
  });

  it('keeps SRI forms read-only from the client rules contract', () => {
    assert.equal(
      canClientWriteSriForm({
        formId: '102-2025',
        requestData: { source: 'manual', formCode: '102' },
      }),
      false
    );
    assert.equal(
      canClientWriteSriForm({
        formId: '104-2026-05',
        requestData: { source: 'manual', formCode: '104' },
      }),
      false
    );
    assert.equal(
      canClientWriteSriForm({
        formId: 'manual-iva-ajuste',
        requestData: { source: 'system', formCode: 'AJUSTE' },
      }),
      false
    );
    assert.equal(
      canClientWriteSriForm({
        formId: 'manual-iva-ajuste',
        requestData: { source: 'manual', formCode: 'AJUSTE' },
        existingData: { source: 'system' },
      }),
      false
    );
    assert.equal(
      canClientWriteSriForm({
        formId: 'manual-iva-ajuste',
        requestData: { source: 'manual', formCode: 'AJUSTE' },
      }),
      false
    );
  });

  it('returns safe Form 102 status metadata without exposing full declaration values', () => {
    const missing = mapForm102StatusResponse({ data: null, year: 2025 });
    assert.deepEqual(missing, { success: true, exists: false, declaration: null });

    const saved = mapForm102StatusResponse({
      data: {
        formCode: '102',
        formName: 'IR Persona Natural Obligada',
        periodYear: 2025,
        status: 'generated',
        source: 'system',
        esValida: true,
        casilleros: { 868: 100 },
      },
      year: 2025,
    });

    assert.equal(saved.exists, true);
    assert.equal(saved.declaration.formCode, '102');
    assert.equal(saved.declaration.periodYear, 2025);
    assert.equal(Object.hasOwn(saved.declaration, 'casilleros'), false);
  });

  it('saves official SRI workbench forms through a controlled API contract', () => {
    const result = buildSriWorkbenchSaveContract({
      formKey: 'f103',
      values: {
        ruc: '1790012345001',
        baseServicios: 100,
        nested: { unsafe: true },
      },
    });

    assert.equal(result.status, 200);
    assert.equal(result.docId, 'f103');
    assert.equal(result.payload.code, '103');
    assert.equal(result.payload.source, 'manual_workbench');
    assert.deepEqual(result.payload.values, {
      ruc: '1790012345001',
      baseServicios: 100,
    });

    assert.equal(buildSriWorkbenchSaveContract({ formKey: '102-2025', values: {} }).status, 400);
  });

  it('keeps SRI workbench status messages explicit for secure API flow', () => {
    assert.equal(
      sriWorkbenchStatusMessage('loading'),
      'Consultando hoja de trabajo guardada desde API segura.'
    );
    assert.equal(sriWorkbenchStatusMessage('empty'), 'No hay una hoja de trabajo guardada para este formulario.');
    assert.equal(sriWorkbenchStatusMessage('loaded'), 'Hoja de trabajo cargada desde API segura.');
    assert.equal(sriWorkbenchStatusMessage('saved'), 'Formulario guardado por API segura.');
    assert.equal(sriWorkbenchStatusMessage('error'), 'No se pudo guardar el formulario.');
  });

  it('denies all direct client access in Firestore rules (APIs use Admin SDK)', () => {
    const rules = readFileSync('firestore.rules', 'utf8');
    const code = rules.replace(/\/\/.*$/gm, '');

    // Cubre wizard, planExpiresAt, status, facturas, notas y auditoría: nada se
    // escribe ni se lee desde el navegador.
    assert.match(code, /match \/\{document=\*\*\}/);
    assert.match(code, /allow read, write: if false;/);
    assert.doesNotMatch(code, /allow [a-z, ]+: if (?!false)/);
  });

  it('keeps company backup and restore behind controlled API safeguards', () => {
    const route = readFileSync('src/app/api/company/backups/route.ts', 'utf8');
    const historyRoute = readFileSync('src/app/api/company/backups/history/route.ts', 'utf8');
    const settings = readFileSync('src/app/(authed)/settings/page.tsx', 'utf8');
    const settingsUtils = readFileSync('src/app/(authed)/settings/_lib/settings-utils.ts', 'utf8');

    assert.match(route, /const BACKUP_TYPE = 'contabflow-company-backup'/);
    assert.match(route, /const SCHEMA_VERSION = 1/);
    assert.match(route, /HIGH_CONFLICT_MIN_UPDATES/);
    assert.match(route, /HIGH_CONFLICT_RATIO/);
    const collections = readFileSync('src/lib/company-backup-collections.ts', 'utf8');
    assert.match(route, /BACKUP_COLLECTIONS/);
    assert.match(collections, /export const BACKUP_COLLECTIONS = \[/);
    for (const name of ['journal_entries', 'compras', 'facturas', 'sri_forms', 'retenciones', 'guiasRemision', 'liquidacionesCompra']) {
      assert.match(collections, new RegExp(`'${name}'`));
    }
    assert.match(route, /requireCompanyRole\(companyId, decoded\.uid, \['owner', 'admin'\]/);
    assert.match(route, /confirmation !== 'RESTORE'/);
    assert.match(route, /BACKUP_EXPORTED/);
    assert.match(route, /BACKUP_RESTORED/);
    assert.match(route, /buildRestoreImpact/);
    assert.match(route, /createCount/);
    assert.match(route, /updateCount/);
    assert.match(route, /backup es mas viejo que el ultimo restore aplicado/);
    assert.match(route, /IDs duplicados/);
    assert.match(route, /CONFIRMAR \$\{impact\.updateCount\} ACTUALIZACIONES/);
    assert.match(route, /highConflictConfirmation/);
    assert.match(route, /requiresHighConflictConfirmation/);
    assert.match(historyRoute, /where\('module', '==', 'backups'\)/);
    assert.match(historyRoute, /requireCompanyRole\(/);
    assert.match(historyRoute, /\['owner', 'admin'\]/);
    assert.match(settings, /Backups y restore controlado/);
    assert.match(settings, /Validar archivo/);
    assert.match(settings, /Restaurar backup/);
    assert.match(settings, /Historial de backups y restores/);
    assert.match(settings, /\/api\/company\/backups\/history/);
    assert.match(settings, /Actualizar/);
    assert.match(settings, /Bloqueado/);
    assert.match(settings, /highConflictConfirmation/);
    assert.match(settings, /Confirmación adicional requerida/);
    assert.match(settings, /Este restore actualizará muchos documentos existentes/);
    assert.match(settingsUtils, /requiresHighConflictConfirmation/);
    assert.match(settingsUtils, /highConflictConfirmationPhrase/);
  });

  it('validates a real small backup fixture and identifies high-conflict restore previews', () => {
    const backup = JSON.parse(readFileSync('tests/fixtures/small-company-backup.json', 'utf8'));

    assert.equal(backup.type, 'contabflow-company-backup');
    assert.equal(backup.schemaVersion, 1);
    assert.equal(backup.company.id, 'demo-company');
    assert.equal(Object.keys(backup.collections).length, 5);

    const totalDocs = Object.values(backup.collections).reduce(
      (sum, docs) => sum + (Array.isArray(docs) ? docs.length : 0),
      0
    );
    assert.equal(totalDocs, 6);

    const updateCount = 5;
    const updateRatio = updateCount / totalDocs;
    const highConflict =
      updateCount >= 10 ||
      (updateCount >= 5 && updateRatio >= 0.5);

    assert.equal(highConflict, true);
    assert.equal(`CONFIRMAR ${updateCount} ACTUALIZACIONES`, 'CONFIRMAR 5 ACTUALIZACIONES');
  });

  it('tracks active sessions through secure API only', () => {
    const route = readFileSync('src/app/api/security/sessions/route.ts', 'utf8');
    const settingsRoute = readFileSync('src/app/api/security/settings/route.ts', 'utf8');
    const sessionGuard = readFileSync('src/lib/session-guard.ts', 'utf8');
    const authContext = readFileSync('src/contexts/auth-context.tsx', 'utf8');
    const securityPage = readFileSync('src/app/(authed)/seguridad/page.tsx', 'utf8');
    const firebaseAuthClient = readFileSync('src/lib/firebase-auth-client.ts', 'utf8');
    const authEmailClient = readFileSync('src/lib/auth-email-client.ts', 'utf8');
    const blobUpload = readFileSync('src/app/api/blob/upload/route.ts', 'utf8') + readFileSync('src/lib/blob-files.ts', 'utf8');
    const purchasesPage = readFileSync('src/app/(authed)/compras/page.tsx', 'utf8');
    const purchaseDocumentCard = readFileSync('src/app/(authed)/compras/_components/purchase-document-card.tsx', 'utf8');
    const invoiceDialog = readFileSync('src/app/(authed)/facturacion/_components/create-invoice-dialog.tsx', 'utf8');
    const scannerClient = readFileSync('src/lib/local-scanner-agent.ts', 'utf8');
    const scannerButton = readFileSync('src/components/documents/local-scanner-button.tsx', 'utf8');
    const scannerDiagnosticPage = readFileSync('src/app/(authed)/scanner-diagnostico/page.tsx', 'utf8');
    const sidebar = readFileSync('src/lib/navigation.ts', 'utf8');
    const accessControl = readFileSync('src/lib/access-control.ts', 'utf8');
    const globalsCss = readFileSync('src/app/globals.css', 'utf8');
    const scannerContract = readFileSync('docs/local-scanner-agent-contract.md', 'utf8');
    const scannerInstallGuide = readFileSync('docs/guia-instalacion-agente-scanner-contabflow.md', 'utf8');
    const scannerSupportGuide = readFileSync('docs/soporte-scanner-local-contabflow.md', 'utf8');
    const scannerAgentProject = readFileSync('tools/contabflow-scanner-agent/ContabFlow.ScannerAgent.csproj', 'utf8');
    const scannerAgentProgram = readFileSync('tools/contabflow-scanner-agent/Program.cs', 'utf8');
    const scannerAgentReadme = readFileSync('tools/contabflow-scanner-agent/README.md', 'utf8');
    const scannerAgentPublish = readFileSync('tools/contabflow-scanner-agent/publish-win-x64.ps1', 'utf8');
    const scannerAgentPackage = readFileSync('tools/contabflow-scanner-agent/package-client-installer.ps1', 'utf8');
    const scannerAgentInstall = readFileSync('tools/contabflow-scanner-agent/install-current-user.ps1', 'utf8');
    const scannerAgentUninstall = readFileSync('tools/contabflow-scanner-agent/uninstall-current-user.ps1', 'utf8');
    const scannerAgentSettingsExample = readFileSync('tools/contabflow-scanner-agent/scanner-agent.settings.example.json', 'utf8');
    const invoiceCreate = readFileSync('src/app/api/facturacion/create/route.ts', 'utf8');
    const purchaseCreate = readFileSync('src/app/api/compras/create/route.ts', 'utf8');
    const payProvider = readFileSync('src/app/api/accounts-payable/pay/route.ts', 'utf8');
    const postEntry = readFileSync('src/app/api/accounting/post-entry/route.ts', 'utf8');
    const settings = readFileSync('src/app/(authed)/settings/page.tsx', 'utf8');
    const rules = readFileSync('firestore.rules', 'utf8');
    const rootLayout = readFileSync('src/app/layout.tsx', 'utf8');
    const firebaseProvider = readFileSync('src/firebase/provider.tsx', 'utf8');

    assert.doesNotMatch(rootLayout, /next\/font\/google/);
    // Fuentes servidas por la app, sin Google Fonts, y con Arial de respaldo si no cargan.
    assert.doesNotMatch(rootLayout + globalsCss, /fonts\.(googleapis|gstatic)\.com/);
    assert.match(rootLayout, /@fontsource-variable\/inter/);
    assert.match(globalsCss, /--font-body: 'Inter Variable', Arial/);
    assert.match(firebaseProvider, /console\.warn\('FirebaseProvider: onAuthStateChanged error:'/);
    assert.match(route, /collection\('sessions'\)/);
    assert.match(route, /parseDevice/);
    assert.match(route, /normalizePreciseLocation/);
    assert.match(route, /isPreciseWithinFiveMeters/);
    assert.match(route, /displayLocation/);
    assert.match(route, /x-vercel-ip-country/);
    assert.match(route, /action === 'revoke'/);
    assert.match(route, /DEFAULT_SESSION_POLICY/);
    assert.match(route, /inactivityHours/);
    assert.match(route, /SIMULTANEOUS_SESSIONS_REVOKED/);
    assert.doesNotMatch(route, /SESSION_BLOCKED/);
    assert.match(route, /createLoginNotification/);
    assert.match(route, /security_events/);
    assert.match(route, /action === 'revoke-others'/);
    assert.match(route, /maxActiveSessions/);
    assert.match(route, /blockSimultaneousSessions/);
    assert.match(settingsRoute, /notifyNewLogin/);
    assert.match(settingsRoute, /notifyDifferentLocation/);
    assert.match(settingsRoute, /mfaRequired/);
    assert.match(sessionGuard, /x-contabflow-session-id/);
    assert.match(sessionGuard, /Sesion no registrada/);
    assert.match(sessionGuard, /Sesion revocada o expirada/);
    assert.match(authContext, /installSessionFetchPatch/);
    assert.match(authContext, /x-contabflow-session-id/);
    assert.match(authContext, /rotateClientSessionId/);
    assert.match(authContext, /response\?\.status === 403/);
    assert.match(authContext, /visibilitychange/);
    assert.match(authContext, /window\.addEventListener\('focus'/);
    assert.match(authContext, /navigator\.geolocation\.getCurrentPosition/);
    assert.match(authContext, /Ambato, Tungurahua, Ecuador/);
    assert.match(authContext, /\/api\/security\/sessions/);
    assert.match(authContext, /Firebase Auth no disponible/);
    assert.match(authContext, /auth\/network-request-failed/);
    assert.match(securityPage, /\/api\/security\/sessions/);
    assert.match(securityPage, /\/api\/security\/settings/);
    assert.match(securityPage, /updateCurrentUserPassword/);
    assert.doesNotMatch(securityPage, /from 'firebase\/auth'/);
    assert.match(firebaseAuthClient, /reauthenticateWithCredential/);
    assert.match(firebaseAuthClient, /updatePassword/);
    // Correos de clave/verificación por Resend: nunca el correo nativo de Firebase.
    assert.doesNotMatch(firebaseAuthClient, /sendPasswordResetEmail/);
    assert.match(authEmailClient, /\/api\/auth\/correo-clave/);
    assert.match(authEmailClient, /\/api\/auth\/correo-verificacion/);
    assert.doesNotMatch(authContext, /sendEmailVerification/);
    assert.match(securityPage, /Politica preparatoria/);
    assert.match(securityPage, /Cerrar sesión en todos los demás dispositivos/);
    assert.doesNotMatch(securityPage, /initialSessions/);
    assert.doesNotMatch(securityPage, /qrserver/);
    assert.match(blobUpload, /sales-invoice/);
    assert.match(blobUpload, /scanned-document/);
    assert.match(blobUpload, /application\/pdf/);
    assert.match(blobUpload, /requireActiveSession\(request, decoded\.uid\)/);
    assert.match(purchasesPage, /application\/pdf/);
    assert.match(purchasesPage, /PDF adjunto/);
    assert.match(purchaseDocumentCard, /LocalScannerButton/);
    assert.match(invoiceDialog, /Documento fuente/);
    assert.match(invoiceDialog, /documentType="sales-invoice"/);
    assert.match(invoiceDialog, /LocalScannerButton/);
    assert.match(scannerClient, /http:\/\/127\.0\.0\.1:4567/);
    assert.match(scannerClient, /SCANNER_SCAN_TIMEOUT_MS = 120000/);
    assert.match(scannerClient, /format: 'jpeg'/);
    assert.match(scannerClient, /colorMode: 'grayscale'/);
    assert.match(scannerClient, /resolutionDpi: 150/);
    assert.match(scannerClient, /\/health/);
    assert.match(scannerClient, /\/devices/);
    assert.match(scannerClient, /\/scan/);
    assert.match(scannerClient, /scannerProvider\?: string/);
    assert.match(scannerClient, /wiaAvailable\?: boolean/);
    assert.match(scannerButton, /Escanear desde equipo/);
    assert.match(scannerButton, /Scanner detectado/);
    assert.match(scannerButton, /Dispositivo listo/);
    assert.match(scannerButton, /Escaneando documento/);
    assert.match(scannerButton, /scanner-progress/);
    assert.match(scannerButton, /Printer/);
    assert.match(globalsCss, /@keyframes scanner-progress/);
    assert.match(scannerDiagnosticPage, /Scanner Local/);
    assert.match(scannerDiagnosticPage, /getScannerHealth/);
    assert.match(scannerDiagnosticPage, /getScannerDevices/);
    assert.match(scannerDiagnosticPage, /LOCAL_SCANNER_AGENT_URL/);
    assert.match(scannerDiagnosticPage, /STORAGE_KEY/);
    assert.match(scannerDiagnosticPage, /Última prueba técnica/);
    assert.match(scannerDiagnosticPage, /Error técnico/);
    assert.match(scannerDiagnosticPage, /window\.localStorage/);
    assert.match(scannerDiagnosticPage, /CORS válido para este origen/);
    assert.match(scannerDiagnosticPage, /dominio real/);
    assert.match(scannerDiagnosticPage, /CONTABFLOW_ALLOWED_ORIGINS/);
    assert.match(scannerDiagnosticPage, /Copiar origen/);
    assert.match(sidebar, /scanner-diagnostico/);
    assert.match(sidebar, /Scanner local/);
    assert.match(accessControl, /\/scanner-diagnostico/);
    assert.match(scannerContract, /GET \/health/);
    assert.match(scannerContract, /POST \/scan/);
    assert.match(scannerContract, /tools\/contabflow-scanner-agent/);
    assert.match(scannerInstallGuide, /Guia de instalacion del agente local/);
    assert.match(scannerInstallGuide, /Configuracion > Scanner Local/);
    assert.match(scannerInstallGuide, /Produccion en Vercel/);
    assert.match(scannerInstallGuide, /Definir el dominio real/);
    assert.match(scannerInstallGuide, /CONTABFLOW_ALLOWED_ORIGINS/);
    assert.match(scannerInstallGuide, /ContabFlowScannerAgentSetup\.exe/);
    assert.match(scannerInstallGuide, /package-client-installer\.ps1/);
    assert.match(scannerSupportGuide, /Flujo de soporte tecnico/);
    assert.match(scannerSupportGuide, /Prueba desde produccion/);
    assert.match(scannerSupportGuide, /CORS valido/);
    assert.match(scannerSupportGuide, /AllowedOrigins/);
    assert.match(scannerSupportGuide, /ContabFlowScannerAgentSetup-YYYYMMDD-HHMMSS\.manifest\.json/);
    assert.match(scannerSupportGuide, /Prueba funcional en formularios/);
    assert.match(scannerSupportGuide, /Adjuntar imagen\/PDF/);
    assert.match(scannerSupportGuide, /Escanear desde equipo/);
    assert.match(scannerAgentProject, /net8\.0-windows/);
    assert.match(scannerAgentProject, /Content Remove="dist\\\*\*"/);
    assert.match(scannerAgentProgram, /http:\/\/127\.0\.0\.1:4567/);
    assert.match(scannerAgentProgram, /scanner-agent\.settings\.json/);
    assert.match(scannerAgentProgram, /LocalAgentSettings/);
    assert.match(scannerAgentProgram, /MapGet\("\/health"/);
    assert.match(scannerAgentProgram, /MapGet\("\/devices"/);
    assert.match(scannerAgentProgram, /MapPost\("\/scan"/);
    assert.match(scannerAgentProgram, /UseCors\("contabflow"\)/);
    assert.match(scannerAgentProgram, /WIA\.DeviceManager/);
    assert.match(scannerAgentProgram, /WIA\.ImageProcess/);
    assert.match(scannerAgentProgram, /image\/png/);
    assert.match(scannerAgentProgram, /ReEncodeJpegWithWia/);
    assert.match(scannerAgentProgram, /Quality/);
    assert.match(scannerAgentProgram, /item\.Transfer/);
    assert.match(scannerAgentReadme, /dotnet run/);
    assert.match(scannerAgentReadme, /guia-instalacion-agente-scanner-contabflow/);
    assert.match(scannerAgentReadme, /Configuracion > Scanner Local/);
    assert.match(scannerAgentReadme, /package-client-installer\.ps1/);
    assert.match(scannerAgentReadme, /ContabFlowScannerAgentSetup-YYYYMMDD-HHMMSS\.exe/);
    assert.match(scannerAgentReadme, /install-current-user\.ps1/);
    assert.match(scannerAgentReadme, /uninstall-current-user\.ps1/);
    assert.match(scannerAgentPublish, /param\(/);
    assert.match(scannerAgentPublish, /\[string\]\$OutputDir/);
    assert.match(scannerAgentPublish, /dotnet publish/);
    assert.match(scannerAgentPublish, /Remove-Item -LiteralPath \$outputDir -Recurse -Force/);
    assert.match(scannerAgentPublish, /FileAttributes\]::Normal/);
    assert.match(scannerAgentPublish, /PublishSingleFile=true/);
    assert.match(scannerAgentPackage, /IEXPRESS/);
    assert.match(scannerAgentPackage, /ContabFlowScannerAgentSetup/);
    assert.match(scannerAgentPackage, /packageFileBase/);
    assert.match(scannerAgentPackage, /win-x64-\$packageStamp/);
    assert.match(scannerAgentPackage, /staging-\$packageStamp/);
    assert.match(scannerAgentPackage, /Compress-Archive/);
    assert.match(scannerAgentPackage, /manifest\.json/);
    assert.match(scannerAgentPackage, /Start-Process -FilePath \$iexpressPath/);
    assert.match(scannerAgentPackage, /WaitForExit\(120000\)/);
    assert.match(scannerAgentPackage, /install-client\.ps1/);
    assert.match(scannerAgentPackage, /AllowedOrigins/);
    assert.match(scannerAgentInstall, /Register-ScheduledTask/);
    assert.match(scannerAgentInstall, /ContabFlow Scanner Agent/);
    assert.match(scannerAgentInstall, /scanner-agent\.settings\.json/);
    assert.match(scannerAgentInstall, /HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run/);
    assert.match(scannerAgentInstall, /Start-Process/);
    assert.match(scannerAgentUninstall, /Unregister-ScheduledTask/);
    assert.match(scannerAgentUninstall, /Remove-ItemProperty/);
    assert.match(scannerAgentSettingsExample, /allowedOrigins/);
    assert.match(invoiceCreate, /documentoFuentePathname/);
    assert.match(purchaseCreate, /requireActiveSession\(request, decoded\.uid\)/);
    assert.match(payProvider, /requireActiveSession\(request, decoded\.uid\)/);
    assert.match(invoiceCreate, /requireActiveSession\(request, decoded\.uid\)/);
    assert.match(postEntry, /requireActiveSession\(request, decodedToken\.uid\)/);
    assert.match(settings, /Sesiones activas/);
    assert.match(settings, /Cerrar sesion en todos los demas dispositivos/);
    assert.match(settings, /Historial de seguridad/);
    assert.match(settings, /Exportar CSV/);
    assert.match(settings, /Requerir MFA/);
    assert.match(settings, /Politica por empresa/);
    assert.match(settings, /precision <= 5 m/);
    assert.match(rules, /allow read, write: if false/);
    assert.doesNotMatch(rules.replace(/\/\/.*$/gm, ''), /allow [a-z, ]+: if (?!false)/);
  });
});

describe('production security and observability contracts', () => {
  it('keeps global security headers and health endpoints configured', () => {
    const nextConfig = readFileSync('next.config.ts', 'utf8');
    const landingNextConfig = readFileSync('landing/next.config.ts', 'utf8');
    const healthRoute = readFileSync('src/app/api/health/route.ts', 'utf8');
    const landingHealthRoute = readFileSync('landing/app/api/health/route.ts', 'utf8');
    const observabilityDoc = readFileSync('docs/production-security-observability.md', 'utf8');
    const firewallPlan = readFileSync('docs/vercel-firewall-rate-limit-plan.md', 'utf8');
    const firewallDraft = readFileSync('docs/vercel-firewall/contabflow-draft-rules.json', 'utf8');
    const e2eChecklist = readFileSync('docs/e2e-critical-flows-checklist.md', 'utf8');
    const performanceChecklist = readFileSync('docs/performance-seo-release-checklist.md', 'utf8');
    const supportPlaybook = readFileSync('docs/support-operations-playbook.md', 'utf8');
    const datafastTracker = readFileSync('docs/datafast-certification-tracker.md', 'utf8');
    const backupRestorePlan = readFileSync('docs/backup-restore-production-test.md', 'utf8');
    const evidenceLog = readFileSync('docs/e2e-evidence-log.md', 'utf8');
    const backupHistoryRoute = readFileSync('src/app/api/company/backups/history/route.ts', 'utf8');
    const userManual = readFileSync('docs/manual-usuario-contabflow.md', 'utf8');
    const performanceAudit = readFileSync('docs/performance-local-audit.md', 'utf8');
    const packageJson = readFileSync('package.json', 'utf8');
    const performanceInventory = readFileSync('Scripts/performance-inventory.mjs', 'utf8');
    const releaseCheck = readFileSync('Scripts/release-check.mjs', 'utf8');
    const rootVercelConfig = readFileSync('vercel.json', 'utf8');
    const landingVercelConfig = readFileSync('landing/vercel.json', 'utf8');
    const rootLayout = readFileSync('src/app/layout.tsx', 'utf8');
    const landingLayout = readFileSync('landing/app/layout.tsx', 'utf8');

    assert.match(nextConfig, /async headers\(\)/);
    assert.match(nextConfig, /X-Frame-Options/);
    assert.match(nextConfig, /X-Content-Type-Options/);
    assert.match(nextConfig, /Referrer-Policy/);
    assert.match(nextConfig, /Permissions-Policy/);
    assert.match(nextConfig, /Strict-Transport-Security/);
    assert.match(nextConfig, /VERCEL_ENV/);
    assert.doesNotMatch(nextConfig, /Content-Security-Policy-Report-Only/);
    const csp = readFileSync('src/lib/csp.ts', 'utf8');
    const middleware = readFileSync('src/middleware.ts', 'utf8');
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /'strict-dynamic'/);
    assert.match(middleware, /Content-Security-Policy/);
    assert.match(middleware, /x-nonce/);
    assert.match(csp, /http:\/\/127\.0\.0\.1:4567/);
    assert.match(csp, /eu-test\.oppwa\.com/);

    assert.match(landingNextConfig, /async headers\(\)/);
    assert.match(landingNextConfig, /X-Frame-Options/);
    assert.match(landingNextConfig, /Permissions-Policy/);
    assert.match(landingNextConfig, /Strict-Transport-Security/);
    assert.match(landingNextConfig, /Content-Security-Policy-Report-Only/);

    assert.match(healthRoute, /contabflow-saas/);
    assert.match(healthRoute, /VERCEL_GIT_COMMIT_SHA/);
    assert.match(healthRoute, /Cache-Control/);
    assert.doesNotMatch(healthRoute, /FIREBASE_SERVICE_ACCOUNT|STRIPE_SECRET_KEY|DATAFAST_BEARER_TOKEN/);

    assert.match(landingHealthRoute, /contabflow-landing/);
    assert.match(landingHealthRoute, /VERCEL_GIT_COMMIT_SHA/);
    assert.match(landingHealthRoute, /Cache-Control/);

    assert.match(observabilityDoc, /Vercel Firewall/);
    assert.match(observabilityDoc, /Rate limiting recomendado/);
    assert.match(observabilityDoc, /\/api\/health/);
    assert.match(observabilityDoc, /Revision de secretos/);
    assert.match(observabilityDoc, /Content-Security-Policy-Report-Only/);
    assert.match(observabilityDoc, /docs\/vercel-firewall\/contabflow-draft-rules\.json/);

    assert.match(firewallPlan, /POST \/api\/security\/sessions/);
    assert.match(firewallPlan, /POST \/api\/compras\/ocr/);
    assert.match(firewallPlan, /POST \/api\/stripe\/create-checkout-session/);
    assert.match(firewallDraft, /Rate limit sesiones/);
    assert.match(firewallDraft, /bot_protection/);
    assert.match(firewallDraft, /rate_limit/);

    assert.match(e2eChecklist, /Compras y CxP/);
    assert.match(e2eChecklist, /Facturacion y CxC/);
    assert.match(e2eChecklist, /Backup y restore/);
    assert.match(e2eChecklist, /Matriz ejecutable/);
    assert.match(e2eChecklist, /E2E-008/);
    assert.match(e2eChecklist, /Criterio de cierre/);
    assert.match(e2eChecklist, /Datafast puede quedar como pendiente/);
    assert.match(e2eChecklist, /docs\/e2e-evidence-log\.md/);
    assert.match(performanceChecklist, /Lighthouse Performance/);
    assert.match(performanceChecklist, /npm run performance:inventory/);
    assert.match(performanceChecklist, /reports\/performance-inventory\.json/);
    assert.match(performanceChecklist, /Search Console pendiente hasta tener dominio final/);
    assert.match(performanceAudit, /Auditoria local de performance/);
    assert.match(performanceAudit, /Lighthouse local/);
    assert.match(performanceAudit, /Client components muy grandes/);
    assert.match(supportPlaybook, /Playbook de soporte operativo/);
    assert.match(supportPlaybook, /npm run release:check/);
    assert.match(datafastTracker, /Datafast queda como integracion en pruebas/);
    assert.match(backupRestorePlan, /Prueba controlada de backup y restore/);
    assert.match(backupRestorePlan, /GET  \/api\/company\/backups/);
    assert.match(backupRestorePlan, /POST \/api\/company\/backups/);
    assert.match(backupRestorePlan, /Pruebas negativas/);
    assert.match(backupRestorePlan, /Historial visible con usuario/);
    assert.match(evidenceLog, /Bitacora de evidencia E2E/);
    assert.match(evidenceLog, /E2E-022/);
    assert.match(backupHistoryRoute, /requireActiveSession\(request, decoded\.uid\)/);
    assert.match(userManual, /Manual operativo de usuario ContabFlow/);
    assert.match(userManual, /Compras/);
    assert.match(userManual, /Formulario 104 IVA mensual/);

    assert.match(packageJson, /release:check/);
    assert.match(packageJson, /release:check:full/);
    assert.match(packageJson, /performance:inventory/);
    assert.match(performanceInventory, /performance-inventory\.json/);
    assert.match(performanceInventory, /largestClientComponents/);
    assert.match(performanceInventory, /directFirebaseImports/);
    assert.match(releaseCheck, /--with-build/);
    assert.match(releaseCheck, /npmCommand/);
    assert.match(releaseCheck, /test:accounting/);
    assert.match(releaseCheck, /--prefix', 'landing'/);

    assert.match(rootVercelConfig, /src\/app\/api\/compras\/ocr\/route\.ts/);
    assert.match(rootVercelConfig, /maxDuration/);
    assert.match(landingVercelConfig, /openapi\.vercel\.sh/);

    assert.match(rootLayout, /NEXT_PUBLIC_GA_MEASUREMENT_ID/);
    assert.match(landingLayout, /NEXT_PUBLIC_GA_MEASUREMENT_ID/);
    assert.match(landingLayout, /googletagmanager\.com/);
  });

  it('keeps large operational dialogs responsive on laptop and mobile viewports', () => {
    const invoiceDialog = readFileSync('src/app/(authed)/facturacion/_components/create-invoice-dialog.tsx', 'utf8');
    const purchaseDetailDialog = readFileSync('src/app/(authed)/compras/_components/purchase-detail-dialog.tsx', 'utf8');
    const inventoryProductDialog = readFileSync('src/app/(authed)/inventario/_components/inventory-product-dialog.tsx', 'utf8');
    const inventoryImportDialog = readFileSync('src/app/(authed)/inventario/_components/inventory-import-dialog.tsx', 'utf8');
    const inventoryCategoryDialog = readFileSync('src/app/(authed)/inventario/_components/inventory-category-dialog.tsx', 'utf8');
    const inventoryPage = readFileSync('src/app/(authed)/inventario/page.tsx', 'utf8');
    const productionPage = readFileSync('src/app/(authed)/produccion/page.tsx', 'utf8');
    const datafastCheckout = readFileSync('src/components/billing/datafast-test-checkout.tsx', 'utf8');
    const datafastResult = readFileSync('src/components/billing/datafast-result.tsx', 'utf8');
    const scannerButton = readFileSync('src/components/documents/local-scanner-button.tsx', 'utf8');

    assert.match(invoiceDialog, /w-\[calc\(100vw-16px\)\]/);
    assert.match(invoiceDialog, /max-h-\[calc\(100vh-16px\)\]/);
    assert.match(invoiceDialog, /overflow-hidden/);
    assert.match(invoiceDialog, /overflow-y-auto/);
    assert.match(invoiceDialog, /min-w-\[980px\]/);
    assert.match(invoiceDialog, /flex-col-reverse/);

    assert.match(purchaseDetailDialog, /w-\[calc\(100vw-16px\)\]/);
    assert.match(purchaseDetailDialog, /overflow-y-auto/);
    assert.match(purchaseDetailDialog, /min-w-\[760px\]/);
    assert.match(purchaseDetailDialog, /min-w-\[560px\]/);

    for (const source of [inventoryProductDialog, inventoryImportDialog, inventoryCategoryDialog]) {
      assert.match(source, /max-h-\[calc\(100vh-16px\)\]/);
      assert.match(source, /w-full/);
      assert.match(source, /overflow-y-auto/);
    }
    assert.match(inventoryPage, /w-\[calc\(100vw-16px\)\]/);

    assert.match(productionPage, /min-h-16/);
    assert.match(productionPage, /p-4 sm:p-6/);
    assert.match(productionPage, /min-w-\[920px\]/);
    assert.match(productionPage, /min-w-\[1080px\]/);

    assert.match(datafastCheckout, /grid-cols-\[minmax\(0,1fr\)_320px\]/);
    assert.match(datafastCheckout, /overflow-x-auto/);
    assert.match(datafastResult, /sm:grid-cols-2/);

    assert.match(scannerButton, /w-\[calc\(100vw-16px\)\]/);
    assert.match(scannerButton, /max-h-\[calc\(100vh-16px\)\]/);
    assert.match(scannerButton, /flex-col-reverse/);
    assert.match(scannerButton, /sm:w-auto/);
  });

  it('keeps critical write APIs behind session, company role and server-side accounting safeguards', () => {
    const guardedRoutes = [
      'src/app/api/compras/create/route.ts',
      'src/app/api/compras/[compraId]/void/route.ts',
      'src/app/api/compras/[compraId]/replace-document/route.ts',
      'src/app/api/compras/[compraId]/image/replace/route.ts',
      'src/app/api/compras/[compraId]/image/delete/route.ts',
      'src/app/api/compras/ocr/route.ts',
      'src/app/api/facturacion/create/route.ts',
      'src/app/api/accounts-payable/pay/route.ts',
      'src/app/api/accounts-payable/payments/[paymentId]/reverse/route.ts',
      'src/app/api/accounts-receivable/collect/route.ts',
      'src/app/api/accounts-receivable/withholding/route.ts',
      'src/app/api/accounts-receivable/payments/[paymentId]/reverse/route.ts',
      'src/app/api/inventario/products/upsert/route.ts',
      'src/app/api/inventario/products/delete/route.ts',
      'src/app/api/inventario/import/route.ts',
      'src/app/api/inventario/categories/upsert/route.ts',
      'src/app/api/inventario/categories/delete/route.ts',
      'src/app/api/produccion/orders/create/route.ts',
    ];

    for (const route of guardedRoutes) {
      const source = readFileSync(route, 'utf8');
      assert.match(source, /adminAuth\.verifyIdToken/, `${route} debe validar el token con Admin SDK.`);
      assert.match(source, /requireCompanyRole\(/, `${route} debe validar rol dentro de la empresa.`);
      assert.match(source, /requireActiveSession\(request,\s*decoded(?:Token)?\.uid\)/, `${route} debe validar sesion activa.`);
      assert.match(source, /NextResponse\.json/, `${route} debe responder con contrato JSON controlado.`);
    }

    const transactionalRoutes = [
      'src/app/api/compras/create/route.ts',
      'src/app/api/compras/[compraId]/void/route.ts',
      'src/app/api/facturacion/create/route.ts',
      'src/app/api/accounts-payable/pay/route.ts',
      'src/app/api/accounts-payable/payments/[paymentId]/reverse/route.ts',
      'src/app/api/accounts-receivable/collect/route.ts',
      'src/app/api/accounts-receivable/withholding/route.ts',
      'src/app/api/accounts-receivable/payments/[paymentId]/reverse/route.ts',
      'src/app/api/produccion/orders/create/route.ts',
    ];

    // La lógica atómica puede vivir en una librería que la ruta importa (src/lib/*.ts).
    const withImportedLibs = (source) =>
      [source]
        .concat(
          [...source.matchAll(/from '@\/lib\/([\w-]+)'/g)].map((match) => {
            try {
              return readFileSync(`src/lib/${match[1]}.ts`, 'utf8');
            } catch {
              return '';
            }
          })
        )
        .join('\n');

    for (const route of transactionalRoutes) {
      const source = withImportedLibs(readFileSync(route, 'utf8'));
      assert.match(source, /adminDb\.runTransaction|adminDb\.batch\(|tx\./, `${route} debe aplicar cambios atomicos.`);
      assert.match(source, /auditoria|createAuditRecordAdmin|auditRef/, `${route} debe dejar trazabilidad administrativa.`);
    }
  });

  it('keeps authenticated screens as API clients instead of direct Firestore writers', () => {
    const sourceRoots = ['src/app/(authed)', 'src/components', 'src/contexts'];
    const files = sourceRoots.flatMap((root) => walkSourceFiles(root));
    const firestoreWritePattern = /from ['"]firebase\/firestore['"]|addDoc\(|setDoc\(|updateDoc\(|deleteDoc\(/;
    const violations = files
      .map((file) => ({ file, source: readFileSync(file, 'utf8') }))
      .filter(({ source }) => firestoreWritePattern.test(source))
      .map(({ file }) => file);

    assert.deepEqual(violations, [], `Estas pantallas deben usar APIs seguras, no Firestore cliente: ${violations.join(', ')}`);
  });
});
