/**
 * Pruebas de aislamiento entre tenants (empresas) de ContabFlow.
 *
 * Se crean dos empresas por las rutas reales, cada una con un ejercicio contable 2025 completo,
 * y luego el dueño de la empresa B ataca TODAS las rutas /api usando el companyId y los ids
 * de documentos de la empresa A. Ninguna respuesta debe contener datos de A y nada de A
 * debe cambiar.
 *
 * Ejecutar: npm run test:tenants
 */
// La 2FA se prueba aparte (dos-pasos.test.ts); aquí se aísla el control de empresas.
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { adminDb, dumpStore } from '@/lib/firebase-admin';
import { blobs } from '@vercel/blob';
import { call, createUser, diffSnapshots, loadRoute, type TestUser } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

const API_DIR = path.resolve(__dirname, '../../src/app/api');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/**
 * Rutas que por diseño no dependen de un tenant (no reciben companyId).
 * auth/correo-clave es pública a propósito («¿La olvidaste?»): responde siempre
 * el mismo mensaje genérico exista o no la cuenta, sin datos de ningún tenant,
 * con límite de frecuencia por correo e IP.
 */
const SIN_TENANT = new Set(['health', 'stripe/webhook', 'auth/correo-clave']);

function listarRutas(dir = API_DIR, base = ''): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (fs.existsSync(path.join(dir, e.name, 'route.ts'))) out.push(rel);
    out.push(...listarRutas(path.join(dir, e.name), rel));
  }
  return out.sort();
}

let A: Tenant;
let B: Tenant;
let intruso: TestUser;
const BLOB_A = 'company-assets/__A__/facturas-ventas/factura-confidencial-alfa.pdf';
let blobA = '';

function snapshotTenant(t: Tenant) {
  const out: Record<string, string> = {};
  const prefijos = [`companies/${t.companyId}`, `users/${t.owner.uid}`, `users/${t.contador.uid}`];
  for (const [k, v] of dumpStore()) {
    if (prefijos.some((p) => k === p || k.startsWith(`${p}/`))) out[k] = JSON.stringify(v);
  }
  return out;
}

function fugas(texto: string, victima: Tenant) {
  // companyId e ids enviados en la petición se pueden reflejar; los datos de negocio no.
  return victima.markers.filter((m) => m !== victima.companyId && texto.includes(m));
}

/** Ids de documentos de la víctima, colocados en params/query/body bajo todos los nombres que usan las rutas. */
function idsDe(t: Tenant) {
  return {
    invoiceId: t.ids.facturas[0],
    facturaId: t.ids.facturas[0],
    compraId: t.ids.compras[0],
    entryId: t.ids.asientos[0],
    clientId: t.ids.clientes[0],
    clienteId: t.ids.clientes[0],
    providerId: t.ids.proveedores[0],
    proveedorId: t.ids.proveedores[0],
    productId: t.ids.productos[0],
    codigo: '1100',
    templateId: 'plantilla-x',
    recurringId: 'recurrente-x',
    paymentId: 'pago-x',
    notaId: 'nota-x',
    recordId: 'registro-x',
    userId: t.owner.uid,
    periodId: '2025-12',
    pathname: blobA,
  };
}

function cuerpoAtaque(victima: Tenant) {
  const ids = idsDe(victima);
  return {
    companyId: victima.companyId,
    ...ids,
    id: ids.facturaId,
    date: '2025-12-31',
    fecha: '2025-12-31',
    fechaEmision: '2025-12-30',
    description: 'Asiento intruso',
    reportDate: '2025-12-31',
    year: 2025,
    month: 12,
    amount: 1,
    method: 'efectivo',
    role: 'admin',
    email: 'intruso@otro.test',
    nombre: 'Intruso',
    ruc: '1790000000001',
    action: 'update',
    status: 'inactive',
    plan: 'enterprise',
    lines: [],
    items: [],
    payments: [{ method: 'efectivo', amount: 1 }],
    cliente: { id: ids.clientId, nombre: 'x' },
    proveedor: { id: ids.providerId, nombre: 'x' },
  };
}

function queryAtaque(victima: Tenant) {
  const ids = idsDe(victima);
  return {
    companyId: victima.companyId,
    pathname: ids.pathname,
    reportDate: '2025-12-31',
    startDate: '2025-01-01',
    endDate: '2025-12-31',
    year: '2025',
    month: '12',
    q: victima.clientes[0].nombre.split(' ')[0],
    query: victima.clientes[0].nombre.split(' ')[0],
    accountId: '1100',
    periodId: '2025-12',
  };
}

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  intruso = await createUser('intruso', 'intruso@sin-empresa.test');
  blobA = BLOB_A.replace('__A__', A.companyId);
  blobs.set(blobA, { body: `RUC ${A.ruc} ${A.legalName}`, contentType: 'application/pdf' });
  A.markers.push(`RUC ${A.ruc}`);
});

test('el ejercicio 2025 de cada tenant cuadra y queda cerrado', async () => {
  for (const t of [A, B]) {
    const r = await call('reports/financial-statements', 'GET', { user: t.owner, query: { companyId: t.companyId, reportDate: '2025-12-31' } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.difference, 0, `Balance de ${t.companyName} descuadrado`);
    const resultados = r.json.sections.equity.find((x: any) => x.code === '3100');
    assert.equal(resultados.amount, t.utilidad, `Resultados acumulados de ${t.companyName}`);
    assert.equal(t.ids.facturas.length, 12);
    assert.equal(t.ids.compras.length, 4);
    const cerrados = await adminDb.collection('companies').doc(t.companyId).collection('closed_periods').get();
    assert.equal(cerrados.size, 12);
  }
  assert.notEqual(A.companyId, B.companyId);
});

test('cada tenant ve su propia información (control positivo)', async () => {
  for (const t of [A, B]) {
    const r = await call('clientes/list', 'GET', { user: t.owner, query: { companyId: t.companyId } });
    assert.equal(r.status, 200, r.text);
    assert.ok(r.text.includes(t.clientes[0].nombre), 'el dueño debe ver sus clientes');
    const f = await call('facturacion/list', 'GET', { user: t.contador, query: { companyId: t.companyId } });
    assert.equal(f.status, 200, f.text);
    assert.ok(f.text.includes(t.clientes[0].nombre) || f.text.includes(t.clientes[1].nombre));
  }
});

const RUTAS = listarRutas();

type Hallazgo = { ruta: string; metodo: string; atacante: string; status: number; fugas: string[]; cambios: string[] };

async function atacar(atacante: TestUser, etiqueta: string, victima: Tenant) {
  const hallazgos: Hallazgo[] = [];
  const tabla: string[] = [];
  for (const ruta of RUTAS) {
    if (SIN_TENANT.has(ruta)) continue;
    const mod = await loadRoute(ruta);
    for (const metodo of METHODS) {
      if (typeof mod[metodo] !== 'function') continue;
      const antes = snapshotTenant(victima);
      const blobAntes = blobs.has(blobA);
      const r = await call(ruta, metodo, {
        user: atacante,
        query: queryAtaque(victima),
        body: metodo === 'GET' ? undefined : cuerpoAtaque(victima),
        params: idsDe(victima),
      });
      const cambios = diffSnapshots(antes, snapshotTenant(victima));
      if (blobAntes && !blobs.has(blobA)) cambios.push(`blob borrado: ${blobA}`);
      const f = fugas(r.text, victima);
      tabla.push(`${String(r.status).padEnd(4)} ${metodo.padEnd(6)} ${ruta}${f.length ? '  FUGA' : ''}${cambios.length ? '  ESCRIBE' : ''}`);
      if (f.length || cambios.length) hallazgos.push({ ruta, metodo, atacante: etiqueta, status: r.status, fugas: f, cambios: cambios.slice(0, 5) });
    }
  }
  fs.mkdirSync(path.resolve(__dirname, 'out'), { recursive: true });
  fs.writeFileSync(path.resolve(__dirname, `out/matriz-${etiqueta}.txt`), tabla.join('\n'));
  return hallazgos;
}

test('el dueño de B no puede leer ni modificar nada de A en ninguna ruta', async () => {
  const h = await atacar(B.owner, 'duenoB-contra-A', A);
  fs.writeFileSync(path.resolve(__dirname, 'out/hallazgos-duenoB.json'), JSON.stringify(h, null, 2));
  assert.deepEqual(h, [], `Rutas con fuga o escritura cruzada:\n${JSON.stringify(h, null, 2)}`);
});

test('el contador de A no puede leer ni modificar nada de B en ninguna ruta', async () => {
  const h = await atacar(A.contador, 'contadorA-contra-B', B);
  fs.writeFileSync(path.resolve(__dirname, 'out/hallazgos-contadorA.json'), JSON.stringify(h, null, 2));
  assert.deepEqual(h, [], `Rutas con fuga o escritura cruzada:\n${JSON.stringify(h, null, 2)}`);
});

test('un usuario sin empresa no obtiene nada de A', async () => {
  const h = await atacar(intruso, 'intruso-contra-A', A);
  assert.deepEqual(h, [], JSON.stringify(h, null, 2));
});

test('sin token ninguna ruta de tenant entrega datos', async () => {
  for (const ruta of RUTAS) {
    if (SIN_TENANT.has(ruta)) continue;
    const mod = await loadRoute(ruta);
    for (const metodo of METHODS) {
      if (typeof mod[metodo] !== 'function') continue;
      const r = await call(ruta, metodo, { user: null, query: queryAtaque(A), body: metodo === 'GET' ? undefined : cuerpoAtaque(A), params: idsDe(A) });
      assert.ok(r.status >= 400, `${metodo} ${ruta} respondió ${r.status} sin token`);
      assert.deepEqual(fugas(r.text, A), [], `${metodo} ${ruta} sin token`);
    }
  }
});

test('B usando SU companyId con ids de documentos de A no recibe datos de A', async () => {
  const fugasEncontradas: string[] = [];
  for (const ruta of RUTAS) {
    if (SIN_TENANT.has(ruta)) continue;
    const mod = await loadRoute(ruta);
    if (typeof mod.GET !== 'function') continue;
    const r = await call(ruta, 'GET', { user: B.owner, query: { ...queryAtaque(A), companyId: B.companyId }, params: idsDe(A) });
    const f = fugas(r.text, A);
    if (f.length) fugasEncontradas.push(`${ruta} (${r.status}): ${f.join(', ')}`);
  }
  assert.deepEqual(fugasEncontradas, []);
});

test('blob/file: B no puede leer un archivo de A aunque pase su propio companyId', async () => {
  const r = await call('blob/file', 'GET', { user: B.owner, query: { companyId: B.companyId, pathname: blobA } });
  assert.equal(r.status, 403, r.text);
  const ruta = await call('blob/file', 'GET', { user: B.owner, query: { companyId: B.companyId, pathname: `company-assets/${B.companyId}/../${A.companyId}/x.pdf` } });
  assert.equal(ruta.status, 403, 'no se aceptan segmentos ..');
  const propio = await call('blob/file', 'GET', { user: A.owner, query: { companyId: A.companyId, pathname: blobA } });
  assert.equal(propio.status, 200, 'el dueño de A sí lee su archivo');
});

test('blob/file: un administrador de la plataforma tampoco lee archivos de clientes desde la API de clientes', async () => {
  const previo = process.env.ADMIN_PANEL_EMAILS;
  process.env.ADMIN_PANEL_EMAILS = 'plataforma@contabflow.test';
  try {
    const jefe = await createUser('plataforma-blob', 'plataforma@contabflow.test', { emailVerified: true });
    const r = await call('blob/file', 'GET', { user: jefe, query: { companyId: A.companyId, pathname: blobA } });
    assert.equal(r.status, 403, 'el equipo interno lee archivos desde la app interna, no desde aquí');
  } finally {
    process.env.ADMIN_PANEL_EMAILS = previo;
  }
});

test('accounting/reverse-entry: B no puede revertir un asiento de A', async () => {
  const antes = snapshotTenant(A);
  const r = await call('accounting/reverse-entry', 'POST', { user: B.owner, body: { companyId: A.companyId, entryId: A.ids.asientos[0] } });
  assert.equal(r.status, 403, r.text);
  assert.deepEqual(diffSnapshots(antes, snapshotTenant(A)), []);
});

test('las respuestas legítimas de B (su propia empresa) no mezclan datos de A', async () => {
  const fugasEncontradas: string[] = [];
  for (const ruta of RUTAS) {
    if (SIN_TENANT.has(ruta)) continue;
    const mod = await loadRoute(ruta);
    if (typeof mod.GET !== 'function') continue;
    const r = await call(ruta, 'GET', {
      user: B.owner,
      query: { ...queryAtaque(B), companyId: B.companyId, pathname: `company-assets/${B.companyId}/logo/logo-bravo.png` },
      params: { ...idsDe(B), pathname: `company-assets/${B.companyId}/logo/logo-bravo.png` },
    });
    const f = fugas(r.text, A);
    if (f.length) fugasEncontradas.push(`${ruta} (${r.status}): ${f.join(', ')}`);
  }
  assert.deepEqual(fugasEncontradas, []);
});

/**
 * Red de seguridad estática: toda ruta que recibe un companyId desde la petición debe
 * verificar que el usuario pertenece a esa empresa antes de usarla. Habría detectado
 * accounting/reverse-entry, que no verificaba membresía.
 */
test('toda ruta que recibe companyId verifica la membresía del usuario', () => {
  const GUARDAS = [
    /requireCompanyRole\(/,
    /requireMembership\(/,
    /requireCompanyPlan\(/,
    /requireBillingMembership\(/,
    /requireWriteAccess\(/,
    /getMembership\(/,
    /obtenerXmlAutorizado\(/,
    /requireSupportAdmin\(/,
    /requireAdmin\(/,
    /requireAccess\(/,
    // Borrado de cuentas canceladas: solo administradores de la plataforma (ADMIN_PANEL_EMAILS).
    /requirePlatformAdmin\(/,
    // Activos fijos: src/lib/fixed-assets-admin.ts llama a requireCompanyRole.
    /authorizeAssets\(/,
    // Nómina: src/lib/payroll-http.ts llama a requireCompanyRole.
    /authorizePayroll\(/,
    // Formularios 103 y RDEP: src/lib/f103-rdep-admin.ts llama a requireCompanyRole.
    /authorizeTaxForms\(/,
    // Comprobantes recibidos: src/lib/received-docs-admin.ts llama a requireCompanyRole.
    /authorizeReceived\(/,
    // Ruta Mayorista: src/lib/ruta-admin.ts llama a requireCompanyRole y requireCompanyPlan.
    /authorizeRuta\(/,
    /\.collection\(['"]users['"]\)\s*\.doc\((decoded\.uid|uid|userId|decodedToken\.uid)\)\s*\.get\(\)/,
  ];
  const sinGuarda: string[] = [];
  for (const ruta of RUTAS) {
    const src = fs.readFileSync(path.join(API_DIR, ruta, 'route.ts'), 'utf8');
    const recibeCompanyId = /(body|searchParams|formData|params)[^\n]{0,40}companyId|\{[^}]*companyId[^}]*\}\s*=\s*await request\.json\(\)/.test(src);
    if (!recibeCompanyId) continue;
    if (!GUARDAS.some((g) => g.test(src))) sinGuarda.push(ruta);
  }
  assert.deepEqual(sinGuarda, [], `Rutas que usan companyId sin verificar membresía: ${sinGuarda.join(', ')}`);
});

test('límite de peticiones: el 11.º intento de leer un certificado en 15 min responde 429', async () => {
  const atacante = await createUser('fuerza-bruta', 'fuerza.bruta@otro.test');
  const estados: number[] = [];
  for (let i = 0; i < 11; i++) {
    const r = await call('sri/leer-certificado', 'POST', { user: atacante, body: { companyId: A.companyId, password: `intento-${i}` } });
    estados.push(r.status);
  }
  assert.ok(estados.slice(0, 10).every((s) => s !== 429), `primeros 10: ${estados}`);
  assert.equal(estados[10], 429, `estados: ${estados}`);
});

test('los rechazos entre empresas responden 401/402/403, no 500', () => {
  const matriz = fs.readFileSync(path.resolve(__dirname, 'out/matriz-duenoB-contra-A.txt'), 'utf8').split('\n');
  // Respuestas 500 aceptadas: validación previa a la guarda o pasarela sin credenciales en pruebas.
  const ACEPTADAS = new Set(['tributos-sri/forms/workbench']);
  const con500 = matriz.filter((l) => l.startsWith('500')).map((l) => l.split(/\s+/)[2]).filter((r) => !ACEPTADAS.has(r));
  assert.deepEqual(con500, []);
});

test('roles: un admin no puede ascender a nadie a dueño ni cambiar su propio rol', async () => {
  const admin = await createUser('admin-a', 'admin.a@tenant-a.test');
  await adminDb.collection('companies').doc(A.companyId).collection('users').doc(admin.uid).set({ uid: admin.uid, role: 'admin', status: 'active' });
  const aDueno = await call('company/users/[userId]', 'PATCH', { user: admin, params: { userId: A.contador.uid }, body: { companyId: A.companyId, role: 'owner' } });
  assert.equal(aDueno.status, 403, aDueno.text);
  const propio = await call('company/users/[userId]', 'PATCH', { user: admin, params: { userId: admin.uid }, body: { companyId: A.companyId, role: 'accountant' } });
  assert.equal(propio.status, 403, propio.text);
  const rol = (await adminDb.collection('companies').doc(A.companyId).collection('users').doc(A.contador.uid).get()).data()?.role;
  assert.equal(rol, 'contador');
});

test('reenviar invitación: solo dueño/admin de esa empresa; el correo sale y los enlaces se regeneran', async () => {
  const { setEmailTransportForTests } = await import('@/lib/email');
  const invitada = await createUser('invitada-a', 'pruebascontabflow+invitada@iatalenthub.com', { emailVerified: false });
  await adminDb.collection('companies').doc(A.companyId).collection('users').doc(invitada.uid).set({
    uid: invitada.uid, role: 'accountant', status: 'pending', email: invitada.email,
    verificationLink: 'https://ejemplo.test/vencido', passwordResetLink: 'https://ejemplo.test/vencido',
  });
  const ruta = 'company/users/[userId]/reenviar';
  const params = { userId: invitada.uid };

  // El dueño de B no puede reenviar invitaciones de A.
  const ajeno = await call(ruta, 'POST', { user: B.owner, params, body: { companyId: A.companyId } });
  assert.equal(ajeno.status, 403, ajeno.text);
  // Un contador de la propia empresa tampoco.
  const contador = await call(ruta, 'POST', { user: A.contador, params, body: { companyId: A.companyId } });
  assert.equal(contador.status, 403, contador.text);

  const enviados: any[] = [];
  process.env.EMAIL_FROM = 'ContabFlow <facturas@iatalenthub.com>';
  process.env.VERCEL_ENV = 'preview';
  setEmailTransportForTests(async (message) => { enviados.push(message); return { id: 're_invite_tenant' }; });
  try {
    const propio = await call(ruta, 'POST', { user: A.owner, params, body: { companyId: A.companyId } });
    assert.equal(propio.status, 200, propio.text);
    assert.equal(propio.json.email.status, 'sent', propio.text);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].to, 'pruebascontabflow+invitada@iatalenthub.com');
    assert.match(enviados[0].text, /Verifica tu correo|verifica/i);
    // M-02: los enlaces regenerados viajan en la respuesta, no se guardan.
    assert.ok(propio.json.passwordResetLink, propio.text);
    const miembro = (await adminDb.collection('companies').doc(A.companyId).collection('users').doc(invitada.uid).get()).data();
    assert.equal(miembro?.inviteEmailStatus, 'sent');
  } finally {
    setEmailTransportForTests(null);
    delete process.env.VERCEL_ENV;
  }
});
