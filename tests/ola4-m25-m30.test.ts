import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sanitizeEmployee } from '../src/lib/payroll';
import { buildRolPagoEmail } from '../src/lib/rol-pago-email';
const leer = (r: string) => readFileSync(new URL(r, import.meta.url), 'utf8');
const base = { nombre: 'Pérez Juan', cedula: '1710034065', fechaIngreso: '2026-01-01', sueldo: 500 };

test('M-25: correo del empleado se valida y el rol se arma con neto', () => {
  const ok = sanitizeEmployee({ ...base, correo: ' Juan@Correo.com ' });
  assert.ok(!('error' in ok) && ok.employee.correo === 'juan@correo.com');
  assert.ok('error' in sanitizeEmployee({ ...base, correo: 'no-es-correo' }));
  const m = buildRolPagoEmail('Empresa X', '2026-12', { nombre: 'Juan', sueldoMes: 500, aportePersonal: 47.25, neto: 452.75 });
  assert.match(m.subject, /rol de pago de 2026-12/);
  assert.match(m.text, /NETO A RECIBIR: 452,75/);
  assert.match(leer('../src/app/api/nomina/enviar-roles/route.ts'), /envioRoles/);
});

test('M-30: encuesta y reapertura explícita del ticket', () => {
  const api = leer('../src/app/api/support/tickets/route.ts');
  assert.match(api, /action === 'reopen'/);
  assert.match(api, /action === 'rate'/);
  assert.match(api, /satisfaccion/);
  assert.match(leer('../src/app/(authed)/soporte/page.tsx'), /El problema volvió: reabrir/);
});
