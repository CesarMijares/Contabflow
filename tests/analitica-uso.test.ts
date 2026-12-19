/** Analítica de uso (ítem 58): salud, embudo, cohortes, primer valor, retención y CSV. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  buildCohorts,
  buildFunnel,
  buildUsageReport,
  healthOf,
  median,
  mondayOf,
  nextStep,
  retentionCutoff,
  timeToValue,
  usageCsv,
  type CompanyUsage,
} from '../src/lib/usage';
import { isPublicAnalyticsPath } from '../src/lib/analytics-paths';

const HOY = '2026-12-11'; // viernes
const empresa = (over: Partial<CompanyUsage> = {}): CompanyUsage => ({
  companyId: 'a',
  nombre: 'Comercial A',
  plan: 'trial',
  pagando: false,
  createdDay: '2026-11-20',
  milestones: { empresa: '2026-11-20', datos: '2026-11-20', firma: '2026-11-21' },
  lastActiveDay: HOY,
  origin: null,
  activeDays: [HOY],
  actionsByDay: {},
  ...over,
});

test('salud: dormida a los 14 días, en riesgo de 7 a 13, sin firma al día 5, nueva antes de 7', () => {
  assert.equal(healthOf(empresa({ lastActiveDay: addDays(HOY, -14) }), HOY).estado, 'dormida');
  assert.equal(healthOf(empresa({ lastActiveDay: addDays(HOY, -7) }), HOY).estado, 'en_riesgo');
  assert.equal(healthOf(empresa({ lastActiveDay: addDays(HOY, -6) }), HOY).estado, 'activa');
  const sinFirma = empresa({ createdDay: addDays(HOY, -5), milestones: { empresa: addDays(HOY, -5) } });
  assert.deepEqual(healthOf(sinFirma, HOY), { estado: 'en_riesgo', motivo: 'Sin firma electrónica al día 5' });
  const recien = empresa({ createdDay: addDays(HOY, -4), milestones: { empresa: addDays(HOY, -4) } });
  assert.equal(healthOf(recien, HOY).estado, 'nueva');
  // Nunca entró: cuenta desde que se creó.
  assert.equal(healthOf(empresa({ lastActiveDay: null, createdDay: addDays(HOY, -20) }), HOY).estado, 'dormida');
});

test('siguiente paso: el primer hito pendiente con su sugerencia', () => {
  assert.equal(nextStep(empresa())?.hito, 'factura');
  assert.equal(nextStep(empresa({ milestones: { empresa: HOY } }))?.hito, 'datos');
  const todo = { empresa: HOY, datos: HOY, firma: HOY, factura: HOY, compras: HOY, declaracion: HOY, pago: HOY };
  assert.equal(nextStep(empresa({ milestones: todo })), null);
});

test('embudo: cuenta cada hito y marca la mayor caída', () => {
  const lista = [
    empresa({ companyId: '1' }),
    empresa({ companyId: '2', milestones: { empresa: HOY, datos: HOY } }),
    empresa({ companyId: '3', milestones: { empresa: HOY, datos: HOY } }),
    empresa({ companyId: '4', milestones: { empresa: HOY } }),
  ];
  const { steps, mayorCaida } = buildFunnel(lista);
  assert.deepEqual(steps.map((s) => s.count), [4, 3, 1, 0, 0, 0, 0]);
  assert.equal(steps[1].pct, 75);
  assert.equal(mayorCaida, 'firma');
  assert.deepEqual(buildFunnel([]).steps.map((s) => s.pct), [0, 0, 0, 0, 0, 0, 0]);
});

test('cohortes: semanas relativas al alta; null si la semana aún no empieza', () => {
  assert.equal(mondayOf(HOY), '2026-12-07');
  const lunes = '2026-11-23';
  const a = empresa({ companyId: 'a', createdDay: lunes, activeDays: [lunes, '2026-12-01', '2026-12-09'] }); // S1, S2, S3
  const b = empresa({ companyId: 'b', createdDay: '2026-11-25', activeDays: ['2026-11-25'] }); // solo S1
  const cohortes = buildCohorts([a, b], HOY);
  assert.deepEqual(cohortes.map((c) => c.semana), ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']);
  const c = cohortes[1];
  assert.equal(c.empresas, 2);
  // S1 100 %, S2 50 %, S3 50 % (b: 9 dic está en su S3 = 9 a 15 dic, no entró), S4 aún no empieza para nadie.
  assert.deepEqual(c.semanas, [100, 50, 50, null]);
  assert.deepEqual(cohortes[0].semanas, [null, null, null, null]);
});

test('primer valor: días hasta compras importadas o la primera declaración', () => {
  assert.equal(timeToValue(empresa()), null);
  assert.equal(timeToValue(empresa({ milestones: { empresa: '2026-11-20', compras: '2026-11-26', declaracion: '2026-11-24' } })), 4);
  assert.equal(median([4, 1, 10]), 4);
  assert.equal(median([1, 2]), 1.5);
  assert.equal(median([]), null);
});

test('panel: indicadores, segmentos y pruebas que terminaron en el periodo', () => {
  const lista = [
    // Prueba de 30 días terminada el 5 dic y pagó.
    empresa({ companyId: 'pago', createdDay: '2026-11-05', plan: 'pro', pagando: true, milestones: { empresa: '2026-11-05', pago: '2026-12-04', compras: '2026-11-08' }, activeDays: ['2026-12-01', HOY], actionsByDay: { [HOY]: 5, '2026-11-01': 9 } }),
    // Prueba terminada el 30 nov, no pagó, dormida.
    empresa({ companyId: 'dormida', createdDay: '2026-10-31', milestones: { empresa: '2026-10-31' }, lastActiveDay: '2026-11-10', activeDays: [] }),
    // Piloto, nueva.
    empresa({ companyId: 'piloto', createdDay: '2026-12-09', milestones: { empresa: '2026-12-09' }, origin: 'CPA-AND', activeDays: ['2026-12-09', HOY] }),
  ];
  const r = buildUsageReport({ companies: lista, today: HOY, periodDays: 30, segment: 'todas', trialDays: 30 });
  assert.equal(r.kpis.total, 3);
  assert.equal(r.kpis.activas7, 2);
  assert.equal(r.kpis.dormidas, 1);
  assert.equal(r.kpis.pruebasTerminadas, 2);
  assert.equal(r.kpis.pruebasPagadas, 1);
  assert.equal(r.kpis.medianaPrimerValor, 3);
  assert.equal(r.embudo.creadas, 1, 'solo la piloto se creó en los últimos 30 días');
  assert.equal(r.hayPiloto, true);
  assert.equal(r.filas.find((f) => f.companyId === 'pago')!.acciones, 5, 'solo las acciones del periodo');
  assert.equal(r.filas[0].salud, 'dormida', 'primero lo que necesita atención');
  assert.ok(r.filas.find((f) => f.companyId === 'dormida')!.sugerencia);

  assert.deepEqual(buildUsageReport({ companies: lista, today: HOY, periodDays: 30, segment: 'piloto', trialDays: 30 }).filas.map((f) => f.companyId), ['piloto']);
  assert.deepEqual(buildUsageReport({ companies: lista, today: HOY, periodDays: 30, segment: 'pagando', trialDays: 30 }).filas.map((f) => f.companyId), ['pago']);
});

test('retención: se conservan 13 meses, incluso a fin de mes', () => {
  assert.equal(retentionCutoff('2026-12-11'), '2025-11-11');
  assert.equal(retentionCutoff('2027-03-31'), '2026-02-28');
});

test('CSV: separado por punto y coma, comillas y sin fórmulas de Excel', () => {
  const r = buildUsageReport({ companies: [empresa({ nombre: '=HYPERLINK("x");"Mala"' })], today: HOY, periodDays: 30, segment: 'todas', trialDays: 30 });
  const csv = usageCsv(r.filas);
  const [cab, fila] = csv.split('\n');
  assert.ok(cab.startsWith('Empresa;Plan;Origen'));
  assert.ok(fila.startsWith(`"'=HYPERLINK(""x"");""Mala"""`), fila);
});

test('Google Analytics: solo páginas públicas', () => {
  assert.equal(isPublicAnalyticsPath('/'), true);
  assert.equal(isPublicAnalyticsPath('/login?next=/dashboard'), true);
  assert.equal(isPublicAnalyticsPath('/signup/'), true);
  assert.equal(isPublicAnalyticsPath('https://app.test/terminos#x'), true);
  assert.equal(isPublicAnalyticsPath('/dashboard'), false);
  assert.equal(isPublicAnalyticsPath('/facturacion/abc'), false);
  assert.equal(isPublicAnalyticsPath('/admin/uso'), false);
  assert.equal(isPublicAnalyticsPath(''), false);
});
