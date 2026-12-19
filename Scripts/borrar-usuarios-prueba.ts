/**
 * Borra las cuentas de PRUEBA (usuarios y sus empresas) para volver a crearlas desde cero con
 * `npm run usuarios:prueba`. No toca ninguna cuenta real.
 *
 * Qué cuenta como de prueba (las dos condiciones se revisan por separado):
 *   - Usuario: su correo es un alias «+cf-…» (los que crea crear-usuarios-prueba.ts), es uno de los
 *     *.demo@contabflow.app antiguos, o su perfil tiene isTestAccount: true.
 *   - Empresa: tiene isTestAccount: true, o su dueño (ownerId) es un usuario de prueba.
 * Nunca se borra: un correo de ADMIN_PANEL_EMAILS, el que pases con --conservar, ni la empresa
 * emisora de la plataforma (PLATFORM_BILLING_COMPANY_ID).
 *
 * Por cada empresa: archivos de Blob (si hay BLOB_READ_WRITE_TOKEN), tickets de soporte, la empresa
 * con todas sus subcolecciones y su analítica de uso. Por cada usuario: su perfil completo
 * (incluye verificación en dos pasos y sesiones) y su cuenta de Firebase Auth.
 *
 * Por defecto solo MUESTRA la lista. Para borrar, agrega --confirmar.
 *   npx tsx Scripts/borrar-usuarios-prueba.ts --permitir-produccion
 *   npx tsx Scripts/borrar-usuarios-prueba.ts --permitir-produccion --confirmar
 * Credenciales: --credenciales ruta\cuenta.json o FIREBASE_SERVICE_ACCOUNT en .env.local.
 */
import { cargarCredenciales } from './credenciales';

const DEMOS_ANTIGUOS = ['trial', 'basic', 'pro', 'enterprise'].map((p) => `${p}.demo@contabflow.app`);

function argumento(nombre: string) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function esCorreoDePrueba(email: string) {
  const e = email.trim().toLowerCase();
  return /\+cf-[a-z]+-(dueno|contador)@/.test(e) || DEMOS_ANTIGUOS.includes(e);
}

export async function main() {
  cargarCredenciales(argumento('credenciales'));
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) throw new Error('Faltan credenciales: --credenciales ruta\\cuenta.json o .env.local');
  const proyecto = String(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).project_id || '');
  if (!/staging/i.test(proyecto) && !process.argv.includes('--permitir-produccion')) {
    throw new Error(`El proyecto "${proyecto}" no es el de pruebas. Agrega --permitir-produccion si de verdad quieres borrar ahí las cuentas de prueba.`);
  }
  const confirmar = process.argv.includes('--confirmar');
  const protegidos = new Set(
    [...String(process.env.ADMIN_PANEL_EMAILS || '').split(','), ...(argumento('conservar') || '').split(',')]
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  const plataforma = String(process.env.PLATFORM_BILLING_COMPANY_ID || '').trim();
  console.log(`Proyecto: ${proyecto}  ·  modo: ${confirmar ? 'BORRAR' : 'solo mostrar (agrega --confirmar)'}\n`);

  const { adminDb, rawAdminAuth: auth } = await import('@/lib/firebase-admin');
  const { deleteCompanyUsage } = await import('@/lib/usage-admin');
  const { companyBlobPrefixes } = await import('@/lib/account-deletion');

  // 1. Usuarios de prueba (Auth + perfiles marcados como prueba).
  const usuarios = new Map<string, string>(); // uid → correo
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const u of page.users) {
      const email = String(u.email || '').toLowerCase();
      if (email && esCorreoDePrueba(email) && !protegidos.has(email)) usuarios.set(u.uid, email);
    }
    pageToken = page.pageToken;
  } while (pageToken);
  for (const d of (await adminDb.collection('users').where('isTestAccount', '==', true).get()).docs) {
    const email = String(d.data()?.email || '').toLowerCase();
    if (!protegidos.has(email)) usuarios.set(d.id, email || d.id);
  }

  // 2. Empresas de prueba.
  const empresas = new Map<string, string>(); // id → nombre
  const agregarEmpresa = (d: { id: string; data(): Record<string, any> | undefined }) => {
    if (d.id === plataforma) return;
    const c = d.data() ?? {};
    empresas.set(d.id, `${c.name || c.razonSocial || d.id}${c.isTestAccount ? '' : '  (sin marca de prueba: su dueño es de prueba)'}`);
  };
  for (const d of (await adminDb.collection('companies').where('isTestAccount', '==', true).get()).docs) agregarEmpresa(d);
  for (const uid of usuarios.keys()) {
    for (const d of (await adminDb.collection('companies').where('ownerId', '==', uid).get()).docs) agregarEmpresa(d);
  }

  // 3. Miembros de esas empresas que NO son de prueba: se les quita la empresa, no se borran.
  const ajenos: string[] = [];
  for (const id of empresas.keys()) {
    for (const m of (await adminDb.collection('companies').doc(id).collection('users').get()).docs) {
      if (!usuarios.has(m.id)) ajenos.push(m.id);
    }
  }

  console.log(`Usuarios de prueba a borrar: ${usuarios.size}`);
  for (const email of [...usuarios.values()].sort()) console.log(`  - ${email}`);
  console.log(`\nEmpresas de prueba a borrar: ${empresas.size}`);
  for (const nombre of [...empresas.values()].sort()) console.log(`  - ${nombre}`);
  if (ajenos.length) {
    console.log(`\n${ajenos.length} usuario(s) que NO son de prueba pertenecen a esas empresas: se les quita la empresa, no se borran.`);
  }
  if (protegidos.size) console.log(`\nProtegidos (nunca se borran): ${[...protegidos].join(', ')}`);

  if (!confirmar) {
    console.log('\nNada cambió. Revisa la lista y repite con --confirmar.');
    return;
  }

  const hayBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  const { list, del } = await import('@vercel/blob');
  for (const [id, nombre] of empresas) {
    if (hayBlob) {
      for (const prefix of companyBlobPrefixes(id)) {
        let cursor: string | undefined;
        do {
          const page: any = await (list as any)({ prefix, cursor, limit: 1000 });
          const rutas = (page.blobs ?? []).map((b: any) => String(b.pathname)).filter((p: string) => p.startsWith(prefix));
          if (rutas.length) await del(rutas);
          cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
      }
    }
    for (const t of (await adminDb.collection('support_tickets').where('companyId', '==', id).get()).docs) {
      for (const e of (await adminDb.collection('support_ticket_events').where('ticketId', '==', t.id).get()).docs) await e.ref.delete();
      await adminDb.recursiveDelete(t.ref);
    }
    await adminDb.recursiveDelete(adminDb.collection('companies').doc(id));
    await deleteCompanyUsage(id);
    console.log(`Empresa borrada: ${nombre}`);
  }
  for (const uid of ajenos) {
    const ref = adminDb.collection('users').doc(uid);
    const data = (await ref.get()).data() ?? {};
    const companyIds = (Array.isArray(data.companyIds) ? data.companyIds : []).filter((c: string) => !empresas.has(c));
    const activeCompanyId = empresas.has(data.activeCompanyId) ? (companyIds[0] ?? null) : (data.activeCompanyId ?? null);
    await ref.set({ companyIds, activeCompanyId }, { merge: true });
  }
  for (const [uid, email] of usuarios) {
    await adminDb.recursiveDelete(adminDb.collection('users').doc(uid));
    await auth.deleteUser(uid).catch((error: any) => {
      if (error?.code !== 'auth/user-not-found') throw error;
    });
    console.log(`Usuario borrado: ${email}`);
  }
  if (!hayBlob) console.log('\nSin BLOB_READ_WRITE_TOKEN: no se borraron archivos de Blob (logos, comprobantes). No afecta volver a crear las cuentas.');
  console.log('\nListo. Ahora crea las cuentas de nuevo:  npm run usuarios:prueba -- --correo TU_CORREO --permitir-produccion');
}

if (/borrar-usuarios-prueba\.ts$/.test(process.argv[1] ?? '')) {
  main().then(
    () => process.exit(0),
    (error) => {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }
  );
}
