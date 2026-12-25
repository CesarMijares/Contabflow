import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buscarProductoPrueba, buscarUbicacionPrueba, confirmacionValida,
  ejecutarPruebaRuta, esEmpresaPrueba, type FetchApi,
} from '../src/lib/ruta-probador';

test('solo empresas PRUEBA con confirmación exacta', () => {
  assert.equal(esEmpresaPrueba('Ruta Mayorista — PRUEBA'), true);
  assert.equal(esEmpresaPrueba('Contabflow'), false);
  assert.equal(confirmacionValida('Ruta Mayorista — PRUEBA', 'Ruta Mayorista — PRUEBA'), true);
  assert.equal(confirmacionValida('Ruta Mayorista — PRUEBA', 'ruta mayorista — prueba'), false);
  assert.equal(confirmacionValida('Contabflow', 'Contabflow'), false);
});

test('busca 9 de Octubre/Pasaje 3, pasillo ajeno y producto de prueba', () => {
  const asociaciones = [
    { id: 'a1', nombre: 'Unidad Nacional', pasillos: [{ id: 'p1', nombre: 'Las Rosas' }] },
    { id: 'a2', nombre: '9 de Octubre', pasillos: [{ id: 'p2', nombre: 'Pasaje 3' }] },
  ];
  const u = buscarUbicacionPrueba(asociaciones);
  assert.equal(u.asociacion?.id, 'a2');
  assert.equal(u.pasillo?.id, 'p2');
  assert.equal(u.pasilloAjeno?.id, 'p1');
  assert.equal(buscarProductoPrueba([
    { id: 'x', codigo: 'OTRO', nombre: 'Agua' },
    { id: 'y', codigo: 'PRUEBA-AGUA-500', nombre: 'Agua PRUEBA' },
  ])?.id, 'y');
});

/** API falsa con estado: saldo del cliente, transacciones y facturas. */
function apiFalsa() {
  let saldo = 0;
  let facturaSeq = 0;
  const transacciones = new Set<string>();
  const ventasPorUuid = new Map<string, any>();
  const llamadas: string[] = [];
  const fetchApi: FetchApi = async (method, path, body: any = {}) => {
    llamadas.push(`${method} ${path.split('?')[0]}`);
    if (path.startsWith('/api/ruta/bootstrap')) {
      if (String(path).includes('prueba-aislamiento')) {
        return { status: 403, body: { error: 'No perteneces a esta empresa.' } };
      }
      return {
        status: 200,
        body: {
          version: 1,
          ubicaciones: {
            asociaciones: [
              { id: 'a1', nombre: 'Unidad Nacional', pasillos: [{ id: 'p1', nombre: 'Las Rosas' }] },
              { id: 'a2', nombre: '9 de Octubre', pasillos: [{ id: 'p2', nombre: 'Pasaje 3' }] },
            ],
          },
          productos: [{ id: 'prod1', codigo: 'PRUEBA-AGUA-500', nombre: 'Agua PRUEBA', precio: 1, stock: 60 }],
          clientes: [],
        },
      };
    }
    if (path === '/api/ruta/clientes') {
      if (body.ubicacion?.pasilloId === 'p1') {
        return { status: 400, body: { error: 'Elige un pasillo de 9 de Octubre.' } };
      }
      return { status: 200, body: { clienteId: 'cli1', nombre: body.nombre } };
    }
    if (path === '/api/ruta/carga-dia' && method === 'POST') return { status: 200, body: { duplicada: false } };
    if (path.startsWith('/api/ruta/carga-dia')) {
      return { status: 200, body: { items: [{ productoId: 'prod1', cargado: 60 }] } };
    }
    if (path === '/api/ruta/ventas') {
      const previa = ventasPorUuid.get(body.operacion_uuid);
      if (previa) return { status: 200, body: { ...previa, duplicada: true } };
      const total = body.items.reduce((s: number, i: any) => s + i.cantidad * i.precioUnitario, 0);
      const pagado = body.tipo === 'parcial' ? body.pagado : body.tipo === 'contado' ? total : 0;
      saldo += total - pagado;
      facturaSeq += 1;
      const r = {
        duplicada: false, facturaId: `f${facturaSeq}`, numero: `BOR-${facturaSeq}`,
        total, pagado, saldo: total - pagado,
      };
      ventasPorUuid.set(body.operacion_uuid, r);
      return { status: 200, body: r };
    }
    if (path === '/api/ruta/abonos') {
      if (body.numero_transaccion) {
        const clave = `${body.banco}_${body.numero_transaccion}`;
        if (transacciones.has(clave)) {
          return { status: 409, body: { error: 'Ese n.º de transacción ya fue registrado.' } };
        }
        transacciones.add(clave);
      }
      saldo -= body.monto;
      return { status: 200, body: { facturaId: body.factura_id, monto: body.monto, saldo: 0 } };
    }
    if (path.startsWith('/api/ruta/deudores')) {
      return { status: 200, body: { deudores: saldo > 0 ? [{ clienteId: 'cli1', saldo }] : [] } };
    }
    if (path === '/api/ruta/cierre') {
      return {
        status: 200,
        body: {
          cierre: {
            ventas: 6, abonos: 2, efectivoEsperado: body.efectivo_contado, diferencia: 0,
            botellas: [{ productoId: 'prod1', cargado: 60, vendido: 6, restante: 54 }],
          },
        },
      };
    }
    return { status: 404, body: { error: `Ruta no simulada: ${path}` } };
  };
  return { fetchApi, llamadas };
}

test('guion completo PASS contra API simulada, con duplicado y concurrencia', async () => {
  const { fetchApi, llamadas } = apiFalsa();
  let n = 0;
  const pasos = await ejecutarPruebaRuta({
    companyId: 'empresa-prueba', fecha: '2026-12-25', fetchApi,
    uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    efectivoContado: async () => 2,
  });
  assert.deepEqual(pasos.map((p) => [p.id, p.ok]), [
    ['bootstrap', true], ['cliente', true], ['carga', true], ['venta', true],
    ['duplicada', true], ['abono', true], ['transaccion', true],
    ['aislamiento', true], ['concurrencia', true], ['cierre', true],
  ], pasos.map((p) => `${p.id}: ${p.detalle}`).join('\n'));
  assert.ok(llamadas.filter((l) => l === 'POST /api/ruta/ventas').length >= 6);
});

test('bootstrap sin catálogo detiene la prueba con instrucción clara', async () => {
  const fetchApi: FetchApi = async () => ({
    status: 200,
    body: { version: 1, ubicaciones: { asociaciones: [] }, productos: [], clientes: [] },
  });
  const pasos = await ejecutarPruebaRuta({
    companyId: 'x', fecha: '2026-12-25', fetchApi,
    uuid: () => '00000000-0000-4000-8000-000000000001',
    efectivoContado: async () => 0,
  });
  assert.equal(pasos.length, 1);
  assert.equal(pasos[0].ok, false);
  assert.match(pasos[0].detalle, /plantilla del Mayorista Textil/);
});
