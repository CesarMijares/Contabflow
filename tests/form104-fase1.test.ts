/**
 * Formulario 104 fase 1 tributaria: casilleros corregidos contra el
 * formulario SRI 03-feb-2025 y la guía 15-jun-2026 (contraste-104.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularCompras104,
  calcularFormulario104,
  calcularResumenImpositivo104,
  calcularVentas104,
} from '../src/lib/form104';

test('421/422/445/429 son impuesto generado, no base; 409/419 totales bruto/neto', () => {
  const v = calcularVentas104([
    { base: 1000, tarifa: '15' },
    { base: 200, tarifa: '15', tipo: 'activoFijo' },
    { base: 400, tarifa: '5' },
    { base: 300, tarifa: '0' },
    { base: 100, tarifa: '0', daCredito: true },
    { base: 0, tarifa: '15', notaCredito: 100 },
  ]);
  assert.equal(v.cas401, 1000);
  assert.equal(v.cas411, 900);
  assert.equal(v.cas412, 200);
  assert.equal(v.cas435, 400);
  assert.equal(v.cas413, 300);
  assert.equal(v.cas415, 100);
  assert.equal(v.cas421, 135); // 900 x 15%
  assert.equal(v.cas422, 30); // 200 x 15%
  assert.equal(v.cas445, 20); // 400 x 5%
  assert.equal(v.cas429, 185); // 421+422+445, incluye el 5%
  assert.equal(v.cas409, 2000); // bruto total
  assert.equal(v.cas419, 1900); // neto total 411+412+435+413+415
  assert.equal(v.cas482, 185);
});

test('liquidación 480-499: 484 mínimo IVA de contado, 485 difiere, 499 = 483+484, 486 es mes', () => {
  const v = calcularVentas104(
    [
      { base: 1000, tarifa: '15' }, // contado
      { base: 1000, tarifa: '15', esCredito: true }, // crédito
      { base: 400, tarifa: '5', esCredito: true },
    ],
    { cas483: 50, periodo: '2026-03' }
  );
  assert.equal(v.cas480, 1000);
  assert.equal(v.cas481, 1400);
  assert.equal(v.cas482, 320); // 2000x15% + 400x5%
  assert.equal(v.cas484, 150); // solo IVA de contado
  assert.equal(v.cas485, 170); // 482-484, va al 483 siguiente
  assert.equal(v.cas486, 4); // mes a pagar: abril
  assert.equal(v.cas499, 200); // 483+484
});

test('liquidación: todo contado liquida todo; liquidarCredito liquida el crédito también', () => {
  const contado = calcularVentas104([{ base: 1000, tarifa: '15' }], { periodo: '2026-12' });
  assert.equal(contado.cas484, 150);
  assert.equal(contado.cas485, 0);
  assert.equal(contado.cas486, 0);
  assert.equal(contado.cas499, 150);

  const credito = calcularVentas104(
    [
      { base: 1000, tarifa: '15' },
      { base: 1000, tarifa: '15', esCredito: true },
    ],
    { liquidarCredito: true, periodo: '2026-12' }
  );
  assert.equal(credito.cas484, 300);
  assert.equal(credito.cas485, 0);

  // Override parcial acotado entre el mínimo de contado y 482.
  const parcial = calcularVentas104(
    [
      { base: 1000, tarifa: '15' },
      { base: 1000, tarifa: '15', esCredito: true },
    ],
    { cas484Override: 9999 }
  );
  assert.equal(parcial.cas484, 300);
  const bajoMinimo = calcularVentas104(
    [
      { base: 1000, tarifa: '15' },
      { base: 1000, tarifa: '15', esCredito: true },
    ],
    { cas484Override: 10 }
  );
  assert.equal(bajoMinimo.cas484, 150);
});

test('480/481 netos de N/C: asignada por esCredito y sin asignar proporcional', () => {
  const asignada = calcularVentas104([
    { base: 1000, tarifa: '15' },
    { base: 1000, tarifa: '15', esCredito: true },
    { base: 0, tarifa: '15', notaCredito: 200, esCredito: true },
  ]);
  assert.equal(asignada.cas480, 1000);
  assert.equal(asignada.cas481, 800);
  assert.equal(asignada.cas484, 150);

  const proporcional = calcularVentas104([
    { base: 1000, tarifa: '15' },
    { base: 1000, tarifa: '15', esCredito: true },
    { base: 0, tarifa: '15', notaCredito: 200 },
  ]);
  assert.equal(proporcional.cas480, 900);
  assert.equal(proporcional.cas481, 900);
  assert.equal(proporcional.cas480 + proporcional.cas481, proporcional.cas411);
});

test('111/113 cuentan comprobantes (documentos), no líneas; anuladas aparte', () => {
  const v = calcularVentas104([
    { base: 100, tarifa: '15', documentoId: 'f1' },
    { base: 50, tarifa: '0', documentoId: 'f1' },
    { base: 200, tarifa: '15', documentoId: 'f2' },
    { base: 0, tarifa: '15', notaCredito: 20 },
    { base: 0, tarifa: '15', anulada: true, documentoId: 'f3' },
    { base: 0, tarifa: '15', anulada: true, documentoId: 'f4' },
  ]);
  assert.equal(v.cas111, 2);
  assert.equal(v.cas113, 2);
  assert.equal(v.totalComprobantesEmitidos, 2);
  assert.equal(v.totalComprobantesAnulados, 2);
});

test('N/C que exceden el mes van a 442/443/453', () => {
  const v = calcularVentas104([
    { base: 100, tarifa: '15' },
    { base: 0, tarifa: '15', notaCredito: 250 },
    { base: 50, tarifa: '0' },
    { base: 0, tarifa: '0', notaCredito: 80 },
  ]);
  assert.equal(v.cas411, 0);
  assert.equal(v.cas443, 150);
  assert.equal(v.cas453, 22.5);
  assert.equal(v.cas442, 30);
});

test('factor 563: numerador con 415/416/417/418 y denominador 419 neto', () => {
  const r = calcularFormulario104({
    facturasVentas: [
      { base: 1000, tarifa: '15' },
      { base: 500, tarifa: '0' }, // 403/413 sin derecho: fuera del numerador
      { base: 500, tarifa: '0', daCredito: true }, // 405/415: dentro
      { base: 500, tarifa: '0', tipo: 'exportacionBienes' }, // 407/417: dentro
    ],
    facturasCompras: [{ base: 1000, tarifa: '15' }],
  });
  assert.equal(r.ventas.cas419, 2500);
  // (411 1000 + 415 500 + 417 500) / 419 2500 = 0.8
  assert.equal(r.compras.cas563, 0.8);
  assert.equal(r.compras.cas564, 120); // 150 x 0.8
  assert.equal(r.compras.cas565, 30);
});

test('compras: netos 511/512/514/516/517/518, RISE 508, 509/519/529 completos, 564 sin 522', () => {
  const ventas = calcularVentas104([{ base: 10000, tarifa: '15' }]);
  const c = calcularCompras104(
    [
      { base: 1000, tarifa: '15' }, // 500
      { base: 0, tarifa: '15', notaCredito: 100 }, // N/C local
      { base: 2000, tarifa: '15', tipo: 'activoFijo' }, // 501
      { base: 0, tarifa: '15', tipo: 'activoFijo', notaCredito: 500 },
      { base: 400, tarifa: '15', sinDerecho: true }, // 502
      { base: 600, tarifa: '15', tipo: 'importacion' }, // 504
      { base: 0, tarifa: '15', tipo: 'importacion', notaCredito: 100 },
      { base: 300, tarifa: '0', tipo: 'importacion' }, // 506
      { base: 700, tarifa: '0' }, // 507
      { base: 0, tarifa: '0', notaCredito: 200 },
      { base: 250, tarifa: '15', tipo: 'rise' }, // 508, sin crédito, fuera de 500
      { base: 800, tarifa: '5' }, // 540
    ],
    ventas
  );
  assert.equal(c.cas500, 1000);
  assert.equal(c.cas510, 900);
  assert.equal(c.cas511, 1500); // 501 - N/C activo fijo
  assert.equal(c.cas512, 400);
  assert.equal(c.cas514, 500); // 504 - N/C importación
  assert.equal(c.cas516, 300);
  assert.equal(c.cas517, 500); // 507 - N/C 0%
  assert.equal(c.cas508, 250);
  assert.equal(c.cas518, 250);
  assert.equal(c.cas509, 1000 + 2000 + 400 + 600 + 300 + 700 + 250 + 800);
  assert.equal(c.cas519, 900 + 1500 + 400 + 500 + 300 + 500 + 250 + 800);
  assert.equal(c.cas520, 135);
  assert.equal(c.cas521, 225);
  assert.equal(c.cas522, 60); // impuesto sin derecho
  assert.equal(c.cas524, 75); // sobre neto 514, no bruto 504
  assert.equal(c.cas560, 40);
  assert.equal(c.cas529, 135 + 225 + 60 + 75 + 40); // incluye 522
  assert.equal(c.baseCredito564, 135 + 225 + 75 + 40); // excluye 522
  assert.equal(c.cas563, 1);
  assert.equal(c.cas564_sugerido, 475);
  assert.equal(c.cas565, 0);
});

test('retenciones IVA efectuadas 721-731, 799, 801 = 799-800-802, 859 y 902', () => {
  const r = calcularResumenImpositivo104({
    cas499: 1000,
    cas564: 400,
    retencionesEfectuadas: { cas721: 10, cas723: 20, cas725: 30, cas727: 50, cas729: 70, cas731: 100 },
    cas800: 5,
    cas802: 15,
  });
  assert.equal(r.cas601, 600);
  assert.equal(r.cas699, 600);
  assert.equal(r.cas799, 280);
  assert.equal(r.cas801, 260);
  assert.equal(r.cas859, 860);
  assert.equal(r.cas902, 860);
});

test('620 con -604 y +611; 699 = 620+621; 902 = 859-898', () => {
  const r = calcularResumenImpositivo104({
    cas499: 1000,
    cas564: 0,
    cas604: 100,
    cas611: 40,
    cas621: 25,
    cas898: 65,
  });
  assert.equal(r.cas620, 940); // 1000-604(100)+611(40)
  assert.equal(r.cas699, 965); // 620+621
  assert.equal(r.cas859, 965);
  assert.equal(r.cas902, 900); // 859-898
});

test('desglose 615/617/618/619: adquisiciones y retenciones no se mezclan', () => {
  // Crédito por adquisiciones 602 y retenciones recibidas 609 sin impuesto causado.
  const r = calcularResumenImpositivo104({
    cas499: 100,
    cas564: 300, // 602 = 200
    cas609: 80,
    cas605: 50,
    cas606: 30,
  });
  assert.equal(r.cas602, 200);
  assert.equal(r.cas620, -360);
  assert.equal(r.cas615, 250); // 605 + 602
  assert.equal(r.cas617, 110); // 606 + 609
  assert.equal(r.cas618, 0);
  assert.equal(r.cas619, 0);
  assert.equal(r.creditoProximoMes, 360);
  assert.equal(r.resultado.montoCredito, 360);
  assert.equal(r.cas699, 0);
  assert.equal(r.cas902, 0);
});

test('desglose: el impuesto consume primero adquisiciones y deja saldo de retenciones', () => {
  const r = calcularResumenImpositivo104({
    cas499: 500,
    cas564: 0, // 601 = 500
    cas605: 200,
    cas609: 400,
  });
  assert.equal(r.cas620, -100);
  assert.equal(r.cas615, 0);
  assert.equal(r.cas617, 100);
  assert.equal(r.creditoProximoMes, 100);
});

test('arrastre completo: 485 -> 483 y 615/617 -> 605/606 del mes siguiente', () => {
  const mes1 = calcularFormulario104({
    periodo: '2026-03',
    facturasVentas: [
      { base: 1000, tarifa: '15' },
      { base: 1000, tarifa: '15', esCredito: true },
    ],
    facturasCompras: [{ base: 2000, tarifa: '15' }],
    retencionesRecibidas: 40,
  });
  // 482=300, 484=150, 485=150 diferido; 499=150, 564=300, 602=150.
  assert.equal(mes1.ventas.cas485, 150);
  assert.equal(mes1.resumen.cas615, 150);
  assert.equal(mes1.resumen.cas617, 40);

  const mes2 = calcularFormulario104({
    periodo: '2026-04',
    facturasVentas: [{ base: 1000, tarifa: '15' }],
    facturasCompras: [],
    impuestoLiquidarMesAnterior: mes1.ventas.cas485,
    saldoMesAnterior: mes1.resumen.cas615,
    saldoRetencionesAnterior: mes1.resumen.cas617,
    saldosAnterioresEsperados: {
      cas483: mes1.ventas.cas485,
      cas605: mes1.resumen.cas615,
      cas606: mes1.resumen.cas617,
    },
  });
  assert.equal(mes2.ventas.cas483, 150);
  assert.equal(mes2.ventas.cas499, 300); // 483+484
  assert.equal(mes2.resumen.cas601, 300);
  assert.equal(mes2.resumen.cas620, 110); // 300-150-40
  assert.equal(mes2.resumen.cas902, 110);
  assert.equal(
    mes2.validaciones.advertencias.filter((a) => [483, 605, 606].includes(Number(a.casillero))).length,
    0
  );

  const descuadrado = calcularFormulario104({
    facturasVentas: [{ base: 1000, tarifa: '15' }],
    saldoMesAnterior: 999,
    saldosAnterioresEsperados: { cas605: 150 },
  });
  assert.ok(descuadrado.validaciones.advertencias.some((a) => a.casillero === 605));
});

test('sin ventas el factor es 1 y el crédito de compras arrastra en 615', () => {
  const r = calcularFormulario104({ facturasCompras: [{ base: 1000, tarifa: '15' }] });
  assert.equal(r.compras.cas563, 1);
  assert.equal(r.resumen.cas615, 150);
  assert.equal(r.resumen.cas902, 0);
});
