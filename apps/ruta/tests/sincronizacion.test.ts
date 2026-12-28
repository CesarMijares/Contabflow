import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  esperaReintentoMs,
  mostrarReintentar,
  nuevaOperacion,
  sincronizarCola,
  textoEstadoCola,
  type AlmacenCola,
} from '../src/lib/cola';
import type { OperacionCola } from '../src/lib/tipos';

function almacenMemoria(): AlmacenCola & { ops: Map<string, OperacionCola> } {
  const ops = new Map<string, OperacionCola>();
  return {
    ops,
    listar: async () => [...ops.values()],
    guardar: async (op) => void ops.set(op.uuid, op),
    borrar: async (uuid) => void ops.delete(uuid),
  };
}

const op = (uuid: string) =>
  nuevaOperacion({
    companyId: 'empresa1',
    ruta: '/api/ruta/ventas',
    cuerpo: { fecha: '2026-12-26', tipo: 'contado', items: [] },
    etiqueta: `Venta ${uuid}`,
    uuid,
    ahora: '2026-12-26T10:00:00Z',
  });

test('tras recargar, la operación por-enviar muestra Reintentar y el motivo persistido', async () => {
  const almacen = almacenMemoria();
  await almacen.guardar(op('uuid-1'));
  const r = await sincronizarCola(almacen, async () => ({
    ok: false,
    error: 'Sin conexión.',
    reintentable: true,
    tipo: 'red' as const,
  }));
  assert.equal(r.motivo, 'red');
  // Simula recarga: se lee solo lo persistido, sin estado en memoria.
  const persistida = (await almacen.listar())[0];
  assert.equal(persistida.estado, 'por-enviar');
  assert.equal(mostrarReintentar(persistida, false), true);
  assert.match(textoEstadoCola(persistida, true, false), /Se reintenta solo/);
  assert.doesNotMatch(textoEstadoCola(persistida, true, false), /al volver la señal/);
  assert.match(textoEstadoCola(persistida, false, false), /al volver la señal/);
});

test('al abrir en línea la cola persistida se envía sola con el mismo UUID', async () => {
  const almacen = almacenMemoria();
  await almacen.guardar({ ...op('uuid-1'), estado: 'enviando', intentos: 2, ultimoError: 'Sin conexión.' });
  const enviados: string[] = [];
  const r = await sincronizarCola(almacen, async (o) => {
    enviados.push(String(o.cuerpo.operacion_uuid));
    return { ok: true };
  });
  assert.deepEqual(enviados, ['uuid-1']);
  assert.equal(r.quedan, 0);
});

test('sesión vencida y MFA conservan la cola con motivo claro', async () => {
  for (const tipo of ['sesion', 'mfa'] as const) {
    const almacen = almacenMemoria();
    await almacen.guardar(op('uuid-1'));
    const r = await sincronizarCola(almacen, async () => ({
      ok: false,
      error: tipo === 'sesion' ? 'Tu sesión venció.' : 'Falta verificar el código de dos pasos.',
      reintentable: true,
      tipo,
    }));
    assert.equal(r.motivo, tipo);
    const queda = (await almacen.listar())[0];
    assert.equal(queda.estado, 'por-enviar');
    assert.equal(queda.ultimoErrorTipo, tipo);
    assert.equal(mostrarReintentar(queda, false), true);
  }
});

test('la espera de reintento crece y tiene tope', () => {
  assert.equal(esperaReintentoMs(0), 5_000);
  assert.equal(esperaReintentoMs(1), 10_000);
  assert.equal(esperaReintentoMs(3), 40_000);
  assert.equal(esperaReintentoMs(20), 60_000);
});

test('la app reintenta al volver la señal, al primer plano y periódicamente', () => {
  const page = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /addEventListener\('online'/);
  assert.match(page, /visibilitychange/);
  assert.match(page, /esperaReintentoMs\(intentos\)/);
  assert.match(page, /sincronizarRef\.current\(\)/);
  assert.match(page, /mostrarReintentar\(op, sincronizando\)/);
  assert.match(page, /Sincronizando…/);
});

test('fiado sin ubicación: completar en la tarjeta reenvía con el mismo UUID', async () => {
  const { completarUbicacionOperacion, necesitaUbicacion } = await import('../src/lib/cola');
  const almacen = almacenMemoria();
  const venta = nuevaOperacion({
    companyId: 'empresa1',
    ruta: '/api/ruta/ventas',
    cuerpo: { fecha: '2026-12-27', tipo: 'fiado', cliente_id: 'cli-mochilas', items: [] },
    etiqueta: 'Venta $1,00 · las mochilas',
    uuid: 'uuid-mochilas',
    ahora: '2026-12-27T10:00:00Z',
  });
  await almacen.guardar(venta);
  await sincronizarCola(almacen, async () => ({
    ok: false,
    error: 'El fiado necesita la ubicación del local.',
    reintentable: false,
    tipo: 'validacion' as const,
    codigo: 'FIADO_SIN_UBICACION',
  }));
  const atascada = (await almacen.listar())[0];
  assert.equal(atascada.estado, 'error');
  assert.equal(atascada.ultimoErrorCodigo, 'FIADO_SIN_UBICACION');
  assert.equal(necesitaUbicacion(atascada), true);
  await completarUbicacionOperacion(almacen, 'uuid-mochilas', {
    asociacionId: '9-de-octubre',
    pasilloId: 'pasaje-3',
    bloque: null,
    local: '118',
    referencia: '',
  });
  const lista = (await almacen.listar())[0];
  assert.equal(lista.estado, 'por-enviar');
  assert.equal(lista.cuerpo.operacion_uuid, 'uuid-mochilas');
  const nuevo = lista.cuerpo.cliente_nuevo as { nombre: string; ubicacion: { local: string } };
  assert.equal(nuevo.nombre, 'las mochilas');
  assert.equal(nuevo.ubicacion.local, '118');
  const enviados: string[] = [];
  const r = await sincronizarCola(almacen, async (o) => {
    enviados.push(String(o.cuerpo.operacion_uuid));
    return { ok: true };
  });
  assert.deepEqual(enviados, ['uuid-mochilas']);
  assert.equal(r.quedan, 0);
});

test('error de servidor en cola dice qué pasa y conserva la referencia', async () => {
  const almacen = almacenMemoria();
  await almacen.guardar(op('uuid-1'));
  await sincronizarCola(almacen, async () => ({
    ok: false,
    error: 'No se pudo registrar la operación de ruta. (ref. 13MHE6)',
    reintentable: true,
    tipo: 'servidor' as const,
  }));
  const persistida = (await almacen.listar())[0];
  const texto = textoEstadoCola(persistida, true, false);
  assert.match(texto, /no pudo registrarla todavía/);
  assert.match(texto, /13MHE6/);
  assert.match(texto, /avisa con esa referencia/);
});
