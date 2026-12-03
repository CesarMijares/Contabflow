import { seedTenant, PERFIL_A, PERFIL_B } from './seed';
import { call } from './harness';
(async () => {
  const A = await seedTenant(PERFIL_A);
  const B = await seedTenant(PERFIL_B);
  for (const t of [A, B]) {
    const r = await call('reports/financial-statements', 'GET', { user: t.owner, query: { companyId: t.companyId, reportDate: '2025-12-31' } });
    console.log(t.key, t.companyId, r.status, JSON.stringify(r.json).slice(0, 900));
  }
})().catch((e) => { console.error('FALLO', e.message); process.exit(1); });
