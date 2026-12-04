/**
 * Cuentas de prueba por plan (trial, básico, profesional, empresarial) con acceso real.
 *
 * Por cada plan crea una empresa marcada isTestAccount con vigencia de 1 año y 2 usuarios
 * (dueño y contador). Los correos usan "alias con +" de TU correo, así todo llega a tu bandeja
 * y los enlaces de verificación y de clave funcionan:
 *   tucorreo+cf-pro-dueno@gmail.com, tucorreo+cf-pro-contador@gmail.com, ...
 * (Gmail, Google Workspace y Outlook entregan los alias con + en la bandeja principal.)
 *
 * No se fija ninguna contraseña: el script imprime un enlace por usuario para que TÚ elijas
 * la clave. Es idempotente: si la cuenta o la empresa ya existen, se reutilizan.
 *
 * Uso (desde la carpeta del proyecto):
 *   npm run usuarios:prueba -- --correo tucorreo@gmail.com
 * Credenciales de Firebase Admin, en este orden:
 *   1. --credenciales ruta\a\clave.json   (clave descargada de Firebase → Cuentas de servicio)
 *   2. FIREBASE_SERVICE_ACCOUNT en .env.local (por ejemplo, traída con `vercel env pull`)
 * Por seguridad solo corre contra un proyecto cuyo id contiene "staging" (staging-contabflow);
 * para producción hay que agregar --permitir-produccion.
 * Opcional:
 *   --desactivar-demos-antiguos   desactiva las cuentas *.demo@contabflow.app del script anterior
 *                                 (tenían una contraseña fija escrita en el repositorio)
 */
import fs from 'node:fs';
import dotenv from 'dotenv';
import { FieldValue } from 'firebase-admin/firestore';

type Plan = 'trial' | 'basic' | 'pro' | 'enterprise';
const PLANES: { plan: Plan; slug: string; nombre: string }[] = [
  { plan: 'trial', slug: 'trial', nombre: 'Prueba Trial' },
  { plan: 'basic', slug: 'basico', nombre: 'Prueba Básico' },
  { plan: 'pro', slug: 'pro', nombre: 'Prueba Profesional' },
  { plan: 'enterprise', slug: 'empresarial', nombre: 'Prueba Empresarial' },
];
const DEMOS_ANTIGUOS = ['trial', 'basic', 'pro', 'enterprise'].map((p) => `${p}.demo@contabflow.app`);

function argumento(nombre: string) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function alias(correo: string, sufijo: string) {
  const [local, dominio] = correo.split('@');
  return `${local.split('+')[0]}+${sufijo}@${dominio}`;
}

/** RUC de sociedad (tercer dígito 9) de prueba, distinto por plan. */
function rucDePrueba(indice: number) {
  return `179999${String(indice + 1).padStart(4, '0')}001`;
}

/** Carga la cuenta de servicio sin imprimirla: --credenciales <json> o .env.local. */
function cargarCredenciales() {
  const ruta = argumento('credenciales');
  if (ruta) {
    const json = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    if (json.type !== 'service_account') throw new Error(`${ruta} no es una clave de cuenta de servicio.`);
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(json);
    return;
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT || !fs.existsSync('.env.local')) return;
  const valor = dotenv.parse(fs.readFileSync('.env.local')).FIREBASE_SERVICE_ACCOUNT;
  if (!valor) return;
  // Distintas herramientas escriben el JSON con comillas escapadas o no: se prueba cada forma.
  const sinComillas = valor.replace(/\\"/g, '"');
  const candidatos = [
    valor,
    sinComillas,
    sinComillas.replace(/\\\\n/g, '\\n'),
    // dotenv convierte \n en salto de línea dentro de comillas dobles: se restaura el escape JSON
    sinComillas.replace(/\\\n/g, '\\n').replace(/\n/g, '\\n'),
  ];
  for (const candidato of candidatos) {
    try {
      const json = JSON.parse(candidato);
      if (json?.type === 'service_account') {
        process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(json);
        return;
      }
    } catch {
      // probar la siguiente forma
    }
  }
  throw new Error('FIREBASE_SERVICE_ACCOUNT de .env.local no es un JSON válido. Usa --credenciales clave.json.');
}

async function main() {
  const correo = (argumento('correo') || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) {
    throw new Error('Indica tu correo: --correo tucorreo@gmail.com');
  }
  cargarCredenciales();
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    throw new Error(
      'Faltan credenciales de Firebase Admin. Usa --credenciales ruta\\clave.json o crea .env.local con FIREBASE_SERVICE_ACCOUNT.'
    );
  }

  // Las cuentas de prueba van al proyecto de pruebas. En producción solo con permiso explícito.
  const proyecto = String(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).project_id || '');
  if (!/staging/i.test(proyecto) && !process.argv.includes('--permitir-produccion')) {
    throw new Error(
      `Las credenciales son del proyecto "${proyecto}", que no es el de pruebas. Usa las de staging-contabflow, o agrega --permitir-produccion si de verdad quieres crearlas en producción.`
    );
  }
  console.log(`Proyecto de Firebase: ${proyecto}`);

  const { adminDb, rawAdminAuth: auth } = await import('@/lib/firebase-admin');
  const { provisionCompany } = await import('@/lib/company-provisioning');
  const unAnio = new Date(Date.now() + 365 * 86400_000);

  async function asegurarUsuario(email: string, nombre: string) {
    try {
      const u = await auth.getUserByEmail(email);
      if (!u.emailVerified || u.disabled) await auth.updateUser(u.uid, { emailVerified: true, disabled: false });
      return u.uid;
    } catch (error: any) {
      if (error?.code !== 'auth/user-not-found') throw error;
      // Sin contraseña: la elige el dueño del correo con el enlace que se imprime al final.
      const u = await auth.createUser({ email, displayName: nombre, emailVerified: true, disabled: false });
      return u.uid;
    }
  }

  const resultado: { plan: string; rol: string; correo: string; enlace: string }[] = [];

  for (const [i, p] of PLANES.entries()) {
    const correoDueno = alias(correo, `cf-${p.slug}-dueno`);
    const correoContador = alias(correo, `cf-${p.slug}-contador`);
    const uidDueno = await asegurarUsuario(correoDueno, `Dueño ${p.nombre}`);
    const uidContador = await asegurarUsuario(correoContador, `Contador ${p.nombre}`);

    for (const [uid, email, nombre] of [
      [uidDueno, correoDueno, `Dueño ${p.nombre}`],
      [uidContador, correoContador, `Contador ${p.nombre}`],
    ]) {
      const ref = adminDb.collection('users').doc(uid);
      if (!(await ref.get()).exists) {
        await ref.set({
          id: uid,
          email,
          name: nombre,
          companyIds: [],
          activeCompanyId: null,
          role: null,
          status: 'active',
          isTestAccount: true,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    const existente = await adminDb.collection('companies').where('ownerId', '==', uidDueno).where('isTestAccount', '==', true).limit(1).get();
    let companyId: string;
    if (existente.empty) {
      ({ companyId } = await provisionCompany({
        uid: uidDueno,
        companyName: p.nombre,
        legalName: `${p.nombre.toUpperCase()} S.A. (CUENTA DE PRUEBA)`,
        ruc: rucDePrueba(i),
        plan: p.plan,
        planExpiresAt: unAnio,
        isTestAccount: true,
      }));
    } else {
      companyId = existente.docs[0].id;
      await existente.docs[0].ref.set({ plan: p.plan, planExpiresAt: unAnio, status: 'active' }, { merge: true });
    }

    await adminDb.collection('companies').doc(companyId).collection('users').doc(uidContador).set(
      { role: 'contador', status: 'active', email: correoContador, joinedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    await adminDb.collection('users').doc(uidContador).set(
      { companyIds: FieldValue.arrayUnion(companyId), activeCompanyId: companyId, role: 'contador', updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );

    for (const [rol, email] of [['dueño', correoDueno], ['contador', correoContador]] as const) {
      resultado.push({ plan: p.nombre, rol, correo: email, enlace: await auth.generatePasswordResetLink(email) });
    }
  }

  if (process.argv.includes('--desactivar-demos-antiguos')) {
    for (const email of DEMOS_ANTIGUOS) {
      try {
        const u = await auth.getUserByEmail(email);
        await auth.updateUser(u.uid, { disabled: true });
        await auth.revokeRefreshTokens(u.uid);
        console.log(`Desactivada: ${email}`);
      } catch (error: any) {
        if (error?.code !== 'auth/user-not-found') throw error;
      }
    }
  }

  console.log('\nCuentas de prueba listas. Abre cada enlace para elegir la contraseña (vencen en ~1 hora):\n');
  for (const r of resultado) console.log(`${r.plan.padEnd(20)} ${r.rol.padEnd(9)} ${r.correo}\n  ${r.enlace}\n`);
  console.log('Los dueños deberán activar la verificación en dos pasos al entrar por primera vez.');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
);
