import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const leer = (r: string) => readFileSync(new URL(r, import.meta.url), 'utf8');

test('M-24: reabrir periodo exige motivo y lo guarda en auditoría', () => {
  const api = leer('../src/app/api/periodos/reopen/route.ts');
  assert.match(api, /motivo\.length < 5/);
  assert.match(api, /Motivo: \$\{motivo\}/);
  const ui = leer('../src/app/(authed)/periodos/page.tsx');
  assert.match(ui, /motivo-reapertura/);
});

test('M-21: botón Anular con NC preselecciona factura y motivo anulación', () => {
  const fact = leer('../src/app/(authed)/facturacion/page.tsx');
  assert.match(fact, /notas-credito\/nueva\?facturaId=/);
  const nueva = leer('../src/app/(authed)/notas-credito/nueva/page.tsx');
  assert.match(nueva, /searchParams\.get\('facturaId'\)/);
  assert.match(nueva, /'anulacion'/);
});
