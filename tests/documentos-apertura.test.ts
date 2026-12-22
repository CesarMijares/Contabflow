/** Documentos pendientes de apertura (H-08): lectura de montos, fechas, terceros y repetidos. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFecha, parsePastedDocs, parseSaldoCents, reviewOpeningDocs } from '../src/lib/opening-documents';
import { invoiceHasReceivable, invoiceHasTaxEffect } from '../src/lib/invoice-status';

test('montos con formato de Ecuador, de EE. UU. y sin separador', () => {
  for (const [texto, cents] of [['3450', 345000], ['3450.00', 345000], ['3450,5', 345050], ['3.450,00', 345000], ['3,450.00', 345000], ['$ 1.234.567,89', 123456789], ['3.450', 345000]] as const) {
    assert.equal(parseSaldoCents(texto), cents, texto);
  }
  for (const malo of ['', 'abc', '-5', '1.2.3', '3,450,00', '10.005,123']) assert.ok(Number.isNaN(parseSaldoCents(malo)), malo);
});

test('fechas en los dos formatos; una que no existe se rechaza', () => {
  assert.equal(parseFecha('20/11/2026'), '2026-11-20');
  assert.equal(parseFecha('2026-11-20'), '2026-11-20');
  assert.equal(parseFecha('31/02/2026'), '');
});

const clientes = [
  { id: 'c1', nombre: 'Supermercado La Floresta S.A.', ruc: '1890000000001' },
  { id: 'c2', nombre: 'Comercial Ruiz', ruc: '' },
];
const doc = (o = {}) => ({ tercero: 'supermercado la floresta s.a.', numero: '001-001-000000118', fecha: '2026-11-20', vence: '2026-12-20', saldo: '3450.00', ...o });

test('reconoce al cliente por nombre o RUC y marca cada problema', () => {
  const r = (o = {}, usados: string[] = []) => reviewOpeningDocs('cxc', [doc(o)], clientes, '2026-11-30', usados)[0];
  assert.equal(r().error, null);
  assert.equal(r({ tercero: '1890000000001' }).party?.id, 'c1');
  assert.match(r({ tercero: 'Nadie' }).error!, /créalo primero/);
  assert.match(r({ numero: '118' }).error!, /formato/);
  assert.match(r({ fecha: '2026-12-01' }).error!, /hasta la apertura \(30\/11\/2026\)/);
  assert.match(r({ vence: '2026-11-01' }).error!, /vencimiento/);
  assert.match(r({ saldo: '0' }).error!, /mayor que cero/);
  assert.match(r({}, ['001-001-000000118']).error!, /ya está registrado/);
});

test('por pagar, dos proveedores pueden tener el mismo número; el mismo proveedor no', () => {
  const filas = [doc(), doc({ tercero: 'Comercial Ruiz' }), doc()];
  assert.deepEqual(reviewOpeningDocs('cxp', filas, clientes, '2026-11-30').map((x) => Boolean(x.error)), [false, false, true]);
});

test('pega filas de Excel y cuenta las incompletas', () => {
  const { docs, skipped } = parsePastedDocs('Comercial Ruiz\t001-001-000000120\t22/11/2026\t22/12/2026\t150,00\nincompleta\t1\n');
  assert.equal(skipped, 1);
  assert.deepEqual(docs[0], { tercero: 'Comercial Ruiz', numero: '001-001-000000120', fecha: '2026-11-22', vence: '2026-12-22', saldo: '150,00' });
});

test('se puede cobrar pero no se declara', () => {
  const f = { esApertura: true, estadoSRI: 'Apertura', journalEntryId: 'apertura-2026' };
  assert.equal(invoiceHasReceivable(f), true);
  assert.equal(invoiceHasTaxEffect(f), false);
});
