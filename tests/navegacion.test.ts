import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { NAV_GROUPS, findActive, matchScore } from '../src/lib/navigation';

const items = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, grupo: g.label })));

test('están todas las opciones del menú anterior, una sola vez y con su página', () => {
  const antes = 'dashboard notificaciones ayuda soporte estudio plan-de-cuentas saldos-iniciales libro-diario libro-mayor asientos balance-comprobacion estados-financieros centros-costo notas-credito notas-debito retenciones guias-remision liquidaciones-compra activos-fijos periodos clientes cuentas-por-cobrar proveedores compras comprobantes-recibidos cuentas-por-pagar inventario produccion facturacion facturacion-fisica tesoreria nomina conciliacion reports empresas usuarios-roles configuracion-fiscal scanner-diagnostico tributos-sri conciliacion-tributaria seguridad terminos auditoria settings pricing mi-suscripcion'.split(' ');
  const rutas = items.map((i) => i.href);
  assert.deepEqual(antes.filter((r) => !rutas.includes(`/${r}`)), []);
  assert.equal(new Set(rutas).size, rutas.length);
  for (const r of rutas) assert.ok(existsSync(`src/app/(authed)${r}/page.tsx`) || existsSync(`src/app${r}/page.tsx`), r);
});

test('marca la pantalla correcta aunque las rutas se parezcan', () => {
  assert.deepEqual(findActive('/facturacion-fisica'), { group: 'ventas', href: '/facturacion-fisica' });
  assert.deepEqual(findActive('/conciliacion-tributaria'), { group: 'impuestos', href: '/conciliacion-tributaria' });
  assert.equal(findActive('/inventario/kardex')?.href, '/inventario/kardex');
  assert.equal(findActive('/notas-credito/nueva')?.href, '/notas-credito');
  assert.equal(findActive('/otra'), null);
});

test('el buscador encuentra sin tildes, por número de formulario y por el nombre anterior', () => {
  const buscar = (q: string) => items.map((i) => ({ href: i.href, n: matchScore(i.label, `${i.grupo} ${i.busca ?? ''}`, q) })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.href);
  assert.equal(buscar('retencion')[0], '/retenciones');
  assert.deepEqual(buscar('104'), ['/tributos-sri']);
  assert.equal(buscar('modulos tributarios')[0], '/tributos-sri');
  assert.equal(buscar('fact electronica')[0], '/facturacion');
  assert.deepEqual(buscar('zzz'), []);
});
