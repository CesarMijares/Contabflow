import assert from 'node:assert/strict';
import test from 'node:test';
import { resumenDiaRuta } from '../src/lib/ruta-dia';
import { errorFiadoSinUbicacion } from '../src/lib/ruta';
import { sanitizarUbicacion, textoUbicacion } from '../src/lib/ubicaciones';

/* Caso real de César 2026-12-27: 126 aguas, consumidor final 70,
   sobraron 3, gastos 33,15, por cobrar 44,25. Salieron 123, fiadas 53;
   si cobró 8,75 de fiado en el día y no está en el efectivo contado,
   el resumen debe mostrar falta 8,75, no esconderla. */
test('resumen del día explica la diferencia de 8,75 del caso de César', () => {
  const r = resumenDiaRuta({
    fecha: '2026-12-27',
    carga: [{ productoId: 'agua', nombre: 'Aguas', cargado: 126, vendido: 123, consumo: 0, merma: 0, restante: 3 }],
    inicial: { agua: 126 },
    ops: [
      { tipo: 'venta', detalle: { tipo: 'contado', metodo: 'efectivo' }, resultado: { total: 70, pagado: 70, saldo: 0 } },
      { tipo: 'venta', detalle: { tipo: 'fiado', metodo: 'efectivo' }, resultado: { total: 53, pagado: 0, saldo: 53 } },
      { tipo: 'abono', detalle: { metodo: 'efectivo' }, resultado: { monto: 8.75 } },
      { tipo: 'gasto', detalle: { metodo: 'efectivo', concepto: 'gastos' }, monto: 33.15 },
    ],
    deudores: [{ clienteNombre: 'Clientes fiado', saldo: 44.25, ubicacionTexto: '9 de Octubre · Pasaje 2' }],
    conteoFinal: { agua: 3 },
    efectivoContado: 36.85,
  });
  assert.equal(r.inventarioInicial, 126);
  assert.equal(r.inventarioFinalContado, 3);
  assert.equal(r.consumidorFinal, 70);
  assert.equal(r.fiadoNuevo, 53);
  assert.equal(r.cobrosFiado, 8.75);
  assert.equal(r.gastos, 33.15);
  assert.equal(r.porCobrar, 44.25);
  assert.equal(r.efectivoEsperado, 45.6);
  assert.equal(r.diferenciaDinero, -8.75);
  assert.equal(r.estadoDinero, 'falta');
});

test('resumen: saldo cero y sobra se distinguen', () => {
  const base = {
    fecha: '2026-12-29',
    carga: [{ productoId: 'j', nombre: 'Jamaica', cargado: 10, vendido: 4, consumo: 1, merma: 1, restante: 4 }],
    ops: [{ tipo: 'venta', detalle: { tipo: 'contado', metodo: 'efectivo' }, resultado: { total: 4, pagado: 4, saldo: 0 } }],
    deudores: [],
    conteoFinal: { j: 4 },
  };
  assert.equal(resumenDiaRuta({ ...base, efectivoContado: 4 }).estadoDinero, 'cero');
  assert.equal(resumenDiaRuta({ ...base, efectivoContado: 5 }).estadoDinero, 'sobra');
  const r = resumenDiaRuta({ ...base, efectivoContado: 4 });
  assert.equal(r.consumo, 1); assert.equal(r.merma, 1);
  assert.equal(r.items[0].diferenciaUnidades, 0);
});

test('venta fiada fuera del mayorista con referencia libre; dentro exige pasillo', () => {
  assert.equal(errorFiadoSinUbicacion(2, { fueraMayorista: true, referencia: 'Tienda de la esquina' }), null);
  assert.ok(errorFiadoSinUbicacion(2, { fueraMayorista: true, referencia: '' }));
  assert.ok(errorFiadoSinUbicacion(2, { asociacionId: 'a' }));
  const u = sanitizarUbicacion({ fueraMayorista: true, referencia: 'Barrio Las Rosas' }, []);
  assert.ok(!('error' in u) && u.ubicacion?.fueraMayorista);
  if (!('error' in u)) assert.match(textoUbicacion(u.ubicacion, []), /Fuera del mayorista/);
});
