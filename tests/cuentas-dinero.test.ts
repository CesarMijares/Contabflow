import test from 'node:test';
import assert from 'node:assert/strict';
import { cuentaSugerida, opcionesDinero, resolverCuenta, sanitizarCuenta, siguienteCodigo, USOS, type CuentaDinero } from '../src/lib/money-accounts';

const a = (id: string, code: string, name: string, type = 'ASSET', extra = {}) => ({ id, code, name, type, ...extra });
const plan = [
  a('z', '1.1.01.02', 'Bancos - cuenta corriente'), a('b', '1.1.01.03', 'Banco Pichincha'), a('c', '1.1.01.04', 'Cooperativa Oscus'),
  a('k', '1.1.01.00', 'Caja chica'), a('g', '1.1.01.01', 'Caja general'), a('t', '2.1.05.01', 'Visa', 'LIABILITY'), a('x', '5.2.01', 'Gastos bancarios', 'EXPENSE'),
];
const r = (accountId: string, tipo: CuentaDinero['tipo'], extra = {}): CuentaDinero => ({ id: `r${accountId}`, tipo, nombre: accountId, accountId, activa: true, ...extra });
const id = (x: any) => x?.id ?? x?.cuenta?.id ?? null;

test('O-26: sin registrar nada elige la primera por código, y ventas y cobros no caen en caja chica', () => {
  const op = opcionesDinero(plan, []);
  for (const u of USOS.filter((x) => x.conectado && x.id !== 'efectivo')) assert.equal(id(cuentaSugerida(op, {}, u.id)), 'z', u.id);
  assert.equal(id(cuentaSugerida(op, {}, 'ventas', 'efectivo')), 'g');
  assert.equal(op.some((o) => o.id === 'x' || o.id === 'c'), false);
});

test('O-26: cada uso usa su cuenta, también una cooperativa, y la elegida en la operación manda', () => {
  const op = opcionesDinero(plan, [r('c', 'banco'), r('t', 'tarjeta')]);
  const usos = { nomina: 'c', proveedores: 'b' } as const;
  assert.equal(id(cuentaSugerida(op, usos, 'nomina')), 'c');
  assert.equal(id(cuentaSugerida(op, usos, 'proveedores')), 'b');
  assert.equal(id(cuentaSugerida(op, usos, 'proveedores', 'tarjeta_credito')), 't', 'la tarjeta es una deuda, no el banco');
  assert.equal(id(cuentaSugerida(opcionesDinero(plan, []), {}, 'proveedores', 'tarjeta_credito')), 'z', 'sin tarjeta registrada, como antes');
  assert.equal(id(resolverCuenta(op, usos, 'proveedores', 'transferencia', 'z')), 'z');
  assert.ok('error' in resolverCuenta(op, usos, 'proveedores', 'transferencia', 'g'), 'transferencia no sale de caja');
  assert.ok('error' in resolverCuenta(op, usos, 'proveedores', 'efectivo', 'z'));
  assert.ok('error' in resolverCuenta(op, usos, 'proveedores', 'transferencia', 'x'));
});

test('O-26: una cuenta inactiva deja de sugerirse; sin banco avisa y no toma otro activo', () => {
  const op = opcionesDinero(plan, [r('b', 'banco', { activa: false })]);
  assert.equal(id(cuentaSugerida(op, { proveedores: 'b' }, 'proveedores')), 'z');
  const sin = opcionesDinero([a('i', '1.1.03', 'Inventario')], []);
  assert.match((resolverCuenta(sin, {}, 'cobros', 'transferencia') as { error: string }).error, /Cuentas bancarias/);
});

test('O-26: valida el formulario y reparte códigos libres', () => {
  const ok = sanitizarCuenta({ tipo: 'banco', nombre: ' Banco  Guayaquil ', numero: '0012-345678', clase: 'ahorros', usos: ['nomina', 'nada'], saldoEstado: '3000', saldoFecha: '2026-12-01' });
  assert.ok('cuenta' in ok);
  assert.deepEqual([ok.cuenta.nombre, ok.cuenta.numero, ok.cuenta.clase, ok.usos], ['Banco Guayaquil', '0012345678', 'ahorros', ['nomina']]);
  for (const malo of [{ tipo: 'x' }, { tipo: 'banco', nombre: 'Banco', numero: '12' }, { tipo: 'tarjeta', nombre: 'Visa', numero: '4111111111111111' }, { tipo: 'caja', nombre: 'Caja', usos: ['cobros'] }]) {
    assert.ok('error' in sanitizarCuenta(malo), JSON.stringify(malo));
  }
  assert.equal(siguienteCodigo('1.1.01.02', ['1.1.01.02', '1.1.01.03']), '1.1.01.04');
  assert.equal(siguienteCodigo('1100', ['1100', '1101']), '1102');
});
