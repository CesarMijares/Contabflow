import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CATALOGO_DEMO, CLIENTES_DEMO, DEMO_NOMBRE, DEUDA_DEMO_TOTAL, MENU_DEMO,
  UUIDS_SIEMBRA, VENTAS_DEMO, confirmacionDemoValida, esEmpresaDemo,
  sembrarVentasDemo, stockDescontadoSiembra, uuidCargaDemo, uuidDesdeClave,
} from '../src/lib/ruta-demo';
import type { FetchApi } from '../src/lib/ruta-probador';

test('solo la empresa demo exacta, con confirmación exacta', () => {
  assert.equal(esEmpresaDemo(DEMO_NOMBRE), true);
  assert.equal(esEmpresaDemo('Ruta Mayorista — PRUEBA'), false);
  assert.equal(esEmpresaDemo('Restaurante — DEMO 2'), false);
  assert.equal(confirmacionDemoValida(DEMO_NOMBRE), true);
  assert.equal(confirmacionDemoValida('restaurante — demo'), false);
  assert.equal(confirmacionDemoValida(''), false);
});

test('menú creíble: precios $1,00–$4,50, stock e IVA 15 %', () => {
  assert.equal(MENU_DEMO.length, 8);
  for (const p of MENU_DEMO) {
    assert.ok(p.precio >= 1 && p.precio <= 4.5, p.nombre);
    assert.ok(p.stock >= 20, p.nombre);
    assert.equal(p.tarifaIva, 15);
    assert.match(p.codigo, /^DEMO-/);
  }
  assert.equal(new Set(MENU_DEMO.map((p) => p.id)).size, MENU_DEMO.length);
});

test('sin mesas ni Terraza: Salón + asociaciones de Johanna y clientes de locales', async () => {
  assert.equal(CLIENTES_DEMO.filter((c) => c.nombre.startsWith('Mesa ')).length, 0);
  assert.ok(CATALOGO_DEMO.some((a) => a.nombre === 'Salón'));
  assert.ok(!CATALOGO_DEMO.some((a) => a.nombre === 'Terraza'));
  const nombres = CATALOGO_DEMO.map((a) => a.nombre);
  for (const n of ['Juan Montalvo', 'Unidad Nacional', '9 de Octubre', 'La Merced', '22 de Enero', 'Pueblos Unidos', '6 de Junio', '15 de Agosto']) {
    assert.ok(nombres.includes(n), n);
  }
  const oct = CATALOGO_DEMO.find((a) => a.nombre === '9 de Octubre')!;
  assert.deepEqual(oct.pasillos.map((x) => x.nombre), ['Pasaje 1', 'Pasaje 2', 'Pasaje 3', 'Pasaje 4', 'Pasaje 5', 'Pasaje 6']);
  const ene = CATALOGO_DEMO.find((a) => a.nombre === '22 de Enero')!;
  assert.deepEqual(ene.pasillos.map((x) => x.nombre), ['Pasaje 1', 'Pasaje 2', 'Pasaje 3']);
  const uni = CATALOGO_DEMO.find((a) => a.nombre === 'Unidad Nacional')!;
  assert.ok(uni.pasillos.some((x) => x.nombre === 'Las Rosas'));
  assert.ok(!ene.pasillos.some((x) => x.nombre === 'Las Rosas'));
  const { FOTOS_DEMO } = await import('../src/lib/ruta-demo-fotos');
  for (const p of MENU_DEMO) assert.match(FOTOS_DEMO[p.id], /^data:image\/jpeg;base64,/);
  for (const c of CLIENTES_DEMO) {
    const aso = CATALOGO_DEMO.find((a) => a.id === c.ubicacion.asociacionId);
    assert.ok(aso, c.nombre);
    assert.ok(aso!.pasillos.some((p) => p.id === c.ubicacion.pasilloId), c.nombre);
  }
});

test('deudas de siembra cuadran y suman $28,50', () => {
  const precio = new Map(MENU_DEMO.map((p) => [p.id, p.precio]));
  for (const v of VENTAS_DEMO) {
    const total = v.items.reduce((s, i) => s + precio.get(i.productoId)! * i.cantidad, 0);
    assert.equal(Math.round((total - (v.pagado ?? 0)) * 100), Math.round(v.saldoEsperado * 100));
    assert.ok(CLIENTES_DEMO.some((c) => c.id === v.clienteId));
  }
  assert.equal(DEUDA_DEMO_TOTAL, 28.5);
  assert.equal(new Set(UUIDS_SIEMBRA).size, VENTAS_DEMO.length);
  const descontado = stockDescontadoSiembra();
  for (const [id, n] of Object.entries(descontado)) {
    assert.ok(n <= MENU_DEMO.find((p) => p.id === id)!.stock);
  }
});

test('UUID de carga determinista por fecha y con formato válido', () => {
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.match(uuidCargaDemo('2027-01-15'), re);
  assert.equal(uuidCargaDemo('2027-01-15'), uuidCargaDemo('2027-01-15'));
  assert.notEqual(uuidCargaDemo('2027-01-15'), uuidCargaDemo('2027-01-16'));
  assert.equal(uuidDesdeClave('x'), uuidDesdeClave('x'));
});

/** API falsa con idempotencia por UUID, como la real. */
function apiFalsa() {
  const operaciones = new Map<string, any>();
  const saldos = new Map<string, number>();
  const precio = new Map(MENU_DEMO.map((p) => [p.id, p.precio]));
  const fetchApi: FetchApi = async (method, path, body: any = {}) => {
    if (path.startsWith('/api/ruta/deudores')) {
      return {
        status: 200,
        body: { deudores: [...saldos.entries()].map(([clienteId, saldo]) => ({ clienteId, saldo })) },
      };
    }
    const uuid = String(body.operacion_uuid);
    if (operaciones.has(uuid)) {
      return { status: 200, body: { duplicada: true, ...operaciones.get(uuid) } };
    }
    let resultado: any = { monto: 0 };
    if (path === '/api/ruta/ventas') {
      const total = body.items.reduce(
        (s: number, i: any) => s + precio.get(i.productoId)! * i.cantidad, 0);
      const saldo = Math.round((total - (body.pagado ?? 0)) * 100) / 100;
      saldos.set(body.cliente_id, (saldos.get(body.cliente_id) ?? 0) + saldo);
      resultado = { facturaId: `fac-${uuid}`, total, saldo };
    }
    operaciones.set(uuid, resultado);
    return { status: 200, body: resultado };
  };
  return { fetchApi, saldos };
}

test('sembrar dos veces no duplica ni infla deudas (idempotente)', async () => {
  const { fetchApi, saldos } = apiFalsa();
  const deps = { companyId: 'demo-1', fecha: '2027-01-15', fetchApi };
  const primera = await sembrarVentasDemo(deps);
  assert.ok(primera.every((p) => p.ok), JSON.stringify(primera));
  const segunda = await sembrarVentasDemo(deps);
  assert.ok(segunda.every((p) => p.ok), JSON.stringify(segunda));
  assert.match(segunda[0].detalle, /no se duplicó/);
  const total = [...saldos.values()].reduce((s, v) => s + v, 0);
  assert.equal(Math.round(total * 100), 2850);
  assert.equal(saldos.size, VENTAS_DEMO.length);
});

test('limpieza de mesas sin índice compuesto: saldo en memoria', async () => {
  const { mesaViejaSinSaldo } = await import('../src/lib/ruta-demo');
  assert.equal(mesaViejaSinSaldo([]), true);
  assert.equal(mesaViejaSinSaldo([{ saldoRuta: 0 }, {}]), true);
  assert.equal(mesaViejaSinSaldo([{ saldoRuta: 0 }, { saldoRuta: 6 }]), false);
  const { readFileSync } = await import('node:fs');
  const ruta = readFileSync(new URL('../src/app/api/ruta-demo/route.ts', import.meta.url), 'utf8');
  // clienteId == + saldoRuta > pediría índice compuesto (FAILED_PRECONDITION).
  assert.ok(!ruta.includes("where('saldoRuta'"), 'la ruta no debe filtrar saldoRuta en Firestore');
  assert.ok(ruta.includes("where('clienteId', '==', mesaId)"));
});
