/**
 * Semilla de las pruebas de navegador. Corre contra los emuladores de Firebase y el servidor
 * Next en modo CONTABFLOW_E2E: el SRI y el correo son simulados (src/lib/e2e-mode.ts).
 * Crea una dueña verificada, su empresa con plan Pro, plan de cuentas, cliente, proveedor,
 * producto con stock, firma electrónica de prueba y una factura AUTORIZADA del mes (para el 104).
 * Uso: npx tsx tests/browser/semilla.ts  (con el servidor ya levantado)
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, rawAdminAuth } from '@/lib/firebase-admin';
import { isBrowserE2E } from '@/lib/e2e-mode';
import { LEGAL_DOCUMENTS } from '@/lib/legal';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { makeP12 } from '../p12-helper';
import { BASE_URL, SEED_FILE, hoyEcuador, type Semilla } from './datos';

if (!isBrowserE2E()) {
  throw new Error('La semilla solo corre con CONTABFLOW_E2E=1 y los emuladores de Firebase (nunca en Vercel).');
}

const email = 'duena.e2e@contabflow.test';
// Contraseña de prueba de un usuario del emulador; se genera en cada corrida.
const password = `E2e-${randomBytes(9).toString('base64url')}`;
const SESION = 'ses-semilla-e2e';

async function idToken() {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const r = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Emulador de Auth: ${JSON.stringify(j)}`);
  return String(j.idToken);
}

let token = '';
async function api(ruta: string, body: unknown, method = 'POST') {
  const r = await fetch(`${BASE_URL}/api/${ruta}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-contabflow-session-id': SESION },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* respuesta no JSON */
  }
  if (!r.ok) throw new Error(`${method} /api/${ruta} → ${r.status}: ${text.slice(0, 500)}`);
  return json;
}

async function main() {
  const user = await rawAdminAuth.createUser({ email, password, emailVerified: true, displayName: 'Dueña E2E' });
  await adminDb.collection('users').doc(user.uid).collection('sessions').doc(SESION).set({
    status: 'active',
    createdAt: Timestamp.now(),
    lastSeenAt: Timestamp.now(),
  });
  token = await idToken();

  await api('auth/profile', { action: 'create', name: 'Dueña E2E', email });
  await api('auth/profile', { action: 'accept-legal', termsVersion: LEGAL_DOCUMENTS.termsVersion, privacyVersion: LEGAL_DOCUMENTS.privacyVersion });

  const empresa = await api('company/create', {
    companyName: 'Comercial Navegador E2E',
    legalName: 'COMERCIAL NAVEGADOR E2E CIA. LTDA.',
    ruc: '1790012345001',
    country: 'EC',
    currency: 'USD',
    plan: 'trial',
  });
  const companyId: string = empresa.companyId ?? empresa.company?.id ?? empresa.id;
  const company = adminDb.collection('companies').doc(companyId);
  await company.update({ plan: 'pro', planExpiresAt: Timestamp.fromDate(new Date('2030-12-31T00:00:00Z')) });

  for (const [codigo, nombre, tipoCuenta, naturalezaCuenta, grupoEstadoFinanciero] of [
    ['1300', 'IVA en compras (crédito tributario)', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
    ['1400', 'Inventario de mercadería', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
    ['2100', 'IVA en ventas por pagar', 'LIABILITY', 'CREDIT', 'CURRENT_LIABILITY'],
    ['4100', 'Ventas de mercadería', 'INCOME', 'CREDIT', 'INCOME'],
    ['5100', 'Costo de ventas', 'EXPENSE', 'DEBIT', 'EXPENSE'],
  ]) {
    await api('plan-cuentas', { companyId, codigo, nombre, tipoCuenta, naturalezaCuenta, grupoEstadoFinanciero, nivelCuenta: 1 });
  }

  const cliente = { nombre: 'Cliente Navegador E2E', ruc: '1791111111001', email: 'cliente@navegador-e2e.test' };
  const c = await api('clientes/create', { companyId, ...cliente, tipoId: 'ruc', telefono: '0999999999', direccion: 'Av. Prueba 1' });
  const clienteId = c.id ?? c.clientId ?? c.cliente?.id;
  const proveedor = { nombre: 'Proveedor Navegador E2E', ruc: '0990011111001', email: 'ventas@navegador-e2e.test' };
  const p = await api('proveedores/create', { companyId, ...proveedor, tipoId: 'ruc', telefono: '0988888888', direccion: 'Bodega 1' });
  const proveedorId = p.id ?? p.providerId ?? p.proveedor?.id;

  const producto = { nombre: 'Cuaderno Navegador E2E', codigo: 'NAV-CUAD' };
  await api('compras/create', {
    companyId,
    proveedor: { id: proveedorId, ...proveedor },
    fecha: hoyEcuador(),
    numeroDocumento: '001-001-000000101',
    formaPago: 'credito',
    items: [{ isNewProduct: true, ...producto, cantidad: 100, precioCompra: 2, precioVenta: 5, ivaPorcentaje: 15 }],
  });
  const productoId = (await company.collection('productos').get()).docs[0].id;

  const clave = `p12-${randomBytes(6).toString('hex')}`;
  await company.collection('config').doc('firma_certificado').set({ p12_cifrado: encryptCertificate(makeP12(clave)) });
  await company.collection('config').doc('perfil_firma').set(
    {
      ambiente: 'pruebas',
      certificado_pathname: FIRESTORE_CERT_MARKER,
      certificado_password: encryptSecret(clave),
      direccion_matriz: 'Av. Principal 123',
      direccion_establecimiento: 'Av. Principal 123',
      codigo_establecimiento: '001',
      punto_emision: '001',
      secuencial_actual: 0,
    },
    { merge: true }
  );

  // Factura autorizada del mes: base del formulario 104.
  const f = await api('facturacion/create', {
    companyId,
    cliente: { id: clienteId, ...cliente, direccion: 'Av. Prueba 1' },
    fechaEmision: hoyEcuador(),
    formaPago: 'credito',
    items: [{ productoId, codigo: producto.codigo, descripcion: producto.nombre, cantidad: 4, precioUnitario: 5, descuento: 0, tarifaIva: 15 }],
  });
  const emitida = await api(`facturacion/${f.invoiceId}/emitir`, { companyId });
  if (emitida.estadoSRI !== 'AUTORIZADO') throw new Error(`La factura semilla no quedó autorizada: ${JSON.stringify(emitida)}`);

  const semilla: Semilla = { email, password, companyId, cliente: cliente.nombre, producto: producto.nombre };
  writeFileSync(SEED_FILE, JSON.stringify(semilla, null, 2));
  console.log(`Semilla lista: empresa ${companyId}, factura ${f.invoiceId} AUTORIZADO.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error('FALLO LA SEMILLA:', e);
    process.exit(1);
  }
);
