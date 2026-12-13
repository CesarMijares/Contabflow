/**
 * XML del anexo RDEP: mapeo de montos, nombres sin tildes, errores que lo bloquean y validación de cada XML
 * generado contra el esquema RDEP 2023 del SRI con xmllint (tests/fixtures/sri/README.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { asciiName, buildRdepXml, splitName } from '../src/lib/rdep-xml';
import { sanitizeEmployee } from '../src/lib/payroll';
import type { RdepEmployee } from '../src/lib/f103-rdep';

const XSD = path.join(__dirname, 'fixtures/sri/rdep-2023.xsd');
const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;
if (!hasXmllint && process.env.CI) throw new Error('xmllint es obligatorio en CI (paquete libxml2-utils).');

function validar(xml: string) {
  if (!hasXmllint) return { ok: true, salida: 'xmllint no instalado: validación omitida' };
  const dir = mkdtempSync(path.join(tmpdir(), 'rdep-'));
  const file = path.join(dir, 'rdep.xml');
  writeFileSync(file, xml);
  const r = spawnSync('xmllint', ['--noout', '--schema', XSD, file], { encoding: 'utf8' });
  return { ok: r.status === 0, salida: `${r.stdout}${r.stderr}` };
}

const emp = (over: Partial<RdepEmployee> = {}): RdepEmployee => ({
  employeeId: 'e1',
  nombre: 'Torres Paredes Ana Lucía',
  cedula: '1710034065',
  meses: 12,
  mesesEsperados: 12,
  mesesFaltantes: [],
  sueldos: 28800,
  sobresueldos: 1200,
  decimoTercero: 2500,
  decimoCuarto: 482,
  fondosReserva: 2400,
  aportePersonal: 2836.5,
  baseImponible: 27163.5,
  impuestoCausado: 1180.27,
  rebaja: 425.25,
  impuestoNeto: 755.02,
  retenido: 755.02,
  diferencia: 0,
  cuadra: true,
  cargas: 2,
  gastosProyectados: 6000,
  apellidos: 'Torres Paredes',
  nombres: 'Ana Lucía',
  gastosDetalle: { vivienda: 2400, salud: 1800, educacion: 900, alimentacion: 600, vestimenta: 300, turismo: 0 },
  ...over,
});

const base = { ruc: '1790012345001', year: 2026, estab: '001' };

test('nombres: sin tildes, ñ → n, solo letras y espacios', () => {
  assert.equal(asciiName('  José  Peña-Núñez O\'Brien 2 '), 'Jose Pena Nunez O Brien');
  assert.deepEqual(splitName({ nombre: 'x', apellidos: 'Ibáñez', nombres: 'María José' }), { apellidos: 'Ibanez', nombres: 'Maria Jose', automatico: false });
  // Ficha antigua con un solo campo: 4+ palabras = 2 apellidos; 2-3 palabras = 1 apellido.
  assert.deepEqual(splitName({ nombre: 'Torres Paredes Ana Lucía' }), { apellidos: 'Torres Paredes', nombres: 'Ana Lucia', automatico: true });
  assert.deepEqual(splitName({ nombre: 'Mora Luis' }), { apellidos: 'Mora', nombres: 'Luis', automatico: true });
});

test('mapeo de montos al esquema y XML válido contra RDEP 2023', () => {
  const r = buildRdepXml({ ...base, empleados: [emp()] });
  assert.deepEqual(r.errores, []);
  const xml = r.xml!;
  const v = (t: string) => xml.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
  assert.equal(v('numRuc'), '1790012345001');
  assert.equal(v('anio'), '2026');
  assert.equal(v('idRet'), '1710034065');
  assert.equal(v('apellidoTrab'), 'Torres Paredes');
  assert.equal(v('nombreTrab'), 'Ana Lucia');
  assert.equal(v('numCargRebGastPers'), '2');
  assert.equal(v('suelSal'), '28800.00');
  assert.equal(v('sobSuelComRemu'), '1200.00');
  assert.equal(v('decimTer'), '2500.00');
  assert.equal(v('decimCuar'), '482.00');
  assert.equal(v('fondoReserva'), '2400.00');
  assert.equal(v('ingGravConEsteEmpl'), '30000.00');
  assert.equal(v('apoPerIess'), '2836.50');
  assert.equal(v('deducVivienda'), '2400.00');
  assert.equal(v('deducSalud'), '1800.00');
  assert.equal(v('deducEducartcult'), '900.00');
  assert.equal(v('basImp'), '27163.50');
  assert.equal(v('impRentCaus'), '1180.27');
  assert.equal(v('rebajaGastosPersonales'), '425.25');
  assert.equal(v('impuestoRentaRebajaGastosPersonales'), '755.02');
  assert.equal(v('valRet'), '755.02');
  const val = validar(xml);
  assert.ok(val.ok, val.salida);
});

test('varios empleados, sin gastos personales y nombre de una ficha antigua: válido y con aviso', () => {
  const r = buildRdepXml({
    ...base,
    empleados: [
      emp(),
      emp({ employeeId: 'e2', cedula: '0912345675', nombre: 'Peña Luis', apellidos: undefined, nombres: undefined, gastosProyectados: 0, gastosDetalle: null, cargas: 9, retenido: 0, impuestoNeto: 0 }),
    ],
  });
  assert.deepEqual(r.errores, []);
  assert.match(r.xml!, /<apellidoTrab>Pena<\/apellidoTrab>/);
  assert.match(r.xml!, /<numCargRebGastPers>5<\/numCargRebGastPers>/); // el esquema admite 0–5
  assert.ok(r.avisos.some((a) => a.includes('Peña Luis')));
  const val = validar(r.xml!);
  assert.ok(val.ok, val.salida);
});

test('sin empleados con ingresos: XML válido sin detalle', () => {
  const r = buildRdepXml({ ...base, empleados: [emp({ meses: 0, sueldos: 0, decimoTercero: 0, decimoCuarto: 0, fondosReserva: 0 })] });
  assert.doesNotMatch(r.xml!, /retRelDep/);
  const val = validar(r.xml!);
  assert.ok(val.ok, val.salida);
});

test('errores que bloquean el XML: RUC, cédula, repetidos y gastos sin rubro', () => {
  const r = buildRdepXml({
    ruc: '17900',
    year: 2026,
    estab: '1',
    empleados: [emp(), emp({ employeeId: 'e2' }), emp({ employeeId: 'e3', cedula: '123' }), emp({ employeeId: 'e4', cedula: '0912345675', gastosDetalle: null })],
  });
  assert.equal(r.xml, null);
  assert.equal(r.errores.length, 4, r.errores.join(' | '));
  assert.ok(r.errores.some((e) => e.includes('RUC')));
  assert.ok(r.errores.some((e) => e.includes('repetida')));
  assert.ok(r.errores.some((e) => e.includes('10 dígitos')));
  assert.ok(r.errores.some((e) => e.includes('por rubro')));
});

test('ficha: gastos por rubro fijan el total y apellidos + nombres forman el nombre', () => {
  const r = sanitizeEmployee({
    apellidos: 'Torres Paredes',
    nombres: 'Ana Lucía',
    cedula: '1710034065',
    sueldo: 2400,
    fechaIngreso: '2023-03-01',
    gastosProyectados: 1,
    gastosDetalle: { vivienda: 2400, salud: 1800.555, educacion: -5, alimentacion: 'x' },
  } as any) as any;
  assert.ifError(r.error);
  assert.equal(r.employee.nombre, 'Torres Paredes Ana Lucía');
  assert.equal(r.employee.gastosDetalle.salud, 1800.56);
  assert.equal(r.employee.gastosDetalle.educacion, 0);
  assert.equal(r.employee.gastosProyectados, 4200.56);
});

test('la copia del esquema no cambió sin actualizar el README', () => {
  const sha = execFileSync('sha256sum', [XSD], { encoding: 'utf8' }).split(' ')[0];
  assert.equal(sha, '9067640f71c4c14549c5376e0f5c357d01f69189b24346ff70408adbb5c68046');
});
