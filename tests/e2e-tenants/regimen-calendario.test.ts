/** H-18: el régimen que se guarda en Configuración fiscal llega al calendario, al estudio y a la conciliación. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { obligaciones } from '@/lib/tax-calendar';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
const get = (ruta: string, query: Record<string, string> = {}) => call(ruta, 'GET', { user: A.owner, query: { companyId: A.companyId, ...query } });
const guardar = (payload: Record<string, unknown>) =>
  call('configuracion-fiscal/save', 'POST', { user: A.owner, body: { companyId: A.companyId, section: 'obligaciones', payload } });
const base = { agente_retencion: false, contribuyente_especial: false, contribuyente_rimpe: false, negocio_popular: false, obligado_contabilidad: true };

before(async () => { A = await seedTenant(PERFIL_A); });

test('al marcar RIMPE en Configuración fiscal, IVA y ATS pasan a semestrales', async () => {
  assert.equal((await guardar(base)).status, 200);
  assert.ok(obligaciones((await get('tributos-sri/calendario')).json.perfil).includes('iva_mensual'));

  const r = await guardar({ ...base, contribuyente_rimpe: true });
  assert.equal(r.status, 200, r.text);
  const { perfil } = (await get('tributos-sri/calendario')).json;
  assert.equal(perfil.contribuyente_rimpe, true);
  assert.equal(perfil.obligado_contabilidad, true);
  const tipos = obligaciones(perfil);
  assert.ok(tipos.includes('iva_semestral') && tipos.includes('ats_semestral'));
  assert.ok(!tipos.includes('iva_mensual') && !tipos.includes('ats_mensual'));

  const c = await get('conciliacion-tributaria', { year: '2026' });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.json.profile.rimpe, true);

  const e = await get('estudio');
  assert.equal(e.status, 200, e.text);
  assert.equal(e.json.empresas.find((x: any) => x.id === A.companyId).iva.label, 'Semestral');
});
