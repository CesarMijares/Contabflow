/** Mapa del sitio y robots: solo producción se indexa y las pantallas internas quedan fuera. */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import robots from '../src/app/robots';
import sitemap from '../src/app/sitemap';
import { siteUrl } from '../src/lib/site-url';

const original = { VERCEL_ENV: process.env.VERCEL_ENV, NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL };
afterEach(() => {
  for (const [k, v] of Object.entries(original)) {
    if (v === undefined) Reflect.deleteProperty(process.env, k);
    else process.env[k] = v;
  }
});

test('fuera de producción, robots bloquea todo y el mapa del sitio está vacío', () => {
  process.env.VERCEL_ENV = 'preview';
  assert.deepEqual(robots().rules, { userAgent: '*', disallow: '/' });
  assert.deepEqual(sitemap(), []);
});

test('en producción, el mapa lista solo páginas públicas con la URL de la app', () => {
  process.env.VERCEL_ENV = 'production';
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.ejemplo.ec/';
  const urls = sitemap().map((entry) => entry.url);
  assert.ok(urls.includes('https://app.ejemplo.ec'));
  assert.ok(urls.includes('https://app.ejemplo.ec/privacidad'));
  assert.ok(!urls.some((u) => /dashboard|facturacion|admin|api/.test(u)));
  const r = robots();
  assert.equal(r.sitemap, 'https://app.ejemplo.ec/sitemap.xml');
  const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
  assert.ok((rules.disallow as string[]).includes('/api/'));
  assert.ok((rules.disallow as string[]).includes('/dashboard'));
});

test('la URL por defecto es la de Vercel', () => {
  assert.equal(siteUrl({} as NodeJS.ProcessEnv), 'https://contabflow.vercel.app');
});

test('acepta la URL sin https y nunca devuelve una URL inválida', () => {
  assert.equal(siteUrl({ APP_URL: 'contabflow.vercel.app' } as NodeJS.ProcessEnv), 'https://contabflow.vercel.app');
  assert.equal(siteUrl({ NEXT_PUBLIC_APP_URL: ' "https://app.ejemplo.ec/" ' } as NodeJS.ProcessEnv), 'https://app.ejemplo.ec');
  assert.equal(siteUrl({ NEXT_PUBLIC_APP_URL: 'http://[mal', APP_URL: 'app.ejemplo.ec' } as NodeJS.ProcessEnv), 'https://app.ejemplo.ec');
  assert.equal(siteUrl({ NEXT_PUBLIC_APP_URL: 'http://[mal' } as NodeJS.ProcessEnv), 'https://contabflow.vercel.app');
  for (const value of ['contabflow.vercel.app', 'https://x.ec/', '  ', 'http://[mal']) {
    assert.doesNotThrow(() => new URL(siteUrl({ APP_URL: value } as NodeJS.ProcessEnv)));
  }
});
