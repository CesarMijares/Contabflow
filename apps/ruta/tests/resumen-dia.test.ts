import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lineasResumen, pdfResumen, type ResumenDia } from '../src/lib/resumen-dia';

const resumen: ResumenDia = {
  fecha: '2026-12-27',
  items: [{ productoId: 'a', nombre: 'Aguas', inicial: 126, cargado: 126, vendido: 123, consumo: 0, merma: 0, finalEsperado: 3, finalContado: 3, diferenciaUnidades: 0 }],
  inventarioInicial: 126, inventarioFinalEsperado: 3, inventarioFinalContado: 3,
  unidadesVendidas: 123, consumo: 0, merma: 0, ventasTotal: 123, consumidorFinal: 70,
  fiadoNuevo: 53, cobradoVentas: 70, cobrosFiado: 8.75, gastos: 33.15, porCobrar: 44.25,
  efectivoEsperado: 45.6, efectivoContado: 36.85, diferenciaDinero: -8.75, estadoDinero: 'falta',
  deudores: [{ clienteNombre: 'Las mochilas', saldo: 44.25, ubicacionTexto: '9 de Octubre · Pasaje 2' }],
};

test('resumen PDF trae secciones y diferencia falta', async () => {
  const lineas = lineasResumen(resumen).join('\n');
  for (const s of ['INVENTARIO INICIAL Y FINAL', 'Venta consumidor final', 'Fiado nuevo', 'LISTADO DE QUIEN DEBE', 'Falta $8,75', 'Las mochilas']) {
    assert.ok(lineas.includes(s), s);
  }
  const pdf = Buffer.from(await pdfResumen(resumen).arrayBuffer()).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.includes('Resumen de venta del día'));
  assert.ok(pdf.includes('%%EOF'));
});

test('Hoy muestra pasos 1-8 y stock cargado por producto', () => {
  const page = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
  for (const s of ['Paso 1 · Cargar inventario', 'Paso 2 · Aperturar', 'Paso 3 · Vender o fiar',
    'Paso 4 · Registrar gastos', 'Paso 5 · Cobrar el fiado', 'Paso 6 · Consumo',
    'Paso 7 · Cerrar día', 'Paso 8 · Resumen de venta en PDF',
    'inventario ContabFlow', 'en ruta', 'Fuera del mayorista', 'Descargar / compartir PDF']) {
    assert.ok(page.includes(s), s);
  }
});

test('PDF visual: encabezado, desarrollo y conclusion con veredicto', async () => {
  const { veredictoResumen } = await import('../src/lib/resumen-dia');
  const lineas = lineasResumen(resumen).join('\n');
  for (const s of ['ENCABEZADO', 'DESARROLLO', 'CONCLUSIÓN', 'Falta $8,75', 'Próximo paso']) assert.ok(lineas.includes(s), s);
  const pdf = Buffer.from(await pdfResumen(resumen).arrayBuffer()).toString('latin1');
  for (const s of ['Ruta Mayorista · IATALENTHUB', 'Resumen de venta del día', 'Desarrollo · Inventario por producto',
    'Desarrollo · Ventas y dinero', 'Listado de quién debe', 'Conclusión', 'Falta $8,75',
    'Generado por ContabFlow', 'Helvetica-Bold', ' re ']) assert.ok(pdf.includes(s), s);
  assert.equal(veredictoResumen({ ...resumen, diferenciaDinero: 0 }).titulo, 'Saldo cero');
  assert.equal(veredictoResumen({ ...resumen, diferenciaDinero: 5 }).titulo, 'Sobra $5,00');
  assert.equal(veredictoResumen(resumen).tono, 'rojo');
});
