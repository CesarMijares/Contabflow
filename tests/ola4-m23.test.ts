import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const leer = (r: string) => readFileSync(new URL(r, import.meta.url), 'utf8');

test('M-23: stock negativo configurable, bloqueado por defecto en todas las vías', () => {
  assert.match(leer('../src/lib/kardex-admin.ts'), /permitirStockNegativo: data\?\.permitirStockNegativo === true/);
  for (const f of ['../src/lib/invoice-authorized.ts', '../src/lib/ruta-admin.ts', '../src/app/api/facturacion/create/route.ts', '../src/app/api/facturacion-fisica/create/route.ts']) {
    assert.match(leer(f), /!.*permitirStockNegativo/, f);
  }
  assert.match(leer('../src/app/api/inventario/kardex/route.ts'), /accion === 'stock-negativo'/);
  assert.match(leer('../src/app/(authed)/inventario/kardex/page.tsx'), /Permitir vender sin stock/);
});
