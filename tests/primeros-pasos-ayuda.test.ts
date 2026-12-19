/** Guía de primeros pasos y centro de ayuda (ítem 51): evaluación, búsqueda y enlaces vigentes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluate, STEPS, type OnboardingSignals } from '../src/lib/onboarding';
import { HELP_ARTICLES, articleForPath, searchArticles } from '../src/lib/help-articles';

const nada: OnboardingSignals = {
  rucValido: false,
  datosEmisor: false,
  firmaCargada: false,
  firmaVence: null,
  autorizadaPruebas: false,
  autorizadaProduccion: false,
  ambienteProduccion: false,
  asientoApertura: false,
  miembroActivo: false,
  rolAprobado: false,
  compraImportada: false,
};
const estados = (s: OnboardingSignals) => Object.fromEntries(evaluate(s).steps.map((x) => [x.id, x.state]));

test('empresa nueva: el primer paso es el siguiente, los opcionales quedan como desvío', () => {
  const r = evaluate(nada);
  assert.equal(r.completados, 0);
  assert.equal(r.total, 6);
  assert.equal(r.siguiente, 'empresa');
  assert.deepEqual(estados(nada), { empresa: 'cur', firma: 'next', pruebas: 'next', produccion: 'next', saldos: 'next', equipo: 'next', nomina: 'opt', recibidos: 'opt' });
});

test('avance real: la firma sin datos del emisor no completa «empresa»; un paso posterior hecho antes cuenta', () => {
  const s = { ...nada, rucValido: true, firmaCargada: true, miembroActivo: true };
  const e = estados(s);
  assert.equal(e.empresa, 'cur');
  assert.equal(e.firma, 'done');
  assert.equal(e.equipo, 'done');
  assert.equal(evaluate(s).completados, 2);
});

test('producción exige ambiente en producción y una factura real; en producción también vale como prueba', () => {
  const soloAmbiente = { ...nada, rucValido: true, datosEmisor: true, firmaCargada: true, ambienteProduccion: true };
  assert.equal(estados(soloAmbiente).produccion, 'next');
  const real = { ...soloAmbiente, autorizadaProduccion: true };
  assert.equal(estados(real).pruebas, 'done');
  assert.equal(estados(real).produccion, 'done');
  const todo = { ...real, asientoApertura: true, miembroActivo: true, rolAprobado: true };
  const r = evaluate(todo);
  assert.equal(r.terminado, true);
  assert.equal(r.siguiente, null);
  assert.equal(estados(todo).nomina, 'opt-done');
});

test('ayuda: búsqueda sin tildes y artículo de cada pantalla', () => {
  assert.equal(searchArticles('decimo')[0].id, 'decimos');
  assert.equal(searchArticles('NOTA CREDITO')[0].id, 'nota-credito');
  assert.equal(searchArticles('zzz').length, 0);
  assert.equal(searchArticles('', 'Nómina').every((a) => a.categoria === 'Nómina'), true);
  assert.equal(articleForPath('/configuracion-fiscal')?.id, 'firma');
  assert.equal(articleForPath('/comprobantes-recibidos')?.id, 'recibidos');
  assert.equal(articleForPath('/compras/123')?.id, 'compra');
  assert.equal(articleForPath('/conciliacion-tributaria')?.id, 'conciliacion-tributaria');
  assert.equal(articleForPath('/dashboard'), null);
});

test('enlaces vigentes: cada pantalla citada por la guía o la ayuda existe, y cada artículo citado existe', () => {
  const app = path.resolve(__dirname, '../src/app/(authed)');
  const existe = (ruta: string) => fs.existsSync(path.join(app, ruta.replace(/^\//, ''), 'page.tsx'));
  for (const a of HELP_ARTICLES) if (a.ruta) assert.ok(existe(a.ruta), `Artículo ${a.id}: no existe la pantalla ${a.ruta}`);
  for (const s of STEPS) {
    assert.ok(existe(s.ruta), `Paso ${s.id}: no existe la pantalla ${s.ruta}`);
    assert.ok(HELP_ARTICLES.some((a) => a.id === s.articulo), `Paso ${s.id}: no existe el artículo ${s.articulo}`);
  }
  const ids = HELP_ARTICLES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length, 'ids de artículos repetidos');
});
