/** Vista para estudios contables (ítem 52): estados por empresa, agenda y período. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgenda, buildRow, previousPeriod, type CompanySignals } from '../src/lib/portfolio';

const HOY = '2026-12-11';
const sociedad = { ruc: '1790012345001', obligado_contabilidad: true };
const datos = {
  periodo: '2026-11',
  ivaGenerado: false,
  f103: null,
  empleados: 3,
  rolMes: null,
  facturasSinAutorizar: 0,
  retencionesRechazadas: 0,
  recibidosPorImportar: 0,
  firmaVence: '2027-08-14',
} as NonNullable<CompanySignals['datos']>;
const empresa = (over: Partial<CompanySignals> = {}, d: Partial<typeof datos> = {}): CompanySignals => ({
  id: 'a',
  nombre: 'Ferretería Andina',
  rol: 'accountant',
  perfil: sociedad,
  plan: 'pro',
  planDias: 120,
  datos: { ...datos, ...d },
  ...over,
});

test('período que se declara: el mes anterior, también en enero', () => {
  assert.equal(previousPeriod('2026-12-11'), '2026-11');
  assert.equal(previousPeriod('2027-01-05'), '2026-12');
});

test('sociedad con pendientes: 104 y 103 pendientes, rol sin aprobar y conteos en pendientes', () => {
  const r = buildRow(empresa({}, { facturasSinAutorizar: 2, recibidosPorImportar: 1 }), HOY);
  assert.equal(r.rol, 'Contador');
  assert.equal(r.proximo?.vence, '2026-12-16'); // noveno dígito 4
  assert.match(String(r.proximo?.titulo), /noviembre 2026/);
  assert.deepEqual([r.iva.label, r.retenciones.label, r.nomina.label], ['Pendiente', 'Pendiente', 'Rol nov sin aprobar']);
  assert.deepEqual(r.pendientes, ['2 facturas sin autorizar', '1 compra del SRI por importar', 'Rol de noviembre en borrador o sin crear']);
  assert.equal(r.firma.tone, 'ok');
});

test('al día: 104 generado, 103 pagado, rol aprobado; urgencia sube a rojo a 2 días', () => {
  const ok = buildRow(empresa({}, { ivaGenerado: true, f103: 'pagado', rolMes: 'aprobado' }), HOY);
  assert.deepEqual([ok.iva.tone, ok.retenciones.label, ok.nomina.tone, ok.pendientes.length], ['ok', 'Pagado', 'ok', 0]);
  const urgente = buildRow(empresa(), '2026-12-15');
  assert.equal(urgente.iva.tone, 'bad');
  assert.equal(urgente.retenciones.tone, 'bad');
});

test('RIMPE: IVA semestral y 103 no aplica; sin empleados', () => {
  const r = buildRow(empresa({ perfil: { ruc: '1712345678001', contribuyente_rimpe: true } }, { empleados: 0 }), HOY);
  assert.equal(r.iva.label, 'Semestral');
  assert.equal(r.retenciones.label, 'No aplica');
  assert.equal(r.nomina.label, 'Sin empleados');
});

test('plan vencido: no se leen datos y se avisa; firma por vencer o sin verificar', () => {
  const v = buildRow(empresa({ planDias: -3, datos: null }), HOY);
  assert.equal(v.plan.tone, 'bad');
  assert.match(v.pendientes[0], /Plan vencido/);
  assert.equal(buildRow(empresa({ planDias: 5 }), HOY).plan.tone, 'warn');
  assert.equal(buildRow(empresa({}, { firmaVence: '2027-01-03' }), HOY).firma.tone, 'warn');
  assert.equal(buildRow(empresa({}, { firmaVence: null }), HOY).firma.label, 'Sin firma verificada');
});

test('agenda: vencimientos de 30 días de todas las empresas, por fecha', () => {
  const a = buildAgenda(
    [
      { id: 'a', nombre: 'A', perfil: sociedad },
      { id: 'b', nombre: 'B', perfil: { ruc: '0190098765001', obligado_contabilidad: true } },
    ],
    HOY
  );
  assert.ok(a.length >= 4);
  assert.deepEqual(a.map((x) => x.fecha), [...a.map((x) => x.fecha)].sort());
  assert.ok(a.every((x) => x.diasRestantes >= 0 && x.diasRestantes <= 30));
});
