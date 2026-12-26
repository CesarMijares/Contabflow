import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pasillosDe, pidePlaca, resumenVenta, validarAbono } from '../src/lib/calculos';
import { nuevaOperacion, reintentarOperacion, sincronizarCola, type AlmacenCola } from '../src/lib/cola';
import type { Asociacion, OperacionCola } from '../src/lib/tipos';

const lineas = [{ productoId: 'agua', nombre: 'Agua', precio: 1, cantidad: 2 }];

test('venta contado en efectivo calcula el vuelto', () => {
  const r = resumenVenta({ lineas, tipo: 'contado', metodo: 'efectivo', clienteId: null, entrega: 5 });
  assert.equal(r.error, null);
  assert.equal(r.total, 2);
  assert.equal(r.pagado, 2);
  assert.equal(r.vuelto, 3);
  assert.equal(r.deuda, 0);
});

test('venta parcial deja deuda y fiado exige cliente', () => {
  const parcial = resumenVenta({ lineas, tipo: 'parcial', metodo: 'efectivo', clienteId: 'c1', entrega: 1 });
  assert.equal(parcial.deuda, 1);
  const fiadoSinCliente = resumenVenta({ lineas, tipo: 'fiado', metodo: 'efectivo', clienteId: null, entrega: 0 });
  assert.match(fiadoSinCliente.error ?? '', /cliente identificado/);
  const parcialTotal = resumenVenta({ lineas, tipo: 'parcial', metodo: 'efectivo', clienteId: 'c1', entrega: 2 });
  assert.match(parcialTotal.error ?? '', /contado/);
});

test('abono valida saldo y transacción obligatoria salvo efectivo', () => {
  assert.equal(
    validarAbono({ saldo: 3, monto: 3, metodo: 'efectivo', banco: '', numeroTransaccion: '' }),
    null,
  );
  assert.match(
    validarAbono({ saldo: 3, monto: 4, metodo: 'efectivo', banco: '', numeroTransaccion: '' }) ?? '',
    /saldo/,
  );
  assert.match(
    validarAbono({ saldo: 3, monto: 1, metodo: 'deuna', banco: 'Deuna', numeroTransaccion: '' }) ?? '',
    /transacción es obligatorio/,
  );
});

const catalogo: Asociacion[] = [
  {
    id: 'a1',
    nombre: '9 de Octubre',
    pasillos: [
      { id: 'p1', nombre: 'Pasaje 1', bloques: 0 },
      { id: 'p2', nombre: 'Pasaje 2', bloques: 0 },
    ],
  },
  { id: 'a2', nombre: 'Unidad Nacional', pasillos: [{ id: 'p3', nombre: 'Las Rosas', bloques: 0 }] },
];

test('cascada de ubicación sale del catálogo y Pasaje 1 de 9 de Octubre pide placa', () => {
  assert.deepEqual(pasillosDe(catalogo, 'a2').map((p) => p.nombre), ['Las Rosas']);
  assert.equal(pidePlaca(catalogo, 'a1', 'p1'), true);
  assert.equal(pidePlaca(catalogo, 'a1', 'p2'), false);
  assert.equal(pidePlaca(catalogo, 'a2', 'p3'), false);
});

function almacenMemoria(): AlmacenCola & { ops: Map<string, OperacionCola> } {
  const ops = new Map<string, OperacionCola>();
  return {
    ops,
    async listar() {
      return [...ops.values()];
    },
    async guardar(op) {
      ops.set(op.uuid, op);
    },
    async borrar(uuid) {
      ops.delete(uuid);
    },
  };
}

const op = (uuid: string, creadaEn: string) =>
  nuevaOperacion({
    companyId: 'empresa1',
    ruta: '/api/ruta/ventas',
    cuerpo: { fecha: '2026-12-25', tipo: 'contado', items: [] },
    etiqueta: `Venta ${uuid}`,
    uuid,
    ahora: creadaEn,
  });

test('la operación lleva su UUID y companyId en el cuerpo', () => {
  const o = op('uuid-1', '2026-12-25T10:00:00Z');
  assert.equal(o.cuerpo.operacion_uuid, 'uuid-1');
  assert.equal(o.cuerpo.companyId, 'empresa1');
  assert.equal(o.estado, 'por-enviar');
});

test('sin señal la cola espera y al volver envía una sola vez con el mismo UUID', async () => {
  const almacen = almacenMemoria();
  await almacen.guardar(op('uuid-1', '2026-12-25T10:00:00Z'));
  await almacen.guardar(op('uuid-2', '2026-12-25T10:01:00Z'));

  const sinSenal = await sincronizarCola(almacen, async () => {
    throw new Error('offline');
  });
  assert.equal(sinSenal.enviadas, 0);
  assert.equal(sinSenal.quedan, 2);

  const enviados: string[] = [];
  const conSenal = await sincronizarCola(almacen, async (o) => {
    enviados.push(o.uuid);
    return { ok: true, duplicada: o.uuid === 'uuid-1' };
  });
  assert.deepEqual(enviados, ['uuid-1', 'uuid-2']);
  assert.equal(conSenal.enviadas, 2);
  assert.equal(conSenal.duplicadas, 1);
  assert.equal(conSenal.quedan, 0);
});

test('error definitivo queda visible y no bloquea; reintento manual lo reactiva', async () => {
  const almacen = almacenMemoria();
  await almacen.guardar(op('uuid-malo', '2026-12-25T10:00:00Z'));
  await almacen.guardar(op('uuid-bueno', '2026-12-25T10:01:00Z'));

  const r = await sincronizarCola(almacen, async (o) =>
    o.uuid === 'uuid-malo'
      ? { ok: false, error: 'El pasillo no pertenece a la asociación.', reintentable: false }
      : { ok: true },
  );
  assert.equal(r.enviadas, 1);
  assert.equal(r.quedan, 1);
  const queda = [...almacen.ops.values()][0];
  assert.equal(queda.estado, 'error');
  assert.match(queda.ultimoError ?? '', /pasillo/);

  await reintentarOperacion(almacen, 'uuid-malo');
  assert.equal([...almacen.ops.values()][0].estado, 'por-enviar');
  const r2 = await sincronizarCola(almacen, async () => ({ ok: true }));
  assert.equal(r2.quedan, 0);
});
