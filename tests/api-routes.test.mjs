import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const makeDoc = (id, data) => ({
  id,
  data: () => data,
});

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
