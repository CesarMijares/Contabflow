import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/* Guardas de la experiencia móvil: navegación inferior con Vender central,
   zonas táctiles grandes, hojas inferiores y texto legible en la calle. */
const pagina = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');

test('navegación inferior: Ruta, Cobrar, Vender central destacado y Hoy, con iconos', () => {
  const nav = pagina.slice(pagina.indexOf('<nav className="nav"'), pagina.indexOf('</nav>'));
  const orden = [...nav.matchAll(/\['(ruta|cobrar|vender|hoy)',/g)].map((m) => m[1]);
  assert.deepEqual(orden, ['ruta', 'cobrar', 'vender', 'hoy']);
  assert.match(nav, /central/);
  assert.match(nav, /ICONOS\[id\]/);
  assert.match(css, /\.nav \{[^}]*position: fixed/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /\.nav button \{[^}]*min-height: 64px/);
});

test('vender y cobrar: total siempre visible y acción al pulgar', () => {
  assert.match(pagina, /¿Qué lleva\?/);
  assert.match(pagina, /Cobrar/);
  assert.match(pagina, /barra-accion/);
  assert.match(css, /\.barra-accion \{[^}]*position: fixed/);
  assert.match(pagina, /Registrar venta/);
  assert.match(pagina, /Registrar abono/);
});

test('ruta: buscador primero, plano plegable y acciones directas por cliente', () => {
  const ruta = pagina.slice(pagina.indexOf('function TabRuta'), pagina.indexOf('function PlanoInteractivo'));
  assert.ok(ruta.indexOf('buscador') < ruta.indexOf('vocab.verPlano'));
  assert.match(ruta, /verPlano/);
  assert.match(ruta, /acciones-cliente/);
  assert.match(ruta, /Venderle/);
  assert.match(ruta, /Cobrarle/);
});

test('formularios en hoja inferior y campos grandes sin zoom en iOS', () => {
  assert.match(pagina, /function Hoja\(/);
  assert.match(css, /\.hoja \{[^}]*border-radius: 24px 24px 0 0/);
  assert.match(css, /\.campo input, \.campo select, \.campo textarea \{[^}]*font-size: 17px/);
  assert.match(css, /\.btn \{[^}]*min-height: 60px/);
  assert.match(css, /\.cantidad button \{[^}]*width: 58px; height: 58px/);
  assert.match(css, /\.chip \{[^}]*min-height: 50px/);
});

test('modo claro de alto contraste para exterior', () => {
  assert.match(css, /--fondo: #f2f5f9/);
  assert.match(css, /--texto: #12233c/);
  assert.doesNotMatch(css, /background: #0b1122/);
});

test('platos del día: ficha visual 1/2/3/+, Cobrar lleva a forma de pago y fiado con ubicación', () => {
  assert.match(pagina, /Platos del día · Salón/);
  assert.match(pagina, /\+ Plato nuevo/);
  assert.match(pagina, /className="platos"/);
  assert.match(css, /\.platos \{[^}]*grid-template-columns: 1fr 1fr/);
  assert.match(pagina, /\[1, 2, 3\]\.map/);
  assert.match(pagina, /'efectivo', 'Efectivo'/);
  assert.match(pagina, /'transferencia', 'Transferencia'/);
  assert.match(pagina, /'deuna', 'Deuna'/);
  assert.match(pagina, /'fiado', 'Fiado'/);
  assert.match(pagina, /¿A qué local se le fía\?/);
  assert.match(pagina, /cliente_nuevo/);
  assert.doesNotMatch(pagina, /Mesa 1|número de mesa/i);
});

test('QR Deuna y formulario de menú: subir, guardar en ContabFlow y ver al cobrar', () => {
  assert.match(pagina, /Subir código QR de Deuna/);
  assert.match(pagina, /\/api\/ruta\/qr-deuna/);
  assert.match(pagina, /Plato nuevo del menú/);
  assert.match(pagina, /Nombre del plato/);
  assert.match(pagina, /Subir foto del plato/);
  assert.match(pagina, /\/api\/ruta\/productos/);
});

test('número de local opcional: no bloquea cliente, fiado ni completar ubicación', () => {
  assert.match(pagina, /N\.º de local \(si se ve\)/);
  assert.doesNotMatch(pagina, /local\.trim\(\) &&/);
  assert.doesNotMatch(pagina, /ncLocal\.trim\(\) &&/);
  assert.doesNotMatch(pagina, /ubicacion\?\.local,/);
});
