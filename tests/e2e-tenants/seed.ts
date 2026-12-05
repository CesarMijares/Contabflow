/**
 * Crea dos empresas (tenants) por las rutas reales de la API y les registra un ejercicio
 * contable completo 2025: apertura, compras, ventas, cobros, pagos, gastos, cierre de periodos
 * y asiento de cierre de resultados.
 */
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { postInvoiceAccounting } from '@/lib/invoice-authorized';
import { call, createUser, ok, type TestUser } from './harness';

export type TenantProfile = {
  key: 'A' | 'B';
  companyName: string;
  legalName: string;
  ruc: string;
  capital: number;
  clientes: { nombre: string; ruc: string; email: string }[];
  proveedores: { nombre: string; ruc: string; email: string }[];
  producto: { nombre: string; codigo: string; costo: number; precio: number };
  ventasPorMes: number; // unidades vendidas por mes
  arriendo: number;
  sueldos: number;
};

export type Tenant = TenantProfile & {
  companyId: string;
  utilidad: number;
  owner: TestUser;
  contador: TestUser;
  ids: {
    clientes: string[];
    proveedores: string[];
    facturas: string[];
    compras: string[];
    asientos: string[];
    productos: string[];
  };
  /** Textos que sólo existen en este tenant: si aparecen en la respuesta de otro tenant, hay fuga. */
  markers: string[];
};

export const PERFIL_A: TenantProfile = {
  key: 'A',
  companyName: 'Ferretería Andina Alfa',
  legalName: 'FERRETERIA ANDINA ALFA CIA. LTDA.',
  ruc: '1790012345001',
  capital: 20000,
  clientes: [
    { nombre: 'Constructora Cumbre Alfa', ruc: '1791111111001', email: 'compras@cumbre-alfa.test' },
    { nombre: 'Maestro Ramiro Alfa', ruc: '1712345678', email: 'ramiro@alfa.test' },
  ],
  proveedores: [{ nombre: 'Aceros del Pacífico Alfa', ruc: '0990011111001', email: 'ventas@aceros-alfa.test' }],
  producto: { nombre: 'Varilla corrugada Alfa 12mm', codigo: 'ALFA-VAR12', costo: 8, precio: 12.5 },
  ventasPorMes: 400,
  arriendo: 450,
  sueldos: 1100,
};

export const PERFIL_B: TenantProfile = {
  key: 'B',
  companyName: 'Panadería Bravo Sur',
  legalName: 'PANADERIA BRAVO SUR S.A.',
  ruc: '0190098765001',
  capital: 8000,
  clientes: [
    { nombre: 'Cafetería Esquina Bravo', ruc: '0192222222001', email: 'pedidos@esquina-bravo.test' },
    { nombre: 'Hotel Mirador Bravo', ruc: '0193333333001', email: 'compras@mirador-bravo.test' },
  ],
  proveedores: [{ nombre: 'Molinos Harina Bravo', ruc: '0194444444001', email: 'ventas@molinos-bravo.test' }],
  producto: { nombre: 'Pan de yuca Bravo docena', codigo: 'BRAVO-PY12', costo: 2.1, precio: 3.6 },
  ventasPorMes: 900,
  arriendo: 300,
  sueldos: 900,
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const mes = (m: number) => String(m).padStart(2, '0');
const ultimoDia = (m: number) => new Date(Date.UTC(2025, m, 0)).getUTCDate();

async function cuentas(companyId: string) {
  const snap = await adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').get();
  const byCode = new Map<string, { id: string; code: string; name: string }>();
  snap.docs.forEach((d) => byCode.set(String(d.data()!.code), { id: d.id, code: String(d.data()!.code), name: String(d.data()!.name) }));
  return (code: string) => {
    const a = byCode.get(code);
    if (!a) throw new Error(`Cuenta ${code} no existe en ${companyId}`);
    return a;
  };
}

function linea(acc: { id: string; code: string; name: string }, debe: number, haber: number, detalle = '') {
  return { accountId: acc.id, accountCode: acc.code, accountName: acc.name, debe: r2(debe), haber: r2(haber), detalle };
}

export async function seedTenant(p: TenantProfile): Promise<Tenant> {
  const k = p.key.toLowerCase();
  const owner = await createUser(`owner-${k}`, `duena.${k}@tenant-${k}.test`);
  const contador = await createUser(`contador-${k}`, `contador.${k}@tenant-${k}.test`);

  // 1. Empresa (ruta real de registro)
  const created = await ok('company/create', 'POST', {
    user: owner,
    body: { companyName: p.companyName, legalName: p.legalName, ruc: p.ruc, country: 'EC', currency: 'USD', plan: 'trial' },
  });
  const companyId: string = created.companyId ?? created.company?.id ?? created.id;
  if (!companyId) throw new Error(`company/create no devolvió companyId: ${JSON.stringify(created)}`);

  // Plan pagado vigente (equivale a un pago aprobado; el pago real no es parte de esta prueba)
  await adminDb.collection('companies').doc(companyId).update({
    plan: 'pro',
    planExpiresAt: Timestamp.fromDate(new Date('2027-12-31T00:00:00Z')),
  });

  // Segundo usuario del tenant, con rol contador
  await adminDb.collection('companies').doc(companyId).collection('users').doc(contador.uid).set({
    uid: contador.uid,
    email: contador.email,
    role: 'contador',
    status: 'active',
  });
  await adminDb.collection('users').doc(contador.uid).set({ companyIds: [companyId], activeCompanyId: companyId }, { merge: true });

  // 2. Plan de cuentas completo para el ejercicio
  const nuevas = [
    ['1300', 'IVA en compras (crédito tributario)', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
    ['1400', 'Inventario de mercadería', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
    ['1500', 'Muebles y equipos', 'ASSET', 'DEBIT', 'NON_CURRENT_ASSET'],
    ['2100', 'IVA en ventas por pagar', 'LIABILITY', 'CREDIT', 'CURRENT_LIABILITY'],
    ['2200', 'Sueldos por pagar', 'LIABILITY', 'CREDIT', 'CURRENT_LIABILITY'],
    ['3100', 'Resultados acumulados', 'EQUITY', 'CREDIT', 'EQUITY'],
    ['4100', 'Ventas de mercadería', 'INCOME', 'CREDIT', 'INCOME'],
    ['5100', 'Costo de ventas', 'EXPENSE', 'DEBIT', 'EXPENSE'],
    ['5200', 'Sueldos y salarios', 'EXPENSE', 'DEBIT', 'EXPENSE'],
    ['5300', 'Arriendo del local', 'EXPENSE', 'DEBIT', 'EXPENSE'],
  ];
  for (const [codigo, nombre, tipoCuenta, naturalezaCuenta, grupoEstadoFinanciero] of nuevas) {
    await ok('plan-cuentas', 'POST', {
      user: owner,
      body: { companyId, codigo, nombre, tipoCuenta, naturalezaCuenta, grupoEstadoFinanciero, nivelCuenta: 1 },
    });
  }
  // Las rutas de factura buscan "Ventas" antes que "Ingresos": dejamos 4000 como grupo de ingresos sin uso.
  const acc = await cuentas(companyId);
  const asientos: string[] = [];
  const asiento = async (date: string, description: string, lines: ReturnType<typeof linea>[], user = contador) => {
    const r = await ok('accounting/post-entry', 'POST', { user, body: { companyId, date, description, reference: { module: 'manual' }, lines } });
    if (r?.entryId) asientos.push(r.entryId);
    return r;
  };

  // 3. Apertura (enero): capital en banco + equipos
  await asiento('2025-01-02', `Apertura ${p.companyName}`, [
    linea(acc('1100'), p.capital, 0, 'Aporte en banco'),
    linea(acc('1500'), 2500, 0, 'Equipos'),
    linea(acc('3000'), 0, p.capital + 2500, 'Capital social'),
  ], owner);

  // 4. Terceros
  const clienteIds: string[] = [];
  for (const c of p.clientes) {
    const r = await ok('clientes/create', 'POST', { user: owner, body: { companyId, ...c, tipoId: c.ruc.length === 13 ? 'ruc' : 'cedula', telefono: '0999999999', direccion: `Dirección ${c.nombre}` } });
    clienteIds.push(r.id ?? r.clientId ?? r.cliente?.id);
  }
  const proveedorIds: string[] = [];
  for (const pr of p.proveedores) {
    const r = await ok('proveedores/create', 'POST', { user: owner, body: { companyId, ...pr, tipoId: 'ruc', telefono: '0988888888', direccion: `Bodega ${pr.nombre}` } });
    proveedorIds.push(r.id ?? r.providerId ?? r.proveedor?.id);
  }

  // 5. Compras trimestrales a crédito y su pago al mes siguiente
  const compraIds: string[] = [];
  const productoIds: string[] = [];
  const unidadesTrimestre = p.ventasPorMes * 3;
  for (const m of [1, 4, 7, 10]) {
    const r = await ok('compras/create', 'POST', {
      user: contador,
      body: {
        companyId,
        proveedor: { id: proveedorIds[0], nombre: p.proveedores[0].nombre, ruc: p.proveedores[0].ruc },
        fecha: `2025-${mes(m)}-05`,
        numeroDocumento: `001-001-${String(1000 + m).padStart(9, '0')}`,
        formaPago: 'credito',
        items: [
          productoIds[0]
            ? { productId: productoIds[0], nombre: p.producto.nombre, codigo: p.producto.codigo, cantidad: unidadesTrimestre, precioCompra: p.producto.costo, precioVenta: p.producto.precio, ivaPorcentaje: 15 }
            : { isNewProduct: true, nombre: p.producto.nombre, codigo: p.producto.codigo, cantidad: unidadesTrimestre, precioCompra: p.producto.costo, precioVenta: p.producto.precio, ivaPorcentaje: 15 },
        ],
      },
    });
    const compraId = r.compraId ?? r.id;
    compraIds.push(compraId);
    if (!productoIds[0]) {
      const prods = await adminDb.collection('companies').doc(companyId).collection('productos').get();
      productoIds.push(prods.docs[0].id);
    }
    const total = r2(unidadesTrimestre * p.producto.costo * 1.15);
    await ok('accounts-payable/pay', 'POST', {
      user: contador,
      body: { companyId, compraId, date: `2025-${mes(m + 1)}-10`, payments: [{ method: 'transferencia', amount: total, reference: `TRF-${p.key}-${m}` }] },
    });
  }

  // 6. Ventas mensuales a crédito (factura), cobro el mismo mes, costo de ventas y gastos
  const facturaIds: string[] = [];
  for (let m = 1; m <= 12; m++) {
    const cliente = p.clientes[m % 2];
    const r = await ok('facturacion/create', 'POST', {
      user: contador,
      body: {
        companyId,
        cliente: { id: clienteIds[m % 2], nombre: cliente.nombre, ruc: cliente.ruc, email: cliente.email, direccion: `Dirección ${cliente.nombre}` },
        fechaEmision: `2025-${mes(m)}-15`,
        formaPago: 'credito',
        observaciones: `Venta mensual ${p.companyName} ${mes(m)}/2025`,
        items: [{ productoId: productoIds[0], codigo: p.producto.codigo, descripcion: p.producto.nombre, cantidad: p.ventasPorMes, precioUnitario: p.producto.precio, descuento: 0, tarifaIva: 15 }],
      },
    });
    const facturaId = r.invoiceId ?? r.facturaId ?? r.id;
    facturaIds.push(facturaId);
    // El borrador no contabiliza: se simula la autorización del SRI (la fecha de 2025 ya
    // no se podría emitir) y se corre el mismo paso que se ejecuta tras autorizar.
    await adminDb.collection('companies').doc(companyId).collection('facturas').doc(facturaId).set(
      {
        numero: `001-001-${String(m).padStart(9, '0')}`,
        estado: 'Emitida',
        estadoSRI: 'AUTORIZADO',
        claveAcceso: `1501${'2025'}01${p.ruc}1001001${String(m).padStart(9, '0')}12345678${'1'}0`.padEnd(49, '0').slice(0, 49),
      },
      { merge: true }
    );
    await postInvoiceAccounting(companyId, facturaId);
    const totalFactura = r2(p.ventasPorMes * p.producto.precio * 1.15);
    if (m < 12) {
      // diciembre queda por cobrar al cierre (saldo de cartera real)
      await ok('accounts-receivable/collect', 'POST', {
        user: contador,
        body: { companyId, facturaId, amount: totalFactura, date: `2025-${mes(m)}-28`, method: 'transferencia', reference: `DEP-${p.key}-${m}` },
      });
    }
    const dia = ultimoDia(m);
    await asiento(`2025-${mes(m)}-${dia}`, `Costo de ventas ${mes(m)}/2025`, [
      linea(acc('5100'), p.ventasPorMes * p.producto.costo, 0),
      linea(acc('1400'), 0, p.ventasPorMes * p.producto.costo),
    ]);
    await asiento(`2025-${mes(m)}-${dia}`, `Rol de pagos ${mes(m)}/2025`, [
      linea(acc('5200'), p.sueldos, 0),
      linea(acc('1100'), 0, p.sueldos),
    ]);
    await asiento(`2025-${mes(m)}-${dia}`, `Arriendo ${mes(m)}/2025`, [
      linea(acc('5300'), p.arriendo, 0),
      linea(acc('1100'), 0, p.arriendo),
    ]);
  }

  // 7. Liquidación de IVA anual (simplificada): IVA ventas − IVA compras pagado al SRI
  const ivaVentas = r2(12 * p.ventasPorMes * p.producto.precio * 0.15);
  const ivaCompras = r2(4 * unidadesTrimestre * p.producto.costo * 0.15);
  await asiento('2025-12-31', 'Liquidación IVA 2025', [
    linea(acc('2100'), ivaVentas, 0),
    linea(acc('1300'), 0, ivaCompras),
    linea(acc('1100'), 0, r2(ivaVentas - ivaCompras)),
  ]);

  // 8. Cierre de resultados: salda TODAS las cuentas de ingreso y gasto con saldo → Resultados acumulados
  const linesSnap = await adminDb.collection('companies').doc(companyId).collection('journal_lines').get();
  const accSnap = await adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').get();
  const tipo = new Map(accSnap.docs.map((d) => [d.id, String(d.data()!.type)]));
  const saldo = new Map<string, number>();
  for (const d of linesSnap.docs) {
    const l = d.data()!;
    const id = String(l.accountId);
    if (!['INCOME', 'EXPENSE'].includes(tipo.get(id) ?? '')) continue;
    saldo.set(id, r2((saldo.get(id) ?? 0) + Number(l.debe || 0) - Number(l.haber || 0)));
  }
  const cierre: ReturnType<typeof linea>[] = [];
  let utilidad = 0;
  for (const [id, s] of saldo) {
    if (Math.abs(s) < 0.005) continue;
    const a = accSnap.docs.find((d) => d.id === id)!.data()!;
    const ref = { id, code: String(a.code), name: String(a.name) };
    cierre.push(s > 0 ? linea(ref, 0, s) : linea(ref, -s, 0));
    utilidad = r2(utilidad - s);
  }
  cierre.push(utilidad >= 0 ? linea(acc('3100'), 0, utilidad) : linea(acc('3100'), -utilidad, 0));
  await asiento('2025-12-31', 'Cierre del ejercicio 2025', cierre, owner);

  // 9. Cierre de los 12 periodos
  for (let m = 1; m <= 12; m++) {
    await ok('periodos/close', 'POST', {
      user: owner,
      body: { companyId, periodId: `2025-${mes(m)}`, year: 2025, month: m, startDate: `2025-${mes(m)}-01`, endDate: `2025-${mes(m)}-${ultimoDia(m)}` },
    });
  }

  const markers = [
    p.companyName,
    p.legalName,
    p.ruc,
    p.producto.nombre,
    p.producto.codigo,
    ...p.clientes.flatMap((c) => [c.nombre, c.ruc, c.email]),
    ...p.proveedores.flatMap((x) => [x.nombre, x.ruc, x.email]),
    companyId,
  ];

  return {
    ...p,
    utilidad,
    companyId,
    owner,
    contador,
    ids: { clientes: clienteIds, proveedores: proveedorIds, facturas: facturaIds, compras: compraIds, asientos, productos: productoIds },
    markers,
  };
}

export { call };
