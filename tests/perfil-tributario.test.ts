/** Asistente tributario (p66): reglas de la hoja «SRI» en src/lib/perfil-tributario.ts. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoriaRuc, resolverPerfil, sugerirContabilidad, sugerirRegimen } from '../src/lib/perfil-tributario';
import { getRouteRule } from '../src/lib/access-control';

test('categoría por el tercer dígito del RUC', () => {
  assert.equal((categoriaRuc('1712345678001') as any).categoria, 'natural');
  assert.equal((categoriaRuc('1790012345001') as any).categoria, 'sociedad');
  assert.equal((categoriaRuc('1760001550001') as any).categoria, 'publica');
  assert.equal(categoriaRuc('1772345678001').ok, false, 'tercer dígito 7 no existe');
  assert.equal(categoriaRuc('1712345678').ok, false, 'cédula sola no es RUC');
  assert.equal(categoriaRuc('1712345678002').ok, false, 'debe terminar en 001');
});

test('régimen sugerido', () => {
  assert.equal(sugerirRegimen('natural', 'hasta20', 'comercio').id, 'np');
  assert.equal(sugerirRegimen('sociedad', 'hasta20', 'comercio').id, 'emp', 'una sociedad nunca es Negocio Popular');
  assert.equal(sugerirRegimen('natural', 'hasta300', 'servicios').id, 'emp');
  assert.equal(sugerirRegimen('natural', 'mas300', 'comercio').id, 'general');
  assert.equal(sugerirRegimen('natural', 'hasta20', 'profesional').id, 'general', 'actividad excluida del RIMPE');
  assert.equal(sugerirRegimen('sociedad', 'hasta300', 'agro').id, 'sectorial');
  assert.equal(sugerirRegimen('publica', 'hasta20', 'publico').id, 'general');
});

test('contabilidad sugerida', () => {
  assert.equal(sugerirContabilidad('sociedad', 'hasta20').obligado, true);
  assert.equal(sugerirContabilidad('publica', 'hasta20').obligado, true);
  assert.equal(sugerirContabilidad('natural', 'hasta300').obligado, false);
  const alta = sugerirContabilidad('natural', 'mas300');
  assert.equal(alta.obligado, true);
  assert.equal(alta.verificar, true, 'se marca para verificar: los umbrales también miran capital y gastos');
});

test('resolverPerfil arma las obligaciones que usan la emisión y el calendario', () => {
  const p = resolverPerfil({
    ruc: '1712345678001', razonSocial: '  Ana   Torres ', forma: 'pn-actividad', rangoIngresos: 'hasta20', actividad: 'comercio',
    calificaciones: { agente: true, gran: true, artesano: false }, resoluciones: { agente: 'NAC-123', gran: 'NAC-9', exportador: 'x' },
  });
  assert.equal(p.razonSocial, 'Ana Torres');
  assert.deepEqual(p.obligaciones, {
    contribuyente_rimpe: true, negocio_popular: true, obligado_contabilidad: false,
    contribuyente_especial: false, contribuyente_especial_resolucion: '', agente_retencion: true, agente_retencion_resolucion: 'NAC-123',
  });
  assert.deepEqual(p.calificaciones, { agente: true, gran: true });
  assert.deepEqual(p.resoluciones, { agente: 'NAC-123', gran: 'NAC-9' }, 'solo resoluciones de calificaciones marcadas que la piden');
  assert.ok(p.leyendas.includes('CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE'));
  assert.ok(!p.leyendas.some((l) => /gran/i.test(l)), 'la leyenda de Gran contribuyente no se aplica hasta verificarla');
});

test('resolverPerfil rechaza combinaciones imposibles', () => {
  const base = { ruc: '1790012345001', razonSocial: 'ACME S.A.', forma: 'sa', rangoIngresos: 'hasta300' as const, actividad: 'comercio', calificaciones: {} };
  assert.throws(() => resolverPerfil({ ...base, forma: 'pn-actividad' }), /forma jurídica/);
  assert.throws(() => resolverPerfil({ ...base, ruc: '123' }), /RUC no válido/);
  assert.throws(() => resolverPerfil({ ...base, actividad: 'inventada' }), /actividad/);
  assert.throws(() => resolverPerfil({ ...base, rangoIngresos: 'x' as any }), /rango/);
  assert.throws(() => resolverPerfil({ ...base, razonSocial: ' ' }), /razón social/);
});

test('el asistente se abre desde el plan de prueba; el resto de Configuración fiscal sigue en Básico', () => {
  assert.equal(getRouteRule('/configuracion-fiscal/asistente').minPlan, 'trial');
  assert.equal(getRouteRule('/configuracion-fiscal').minPlan, 'basic');
});
