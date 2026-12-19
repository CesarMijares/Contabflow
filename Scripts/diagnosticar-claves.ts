/**
 * ¿Con qué clave quedó cifrado cada dato? Y, si se quiere, volver a cifrarlo todo con una sola.
 *
 * Sirve cuando FIRMA_ENCRYPTION_KEY cambió varias veces (Vercel › Environment Variables › History)
 * y hay datos guardados con claves distintas. Prueba cada clave candidata contra:
 *   - users/{uid}/private/mfa                      secret y pendingSecret (verificación en dos pasos)
 *   - companies/{id}/config/perfil_firma           certificado_password (clave del .p12)
 *   - companies/{id}/config/firma_certificado      p12_cifrado (el .p12)
 *   - platform_config/encryption_key_canary        value (testigo de /api/health)
 *
 * Las claves candidatas van en un archivo FUERA del repositorio, una por línea:  nombre=valorBase64
 *   produccion-vieja=....
 *   env-local=....
 *   actual=....
 * Nunca se imprimen: solo su nombre.
 *
 * 1) Ver qué clave abre cada dato (no cambia nada):
 *   npx tsx Scripts/diagnosticar-claves.ts --credenciales C:\claves\produccion.json --claves C:\claves\candidatas.txt
 * 2) Volver a cifrar todo lo legible con UNA clave (la que quede en Vercel como FIRMA_ENCRYPTION_KEY):
 *   ... --migrar-a actual              → muestra lo que haría
 *   ... --migrar-a actual --confirmar  → lo hace
 */
import fs from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { cargarCredenciales } from './credenciales';

const PREFIX = 'enc:v1:';

function argumento(nombre: string) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function leerClaves(ruta: string) {
  const claves = new Map<string, Buffer>();
  for (const linea of fs.readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#')) continue;
    const i = limpia.indexOf('=');
    if (i <= 0) throw new Error(`Línea sin «nombre=valor» en ${ruta}.`);
    const nombre = limpia.slice(0, i).trim();
    const valor = limpia.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    const key = Buffer.from(valor, 'base64');
    if (key.length !== 32) throw new Error(`La clave «${nombre}» no es de 32 bytes en base64 (¿espacios o comillas de más?).`);
    claves.set(nombre, key);
  }
  if (!claves.size) throw new Error(`No hay claves en ${ruta}.`);
  return claves;
}

function descifrar(stored: string, key: Buffer): string | null {
  const [iv, tag, data] = stored.slice(PREFIX.length).split(':');
  if (!iv || !tag || data === undefined) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function cifrar(plain: string, key: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `${PREFIX}${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${enc.toString('base64url')}`;
}

type Ref = { update(data: Record<string, unknown>): Promise<unknown> };
type Item = { etiqueta: string; ref: Ref; campo: string; valor: string };

async function main() {
  cargarCredenciales(argumento('credenciales'));
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) throw new Error('Faltan credenciales: --credenciales ruta\\cuenta.json');
  const rutaClaves = argumento('claves');
  if (!rutaClaves) throw new Error('Falta --claves ruta\\candidatas.txt (fuera del repositorio).');
  const claves = leerClaves(rutaClaves);
  const destino = argumento('migrar-a');
  if (destino && !claves.has(destino)) throw new Error(`--migrar-a «${destino}» no está en el archivo de claves.`);
  const confirmar = process.argv.includes('--confirmar');
  const proyecto = String(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).project_id || '');
  console.log(`Proyecto: ${proyecto}  ·  claves candidatas: ${[...claves.keys()].join(', ')}`);
  console.log(destino ? `Modo: volver a cifrar con «${destino}» ${confirmar ? '(EJECUTAR)' : '(solo mostrar; agrega --confirmar)'}\n` : 'Modo: solo diagnóstico\n');

  const { adminDb } = await import('@/lib/firebase-admin');
  const items: Item[] = [];
  const add = (etiqueta: string, ref: Ref, data: Record<string, unknown> | undefined, campo: string) => {
    const valor = data?.[campo];
    if (typeof valor === 'string' && valor.startsWith(PREFIX)) items.push({ etiqueta, ref, campo, valor });
  };

  for (const d of (await adminDb.collectionGroup('private').get()).docs) {
    if (d.id !== 'mfa') continue;
    const uid = d.ref.path.split('/')[1] ?? '?'; // users/{uid}/private/mfa
    const email = (await adminDb.collection('users').doc(uid).get()).data()?.email ?? uid;
    add(`dos pasos · ${email}`, d.ref, d.data(), 'secret');
    add(`dos pasos (pendiente) · ${email}`, d.ref, d.data(), 'pendingSecret');
  }
  for (const d of (await adminDb.collectionGroup('config').get()).docs) {
    if (d.id !== 'perfil_firma' && d.id !== 'firma_certificado') continue;
    const companyId = d.ref.path.split('/')[1] ?? '?'; // companies/{id}/config/...
    const nombre = (await adminDb.collection('companies').doc(companyId).get()).data()?.name ?? companyId;
    if (d.id === 'perfil_firma') add(`clave de la firma · ${nombre}`, d.ref, d.data(), 'certificado_password');
    else add(`archivo .p12 · ${nombre}`, d.ref, d.data(), 'p12_cifrado');
  }
  const canary = adminDb.collection('platform_config').doc('encryption_key_canary');
  add('testigo de /api/health', canary, (await canary.get()).data(), 'value');

  const conteo = new Map<string, number>();
  const ilegibles: string[] = [];
  const aMigrar: Array<Item & { plain: string }> = [];
  for (const item of items) {
    let abre: string | null = null;
    let plain: string | null = null;
    for (const [nombre, key] of claves) {
      plain = descifrar(item.valor, key);
      if (plain !== null) {
        abre = nombre;
        break;
      }
    }
    console.log(`${(abre ?? 'NINGUNA').padEnd(20)} ${item.etiqueta}`);
    conteo.set(abre ?? 'NINGUNA', (conteo.get(abre ?? 'NINGUNA') ?? 0) + 1);
    if (abre === null) ilegibles.push(item.etiqueta);
    else if (destino && abre !== destino && plain !== null) aMigrar.push({ ...item, plain });
  }

  console.log('\nResumen:');
  for (const [nombre, n] of conteo) console.log(`  ${nombre}: ${n}`);
  if (ilegibles.length) {
    console.log(`\n${ilegibles.length} dato(s) no se abren con ninguna clave candidata. Si no aparece la clave,`);
    console.log('esos usuarios deben volver a activar los dos pasos y esas empresas volver a subir la firma.');
  }
  if (!destino) return;

  console.log(`\nA volver a cifrar con «${destino}»: ${aMigrar.length}`);
  if (!confirmar) {
    console.log('Nada cambió. Repite con --confirmar para hacerlo.');
    return;
  }
  const key = claves.get(destino)!;
  for (const item of aMigrar) await item.ref.update({ [item.campo]: cifrar(item.plain, key) });
  console.log(`Listo: ${aMigrar.length} dato(s) cifrados con «${destino}». Pon esa misma clave como FIRMA_ENCRYPTION_KEY`);
  console.log('en contabflow y contabflow-admin, quita FIRMA_ENCRYPTION_KEY_ANTERIOR y redespliega los dos.');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
);
